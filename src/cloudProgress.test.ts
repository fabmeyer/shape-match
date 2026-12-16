import { describe, expect, it } from 'vitest';
import { CloudProgress } from './cloudProgress.ts';
import { PROGRESS_STORAGE_KEY } from './progress.ts';
import { TUTORIAL_STORAGE_KEY } from './tutorial.ts';
import { mergeProfile, type PlayerProfile } from '../shared/account.ts';

function memory() {
  const data = new Map<string, string>();
  return {
    data, getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

function profile(generation = 'a'): PlayerProfile {
  return { nickname: 'Player', generation, progress: { best: {}, hintUsed: {} }, tutorialSeen: false, tutorialDone: false };
}

describe('account-isolated cloud saves', () => {
  it('keeps failed saves for retry and never imports anonymous or another account progress', async () => {
    const storage = memory();
    storage.setItem(PROGRESS_STORAGE_KEY, '{"best":{"first":{"stars":3,"match":100}}}');
    const messages: string[] = [];
    let remote = profile();
    let offline = true;
    const cloud = new CloudProgress(remote, ['first'], storage, 'account-a', async (update) => {
      if (offline) throw new Error('Offline');
      remote = mergeProfile(remote, update, ['first']);
      return remote;
    }, (message) => messages.push(message));
    expect(JSON.parse(cloud.getItem(PROGRESS_STORAGE_KEY)!).best).toEqual({});
    cloud.setItem(PROGRESS_STORAGE_KEY, JSON.stringify({ best: { first: { stars: 2, match: 90 } }, hintUsed: {} }));
    await cloud.flush();
    expect(cloud.pending).toBe(true);
    expect(messages.at(-1)).toContain('Not synced');
    const other = new CloudProgress(profile('b'), ['first'], storage, 'account-b', async () => profile('b'), () => {});
    expect(JSON.parse(other.getItem(PROGRESS_STORAGE_KEY)!).best).toEqual({});
    offline = false;
    await cloud.flush();
    expect(cloud.pending).toBe(false);
    expect(remote.progress.best.first.stars).toBe(2);
  });

  it('does not acknowledge edits made while an earlier save was in flight', async () => {
    const storage = memory();
    let resolve!: (profile: PlayerProfile) => void;
    let calls = 0;
    let remote = profile();
    const cloud = new CloudProgress(remote, ['first'], storage, 'account-a', async (update) => {
      calls++;
      remote = mergeProfile(remote, update, ['first']);
      if (calls === 1) return new Promise<PlayerProfile>((done) => { resolve = done; });
      return remote;
    }, () => {});
    cloud.setItem(PROGRESS_STORAGE_KEY, JSON.stringify({ best: { first: { stars: 1, match: 80 } }, hintUsed: {} }));
    const first = structuredClone(remote);
    cloud.setItem(PROGRESS_STORAGE_KEY, JSON.stringify({ best: { first: { stars: 3, match: 100 } }, hintUsed: {} }));
    cloud.setItem(TUTORIAL_STORAGE_KEY, 'done');
    resolve(first);
    await cloud.flush();
    expect(calls).toBe(2);
    expect(remote.progress.best.first.stars).toBe(3);
    expect(remote.tutorialDone).toBe(true);
    expect(cloud.pending).toBe(false);
  });

  it('rejects stale caches after account recreation and does not restore a cache after deletion', async () => {
    const storage = memory();
    storage.setItem('account-a', JSON.stringify({
      ...profile('old'), progress: { best: { first: { stars: 3, match: 100 } }, hintUsed: {} },
    }));
    let resolve!: (profile: PlayerProfile) => void;
    const cloud = new CloudProgress(profile('new'), ['first'], storage, 'account-a',
      () => new Promise<PlayerProfile>((done) => { resolve = done; }), () => {});
    expect(JSON.parse(cloud.getItem(PROGRESS_STORAGE_KEY)!).best).toEqual({});
    cloud.setItem(TUTORIAL_STORAGE_KEY, 'done');
    cloud.clear();
    resolve({ ...profile('new'), tutorialDone: true });
    await cloud.flush();
    expect(storage.getItem('account-a')).toBeNull();
    expect(() => cloud.setItem(TUTORIAL_STORAGE_KEY, 'done')).toThrow('ended');
  });

  it('reports unavailable local persistence instead of claiming pending saves are durable', async () => {
    const messages: string[] = [];
    const cloud = new CloudProgress(profile(), ['first'], null, 'account-a',
      async () => { throw new Error('Offline'); }, (message) => messages.push(message));
    cloud.setItem(TUTORIAL_STORAGE_KEY, 'done');
    await cloud.flush();
    expect(messages.at(-1)).toContain('only in this tab');
  });
});
