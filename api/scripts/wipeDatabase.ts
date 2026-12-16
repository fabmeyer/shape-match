export interface Row { partitionKey: string; rowKey: string; entity: Record<string, unknown> }

export interface WipeTable {
  name: string;
  list(): AsyncIterable<Row>;
  deleteRows(partitionKey: string, rowKeys: string[]): Promise<void>;
}

// Azure Table transactions take at most 100 actions, all in one partition.
export function batches(rows: Row[], size = 100): { partitionKey: string; rowKeys: string[] }[] {
  const byPartition = new Map<string, string[]>();
  for (const row of rows) {
    const keys = byPartition.get(row.partitionKey) ?? [];
    keys.push(row.rowKey);
    byPartition.set(row.partitionKey, keys);
  }
  const result: { partitionKey: string; rowKeys: string[] }[] = [];
  for (const [partitionKey, keys] of byPartition) {
    for (let i = 0; i < keys.length; i += size) result.push({ partitionKey, rowKeys: keys.slice(i, i + size) });
  }
  return result;
}

export async function listRows(table: WipeTable): Promise<Row[]> {
  const rows: Row[] = [];
  for await (const row of table.list()) rows.push(row);
  return rows;
}

/**
 * Deletes every row of every table, in the given order, and repeats until all are empty:
 * a request in flight while the wipe runs can still write a row. Returns the number deleted.
 */
export async function wipeTables(tables: WipeTable[], log: (line: string) => void, maxPasses = 3): Promise<number> {
  let deleted = 0;
  for (let pass = 1; pass <= maxPasses; pass++) {
    let found = 0;
    for (const table of tables) {
      const rows = await listRows(table);
      found += rows.length;
      for (const batch of batches(rows)) await table.deleteRows(batch.partitionKey, batch.rowKeys);
      if (rows.length) log(`${table.name}: deleted ${rows.length} rows`);
    }
    deleted += found;
    if (!found) return deleted;
  }
  const left = (await Promise.all(tables.map(listRows))).reduce((sum, rows) => sum + rows.length, 0);
  if (left) throw new Error(`${left} rows are still present after ${maxPasses} passes; is the API still being used?`);
  return deleted;
}

export type Az = (args: string[]) => unknown;

interface NetworkState {
  publicNetworkAccess?: string;
  networkRuleSet?: { defaultAction?: string; ipRules?: { ipAddressOrRange?: string }[] };
}

/**
 * Runs `work` with the operator's IP allowed through the storage firewall, and removes the rule
 * afterwards (also after errors and Ctrl-C) unless it was already there.
 */
export async function withFirewallOpening<T>(
  az: Az, resourceGroup: string, account: string, ip: string, work: () => Promise<T>, log: (line: string) => void,
): Promise<T> {
  const state = az(['storage', 'account', 'show', '-g', resourceGroup, '-n', account,
    '--query', '{publicNetworkAccess: publicNetworkAccess, networkRuleSet: networkRuleSet}']) as NetworkState;
  if (state.publicNetworkAccess === 'Disabled') {
    throw new Error(`Public network access to ${account} is disabled; an IP rule cannot open it. Run from inside the VNet instead.`);
  }
  const present = state.networkRuleSet?.defaultAction !== 'Deny'
    || (state.networkRuleSet.ipRules ?? []).some((rule) => rule.ipAddressOrRange === ip);
  if (present) return work();

  const rule = ['-g', resourceGroup, '--account-name', account, '--ip-address', ip];
  let removed = false;
  const close = () => {
    if (removed) return;
    removed = true;
    log(`Removing the firewall rule for ${ip}.`);
    az(['storage', 'account', 'network-rule', 'remove', ...rule]);
  };
  const interrupted = () => { close(); process.exit(130); };
  log(`Allowing ${ip} through the ${account} firewall for this run.`);
  az(['storage', 'account', 'network-rule', 'add', ...rule]);
  process.once('SIGINT', interrupted);
  try {
    return await work();
  } finally {
    process.off('SIGINT', interrupted);
    close();
  }
}
