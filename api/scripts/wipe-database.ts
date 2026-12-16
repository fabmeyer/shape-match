// Deletes all players, logins, sessions and sign-in state: the game starts again from zero.
// Usage: node api/scripts/wipe-database.ts --resource-group RG --function-app APP [--dry-run] [--backup FILE]
// See docs/DEPLOYMENT.md ("Wiping all player data") for prerequisites.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { AzureCliCredential } from '@azure/identity';
import { TableClient, type TransactionAction } from '@azure/data-tables';
import { listRows, wipeTables, withFirewallOpening, type Row, type WipeTable } from './wipeDatabase.ts';

const { values: args } = parseArgs({
  options: {
    'resource-group': { type: 'string', default: process.env.AZURE_RESOURCE_GROUP },
    'function-app': { type: 'string', default: process.env.AZURE_FUNCTION_APP },
    ip: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    backup: { type: 'string' },
    confirm: { type: 'string' },
  },
});

function az(command: string[]): unknown {
  let out: string;
  try {
    out = execFileSync('az', [...command, '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  } catch (error) {
    if (status(error).code === 'ENOENT') throw new Error('The Azure CLI (az) is not installed or not on the PATH.');
    throw error;
  }
  return out.trim() ? JSON.parse(out) : undefined;
}

function status(error: unknown): { statusCode?: number; code?: string } {
  return error && typeof error === 'object' ? error as { statusCode?: number; code?: string } : {};
}

function wipeTable(client: TableClient, name: string): WipeTable {
  return {
    name,
    async *list() {
      for await (const entity of client.listEntities<Record<string, unknown>>()) {
        yield { partitionKey: entity.partitionKey ?? '', rowKey: entity.rowKey ?? '', entity };
      }
    },
    async deleteRows(partitionKey, rowKeys) {
      const actions: TransactionAction[] = rowKeys.map((rowKey) => ['delete', { partitionKey, rowKey }]);
      try {
        await client.submitTransaction(actions);
      } catch {
        // A row deleted meanwhile fails the whole transaction; delete one by one instead.
        for (const rowKey of rowKeys) {
          try { await client.deleteEntity(partitionKey, rowKey); } catch (error) { if (status(error).statusCode !== 404) throw error; }
        }
      }
    },
  };
}

// The firewall rule takes a short while to apply; until then the service answers 403 AuthorizationFailure.
async function waitForAccess(table: WipeTable): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await listRows(table);
      return;
    } catch (error) {
      const { statusCode } = status(error);
      const text = `${status(error).code ?? ''} ${error instanceof Error ? error.message : ''}`;
      if (statusCode === 403 && text.includes('AuthorizationPermissionMismatch')) {
        throw new Error('Your Azure login has no data access to the tables. Grant it "Storage Table Data Contributor" on the '
          + 'data storage account (see docs/DEPLOYMENT.md) and wait a few minutes for the role to apply.');
      }
      if (statusCode !== 403 || attempt >= 12) throw error;
      console.log('Waiting for the firewall rule to apply…');
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
  }
}

async function main(): Promise<void> {
  const resourceGroup = args['resource-group'];
  const functionApp = args['function-app'];
  if (!resourceGroup || !functionApp) throw new Error('Pass --resource-group and --function-app (or set AZURE_RESOURCE_GROUP and AZURE_FUNCTION_APP).');

  const settings = new Map((az(['functionapp', 'config', 'appsettings', 'list', '-g', resourceGroup, '-n', functionApp]) as
    { name: string; value: string }[]).map((s) => [s.name, s.value]));
  const setting = (name: string) => {
    const value = settings.get(name);
    if (!value) throw new Error(`The Function app has no ${name} setting.`);
    return value;
  };
  const endpoint = setting('TABLE_ENDPOINT');
  const account = new URL(endpoint).hostname.split('.')[0];
  // Sessions and sign-in state first, so that no one can sign in while the profiles are deleted.
  const names = [setting('AUTH_STATE_TABLE_NAME'), setting('ACCOUNTS_TABLE_NAME'), setting('TABLE_NAME')];
  const ip = args.ip ?? (await (await fetch('https://api.ipify.org')).text()).trim();

  const credential = new AzureCliCredential();
  const tables = names.map((name) => wipeTable(new TableClient(endpoint, name, credential), name));

  await withFirewallOpening(az, resourceGroup, account, ip, async () => {
    await waitForAccess(tables[0]);
    const rows = new Map<string, Row[]>();
    for (const table of tables) rows.set(table.name, await listRows(table));
    let total = 0;
    for (const [name, list] of rows) { console.log(`${name}: ${list.length} rows`); total += list.length; }

    if (args.backup) {
      const data = Object.fromEntries([...rows].map(([name, list]) => [name, list.map((row) => row.entity)]));
      writeFileSync(args.backup, JSON.stringify(data, null, 2), { mode: 0o600 });
      console.log(`Backup written to ${args.backup}. It contains email addresses: keep it private and delete it when done.`);
    }
    if (args['dry-run']) { console.log('Dry run: nothing deleted.'); return; }
    if (!total) { console.log('The tables are already empty.'); return; }

    let answer = args.confirm;
    if (answer === undefined) {
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      answer = await prompt.question(`This permanently deletes all ${total} rows. Type the storage account name (${account}) to continue: `);
      prompt.close();
    }
    if (answer.trim() !== account) { console.log('Not confirmed: nothing deleted.'); return; }

    const deleted = await wipeTables(tables, console.log);
    console.log(`Done: ${deleted} rows deleted. All players start from zero and must sign up again.`);
  }, console.log);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
