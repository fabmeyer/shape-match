import { emptyProgress, isUnlocked, recordHandIn, type Progress } from '../src/progress.ts';

export interface PlayerProfile {
  nickname: string;
  generation: string;
  progress: Progress;
  tutorialSeen: boolean; // the first, skippable tutorial (v1)
  tutorialDone: boolean; // the mandatory tutorial (v2): passed, or skipped by a player who had solved a Level
}

export interface ProgressUpdate {
  generation: string;
  progress: Progress;
  tutorialSeen: boolean;
  tutorialDone: boolean;
}

export interface LeaderboardEntry {
  nickname: string;
  stars: number;
  rank: number;
  me: boolean;
}

export class InputError extends Error {}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InputError('Expected an object.');
  return value as Record<string, unknown>;
}

export function parseNickname(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 _-]{1,23}$/.test(value.trim())) {
    throw new InputError('Use a nickname of 2-24 letters, numbers, spaces, underscores or hyphens, starting with a letter or number.');
  }
  return value.trim();
}

export function parseUpdate(value: unknown, levels: string[]): ProgressUpdate {
  const data = object(value);
  if (typeof data.generation !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(data.generation)) {
    throw new InputError('Missing or invalid account generation.');
  }
  if (typeof data.tutorialSeen !== 'boolean') throw new InputError('Invalid tutorial state.');
  // profiles saved before the v2 tutorial have no tutorialDone
  if (data.tutorialDone !== undefined && typeof data.tutorialDone !== 'boolean') throw new InputError('Invalid tutorial state.');
  const raw = object(data.progress);
  const progress = emptyProgress();
  for (const [id, value] of Object.entries(object(raw.best))) {
    if (!levels.includes(id)) throw new InputError('Unknown Level.');
    const best = object(value);
    const stars = best.stars;
    const match = best.match;
    if ((stars !== 0 && stars !== 1 && stars !== 2 && stars !== 3)
      || typeof match !== 'number' || !Number.isFinite(match) || match < 0 || match > 100) {
      throw new InputError('Invalid Hand-in result.');
    }
    progress.best[id] = { stars, match };
  }
  for (const [id, used] of Object.entries(object(raw.hintUsed))) {
    if (!levels.includes(id) || typeof used !== 'boolean') throw new InputError('Invalid Hint state.');
    if (used) progress.hintUsed[id] = true;
  }
  return { generation: data.generation, progress, tutorialSeen: data.tutorialSeen, tutorialDone: data.tutorialDone === true };
}

export function parseProfile(value: unknown, levels: string[]): PlayerProfile {
  const data = object(value);
  return { ...parseUpdate(data, levels), nickname: parseNickname(data.nickname) };
}

export function mergeProgress(a: Progress, b: Progress): Progress {
  let merged: Progress = { best: { ...a.best }, hintUsed: { ...a.hintUsed, ...b.hintUsed } };
  for (const [id, best] of Object.entries(b.best)) merged = recordHandIn(merged, id, best).progress;
  return merged;
}

export function mergeProfile(profile: PlayerProfile, update: ProgressUpdate, levels: string[]): PlayerProfile {
  if (profile.generation !== update.generation) throw new InputError('This account was deleted or recreated. Reload before saving.');
  let progress = profile.progress;
  for (const id of levels) {
    const best = update.progress.best[id];
    if (!best) continue;
    if (!isUnlocked(progress, levels, id)) throw new InputError('Solve the preceding Level before saving this Level.');
    progress = recordHandIn(progress, id, best).progress;
  }
  return {
    ...profile,
    progress: { ...progress, hintUsed: { ...progress.hintUsed, ...update.progress.hintUsed } },
    tutorialSeen: profile.tutorialSeen || update.tutorialSeen,
    tutorialDone: profile.tutorialDone || update.tutorialDone,
  };
}

export function totalStars(profile: PlayerProfile): number {
  return Object.values(profile.progress.best).reduce((sum, best) => sum + best.stars, 0);
}

export function rankPlayers(players: { key: string; profile: PlayerProfile }[], me: string): LeaderboardEntry[] {
  const sorted = players.map(({ key, profile }) => ({ key, nickname: profile.nickname, stars: totalStars(profile) }))
    .sort((a, b) => b.stars - a.stars || a.nickname.localeCompare(b.nickname) || a.key.localeCompare(b.key));
  let rank = 0;
  return sorted.map((player, index) => {
    if (index === 0 || player.stars !== sorted[index - 1].stars) rank = index + 1;
    return { nickname: player.nickname, stars: player.stars, rank, me: player.key === me };
  });
}
