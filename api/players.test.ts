import { describe, expect, it } from 'vitest';
import { parseUpdate, type PlayerProfile, type ProgressUpdate } from '../shared/account.ts';
import { emptyProgress } from '../src/progress.ts';
import { AccountError, ConflictError, Players, type PlayerRecord, type PlayerStore } from './players.ts';

class MemoryStore implements PlayerStore {
  records = new Map<string, PlayerRecord>();
  version = 0;
  beforeWrite?: () => void;
  async get(key: string) { return structuredClone(this.records.get(key)); }
  async write(record: Omit<PlayerRecord, 'etag'>, etag?: string) {
    this.beforeWrite?.();
    this.beforeWrite = undefined;
    if (this.records.get(record.key)?.etag !== etag) throw new ConflictError();
    this.records.set(record.key, structuredClone({ ...record, etag: String(++this.version) }));
  }
  async list() { return structuredClone([...this.records.values()]); }
}

function update(profile: PlayerProfile, best: ProgressUpdate['progress']['best']): ProgressUpdate {
  return { generation: profile.generation, progress: { best, hintUsed: {} }, tutorialSeen: false, tutorialDone: false };
}

describe('account API domain', () => {
  it('keeps accounts separate, merges Best results and rejects skipping locked Levels', async () => {
    const players = new Players(new MemoryStore(), ['first', 'second']);
    const a = await players.create('a', 'Player A');
    await players.create('b', 'Player B');
    await players.update('a', update(a, { first: { stars: 2, match: 90 } }));
    await players.update('a', update(a, { first: { stars: 1, match: 95 }, second: { stars: 3, match: 100 } }));
    expect((await players.get('a')).progress.best).toEqual({ first: { stars: 2, match: 90 }, second: { stars: 3, match: 100 } });
    expect((await players.get('b')).progress).toEqual(emptyProgress());
    const b = await players.get('b');
    await expect(players.update('b', update(b, { second: { stars: 3, match: 100 } }))).rejects.toThrow('preceding Level');
  });

  it('retries ETag conflicts without losing a concurrent improvement', async () => {
    const store = new MemoryStore();
    const players = new Players(store, ['first']);
    const profile = await players.create('a', 'Player A');
    store.beforeWrite = () => {
      const current = store.records.get('a')!;
      current.profile.progress.best.first = { stars: 3, match: 100 };
      current.etag = String(++store.version);
    };
    const saved = await players.update('a', update(profile, { first: { stars: 1, match: 80 } }));
    expect(saved.progress.best.first).toEqual({ stars: 3, match: 100 });
  });

  it('ranks ties 1, 1, 3 and excludes deleted players without exposing IDs', async () => {
    const players = new Players(new MemoryStore(), ['first']);
    for (const [key, stars] of [['a', 3], ['b', 3], ['c', 1], ['d', 2]] as const) {
      const profile = await players.create(key, `Player ${key}`);
      await players.update(key, update(profile, { first: { stars, match: 100 } }));
    }
    await players.delete('d');
    expect(await players.leaderboard('a')).toEqual([
      { nickname: 'Player a', stars: 3, rank: 1, me: true },
      { nickname: 'Player b', stars: 3, rank: 1, me: false },
      { nickname: 'Player c', stars: 1, rank: 3, me: false },
    ]);
  });

  it('blocks stale saves after deletion, including after recreating a profile', async () => {
    const players = new Players(new MemoryStore(), ['first']);
    const old = await players.create('a', 'Old player');
    await players.delete('a');
    await expect(players.get('a')).rejects.toMatchObject({ status: 404 });
    await expect(players.update('a', update(old, {}))).rejects.toMatchObject({ status: 410 });
    const fresh = await players.create('a', 'New player');
    expect(fresh.generation).not.toBe(old.generation);
    await expect(players.update('a', update(old, {}))).rejects.toMatchObject({ status: 409 });
    expect((await players.get('a')).progress).toEqual(emptyProgress());
    await expect(players.get('b')).rejects.toBeInstanceOf(AccountError);
  });

  it('rejects malformed, unknown and non-finite result fields', () => {
    const base = { generation: 'generation', progress: { best: {}, hintUsed: {} }, tutorialSeen: false, tutorialDone: false };
    for (const best of [
      { first: { stars: 4, match: 100 } }, { first: { stars: 2.5, match: 100 } },
      { first: { stars: 3, match: Infinity } }, { first: { stars: 3, match: -1 } },
      { unknown: { stars: 3, match: 100 } },
    ]) {
      expect(() => parseUpdate({ ...base, progress: { best, hintUsed: {} } }, ['first'])).toThrow();
    }
  });

  it('reads profiles from before the v2 tutorial as not done, and rejects a malformed tutorial state', () => {
    const old = { generation: 'generation', progress: { best: {}, hintUsed: {} }, tutorialSeen: true };
    expect(parseUpdate(old, ['first']).tutorialDone).toBe(false);
    expect(parseUpdate({ ...old, tutorialDone: true }, ['first']).tutorialDone).toBe(true);
    expect(() => parseUpdate({ ...old, tutorialDone: 'yes' }, ['first'])).toThrow();
  });
});
