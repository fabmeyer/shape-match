// Deletes all players, logins, sessions and sign-in state: the game starts again from zero.
// Usage: node api/scripts/wipe-database.ts --resource-group RG --function-app APP [--dry-run] [--backup FILE]
// See docs/DEPLOYMENT.md ("Wiping all player data") for prerequisites.
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { AzureCliCredential } from '@azure/identity';
import { TableClient } from '@azure/data-tables';
import { listRows, withFirewallOpening, type WipeTable } from './wipeDatabase.ts';
import { noDataAccess, runWipe, status, wipeTable } from './wipeRunner.ts';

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
        throw new Error(noDataAccess);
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
    await runWipe(tables, account, { dryRun: args['dry-run'], backup: args.backup, confirm: args.confirm });
  }, console.log);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
