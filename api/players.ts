import { randomUUID } from 'node:crypto';
import { emptyProgress } from '../src/progress.ts';
import { mergeProfile, parseNickname, rankPlayers, type PlayerProfile, type ProgressUpdate } from '../shared/account.ts';

export interface PlayerRecord {
  key: string;
  profile: PlayerProfile;
  deleted: boolean;
  etag: string;
}

export interface PlayerStore {
  get(key: string): Promise<PlayerRecord | undefined>;
  write(record: Omit<PlayerRecord, 'etag'>, etag?: string): Promise<void>;
  list(): Promise<PlayerRecord[]>;
}

export class ConflictError extends Error {}
export class AccountError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export class Players {
  constructor(private store: PlayerStore, private levels: string[]) {}

  async get(key: string): Promise<PlayerProfile> {
    const record = await this.store.get(key);
    if (!record || record.deleted) throw new AccountError(404, 'Create a game profile to start.');
    return record.profile;
  }

  async create(key: string, nickname: unknown): Promise<PlayerProfile> {
    const name = parseNickname(nickname);
    const existing = await this.store.get(key);
    if (existing && !existing.deleted) throw new AccountError(409, 'A game profile already exists. Reload to continue.');
    const profile: PlayerProfile = {
      nickname: name, generation: randomUUID(), progress: emptyProgress(), tutorialSeen: false, tutorialDone: false,
    };
    try {
      await this.store.write({ key, profile, deleted: false }, existing?.etag);
    } catch (error) {
      if (error instanceof ConflictError) throw new AccountError(409, 'The account changed. Reload to continue.');
      throw error;
    }
    return profile;
  }

  async update(key: string, update: ProgressUpdate): Promise<PlayerProfile> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await this.store.get(key);
      if (!current || current.deleted) throw new AccountError(410, 'This game profile was deleted. Reload before continuing.');
      if (current.profile.generation !== update.generation) throw new AccountError(409, 'This profile was recreated. Reload before continuing.');
      const profile = mergeProfile(current.profile, update, this.levels);
      try {
        await this.store.write({ key, profile, deleted: false }, current.etag);
        return profile;
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error;
      }
    }
    throw new AccountError(409, 'Progress changed on another device. Retry the save.');
  }

  async delete(key: string): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await this.store.get(key);
      if (!current || current.deleted) return;
      try {
        // A tombstone prevents delayed saves on another device from recreating deleted data.
        await this.store.write({
          key, deleted: true,
          profile: { nickname: '', generation: randomUUID(), progress: emptyProgress(), tutorialSeen: false, tutorialDone: false },
        }, current.etag);
        return;
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error;
      }
    }
    throw new AccountError(409, 'The account changed. Retry deletion.');
  }

  async leaderboard(key: string) {
    await this.get(key);
    return rankPlayers((await this.store.list()).filter((record) => !record.deleted), key);
  }
}
