import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { TableClient, type TransactionAction } from '@azure/data-tables';
import { listRows, wipeTables, type Row, type WipeTable } from './wipeDatabase.ts';

export function status(error: unknown): { statusCode?: number; code?: string } {
  return error && typeof error === 'object' ? error as { statusCode?: number; code?: string } : {};
}

export function wipeTable(client: TableClient, name: string): WipeTable {
  return {
    name,
    async *list() {
      try {
        for await (const entity of client.listEntities<Record<string, unknown>>()) {
          yield { partitionKey: entity.partitionKey ?? '', rowKey: entity.rowKey ?? '', entity };
        }
      } catch (error) {
        // A table that was never created holds no rows.
        if (status(error).statusCode !== 404) throw error;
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

export const noDataAccess = 'Your Azure login has no data access to the tables. Grant it "Storage Table Data Contributor" on the '
  + 'data storage account (see docs/DEPLOYMENT.md) and wait a few minutes for the role to apply.';

export interface WipeOptions { dryRun: boolean; backup?: string; confirm?: string }

/** Counts, optionally backs up, asks for the account name, and deletes every row of `tables`. */
export async function runWipe(tables: WipeTable[], account: string, options: WipeOptions): Promise<void> {
  const rows = new Map<string, Row[]>();
  for (const table of tables) rows.set(table.name, await listRows(table));
  let total = 0;
  for (const [name, list] of rows) { console.log(`${name}: ${list.length} rows`); total += list.length; }

  if (options.backup) {
    const data = Object.fromEntries([...rows].map(([name, list]) => [name, list.map((row) => row.entity)]));
    writeFileSync(options.backup, JSON.stringify(data, null, 2), { mode: 0o600 });
    console.log(`Backup written to ${options.backup}. It contains email addresses: keep it private and delete it when done.`);
  }
  if (options.dryRun) { console.log('Dry run: nothing deleted.'); return; }
  if (!total) { console.log('The tables are already empty.'); return; }

  let answer = options.confirm;
  if (answer === undefined) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    answer = await prompt.question(`This permanently deletes all ${total} rows. Type the storage account name (${account}) to continue: `);
    prompt.close();
  }
  if (answer.trim() !== account) { console.log('Not confirmed: nothing deleted.'); return; }

  const deleted = await wipeTables(tables, console.log);
  console.log(`Done: ${deleted} rows deleted. All players start from zero and must sign up again.`);
}
