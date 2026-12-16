import { describe, expect, it } from 'vitest';
import { batches, wipeTables, withFirewallOpening, type Row, type WipeTable } from './wipeDatabase.ts';

function row(partitionKey: string, rowKey: string): Row { return { partitionKey, rowKey, entity: {} }; }

function fakeTable(name: string, rows: Row[], onDelete?: () => void): WipeTable & { rows: Row[] } {
  const table = {
    name, rows,
    async *list() { yield* [...table.rows]; },
    async deleteRows(partitionKey: string, rowKeys: string[]) {
      table.rows = table.rows.filter((r) => r.partitionKey !== partitionKey || !rowKeys.includes(r.rowKey));
      onDelete?.();
    },
  };
  return table;
}

describe('wipeDatabase', () => {
  it('batches at most 100 rows of one partition per transaction', () => {
    const rows = [...Array.from({ length: 205 }, (_, i) => row('sessions', `s${i}`)), row('limits', 'email')];
    const result = batches(rows);
    expect(result.map((b) => [b.partitionKey, b.rowKeys.length])).toEqual([
      ['sessions', 100], ['sessions', 100], ['sessions', 5], ['limits', 1],
    ]);
  });

  it('empties every table in order and repeats when a late write arrives', async () => {
    const order: string[] = [];
    let late = true;
    const players = fakeTable('Players', [row('players', 'a')], () => {
      order.push('Players');
      // A save that was in flight writes a profile after the first pass deleted it.
      if (late) { late = false; players.rows.push(row('players', 'b')); }
    });
    const auth = fakeTable('AuthState', [row('sessions', 'x'), row('challenges', 'y')], () => order.push('AuthState'));
    const accounts = fakeTable('Accounts', [row('accounts', 'e')], () => order.push('Accounts'));

    expect(await wipeTables([auth, accounts, players], () => {})).toBe(5);
    expect([auth.rows, accounts.rows, players.rows]).toEqual([[], [], []]);
    expect(order.slice(0, 4)).toEqual(['AuthState', 'AuthState', 'Accounts', 'Players']);
  });

  it('fails when rows keep coming back', async () => {
    const table = fakeTable('Players', [row('players', 'a')], () => table.rows.push(row('players', `n${table.rows.length}`)));
    await expect(wipeTables([table], () => {}, 2)).rejects.toThrow(/still present/);
  });

  it('opens the firewall for the run and closes it again, also after a failure', async () => {
    const calls: string[] = [];
    const az = (args: string[]) => {
      calls.push(args.slice(2, 4).join(' '));
      return args[2] === 'show' ? { publicNetworkAccess: 'Enabled', networkRuleSet: { defaultAction: 'Deny', ipRules: [] } } : undefined;
    };
    await expect(withFirewallOpening(az, 'rg', 'data1', '1.2.3.4', async () => { throw new Error('boom'); }, () => {}))
      .rejects.toThrow('boom');
    expect(calls).toEqual(['show -g', 'network-rule add', 'network-rule remove']);
  });

  it('leaves an existing rule for the same IP in place', async () => {
    const calls: string[] = [];
    const az = (args: string[]) => {
      calls.push(args[2]);
      return { publicNetworkAccess: 'Enabled', networkRuleSet: { defaultAction: 'Deny', ipRules: [{ ipAddressOrRange: '1.2.3.4' }] } };
    };
    expect(await withFirewallOpening(az, 'rg', 'data1', '1.2.3.4', async () => 'ok', () => {})).toBe('ok');
    expect(calls).toEqual(['show']);
  });
});
