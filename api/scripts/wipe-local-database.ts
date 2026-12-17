// Deletes all players, logins, sessions and sign-in state of the local development API (localhost:7071),
// so local testing starts again from zero.
// Usage: node api/scripts/wipe-local-database.ts [--settings FILE] [--dry-run] [--backup FILE] [--confirm ACCOUNT]
// The tables come from api/local.settings.json; see docs/DEPLOYMENT.md ("Wiping the local development data").
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AzureNamedKeyCredential, TableClient } from '@azure/data-tables';
import { DefaultAzureCredential } from '@azure/identity';
import { listRows } from './wipeDatabase.ts';
import { noDataAccess, runWipe, status, wipeTable } from './wipeRunner.ts';

// Azurite's publicly documented development account; not a secret.
const AZURITE_ACCOUNT = 'devstoreaccount1';
const AZURITE_KEY = 'Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==';

const { values: args } = parseArgs({
  options: {
    settings: { type: 'string', default: fileURLToPath(new URL('../local.settings.json', import.meta.url)) },
    'dry-run': { type: 'boolean', default: false },
    backup: { type: 'string' },
    confirm: { type: 'string' },
  },
});

function readSettings(file: string): Record<string, string> {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new Error(`Cannot read ${file}. Create it as described in docs/DEPLOYMENT.md, or pass --settings FILE.`);
  }
  return (JSON.parse(text) as { Values?: Record<string, string> }).Values ?? {};
}

async function main(): Promise<void> {
  const settings = readSettings(args.settings);
  const setting = (name: string) => {
    const value = settings[name];
    if (!value) throw new Error(`${args.settings} has no Values.${name} setting.`);
    return value;
  };
  const endpoint = setting('TABLE_ENDPOINT');
  const url = new URL(endpoint);
  const azurite = ['127.0.0.1', 'localhost'].includes(url.hostname);
  const account = azurite ? (url.pathname.split('/')[1] || AZURITE_ACCOUNT) : url.hostname.split('.')[0];
  // Sessions and sign-in state first, so that no one can sign in while the profiles are deleted.
  const names = [setting('AUTH_STATE_TABLE_NAME'), setting('ACCOUNTS_TABLE_NAME'), setting('TABLE_NAME')];

  console.log(`Local settings: ${args.settings}`);
  console.log(`Table endpoint: ${endpoint}${azurite ? ' (Azurite)' : ''}`);
  const options = { allowInsecureConnection: url.protocol === 'http:' };
  const credential = azurite ? undefined : new DefaultAzureCredential();
  const client = (name: string) => credential
    ? new TableClient(endpoint, name, credential, options)
    : new TableClient(endpoint, name, new AzureNamedKeyCredential(account, AZURITE_KEY), options);
  const tables = names.map((name) => wipeTable(client(name), name));

  try {
    await listRows(tables[0]);
  } catch (error) {
    const text = `${status(error).code ?? ''} ${error instanceof Error ? error.message : ''}`;
    if (status(error).statusCode === 403 && text.includes('AuthorizationPermissionMismatch')) throw new Error(noDataAccess);
    if (status(error).statusCode === 403) {
      throw new Error(`Access to ${account} was refused (${text.trim()}). Is its firewall closed to your IP? `
        + 'For the deployed tables use wipe-database.ts instead.');
    }
    throw error;
  }
  await runWipe(tables, account, { dryRun: args['dry-run'], backup: args.backup, confirm: args.confirm });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
