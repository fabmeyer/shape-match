import { mergeProgress, parseProfile, parseUpdate, type PlayerProfile, type ProgressUpdate } from '../shared/account.ts';
import { PROGRESS_STORAGE_KEY, type ProgressStorage } from './progress.ts';
import { TUTORIAL_DONE, TUTORIAL_STORAGE_KEY } from './tutorial.ts';

type CacheStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Save = (update: ProgressUpdate) => Promise<PlayerProfile>;

export class CloudProgress implements ProgressStorage {
  private profile: PlayerProfile;
  private dirty = false;
  private revision = 0;
  private stopped = false;
  private saving?: Promise<void>;
  private listeners = new Set<() => void>();
  private cacheError = '';
  private cacheReadError = '';

  constructor(
    remote: PlayerProfile,
    private levels: string[],
    private storage: CacheStorage | null,
    private key: string,
    private save: Save,
    private status: (message: string, hasError: boolean) => void,
  ) {
    this.profile = remote;
    try {
      const cached = CloudProgress.cached(storage, key, levels);
      if (cached?.generation === remote.generation) {
        this.profile = {
          ...remote, progress: mergeProgress(remote.progress, cached.progress),
          tutorialSeen: remote.tutorialSeen || cached.tutorialSeen,
          tutorialDone: remote.tutorialDone || cached.tutorialDone,
        };
        this.dirty = true;
      }
    } catch (error) {
      this.cacheReadError = `Local saves could not be read: ${message(error)}`;
    }
    this.persist();
  }

  static cached(storage: CacheStorage | null, key: string, levels: string[]): PlayerProfile | undefined {
    const raw = storage?.getItem(key);
    return raw ? parseProfile(JSON.parse(raw), levels) : undefined;
  }

  get nickname(): string { return this.profile.nickname; }
  get pending(): boolean { return this.dirty && !this.stopped; }

  getItem(key: string): string | null {
    if (key === PROGRESS_STORAGE_KEY) return JSON.stringify(this.profile.progress);
    if (key === TUTORIAL_STORAGE_KEY) return this.profile.tutorialDone ? TUTORIAL_DONE : null;
    throw new Error('Unsupported account storage key.');
  }

  setItem(key: string, value: string): void {
    if (this.stopped) throw new Error('This account session has ended.');
    if (key === PROGRESS_STORAGE_KEY) {
      const update = parseUpdate({ ...this.profile, progress: JSON.parse(value) }, this.levels);
      this.profile = { ...this.profile, progress: mergeProgress(this.profile.progress, update.progress) };
    } else if (key === TUTORIAL_STORAGE_KEY && value === TUTORIAL_DONE) {
      this.profile = { ...this.profile, tutorialDone: true };
    } else {
      throw new Error('Unsupported account storage update.');
    }
    this.dirty = true;
    this.revision++;
    this.persist();
    void this.flush();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  flush(refresh = false): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (refresh) { this.dirty = true; this.revision++; }
    if (this.saving) return this.saving;
    this.saving = this.sync().finally(() => { this.saving = undefined; });
    return this.saving;
  }

  stop(): void { this.stopped = true; }

  clear(): void {
    this.stop();
    if (!this.storage) return;
    this.storage.removeItem(this.key);
  }

  private persist(): void {
    try {
      if (!this.storage) throw new Error('Browser storage is unavailable.');
      this.storage.setItem(this.key, JSON.stringify(this.profile));
      this.cacheError = '';
    } catch (error) {
      this.cacheError = `Pending saves are only in this tab: ${message(error)}`;
    }
    this.report(this.dirty ? 'Not synced yet.' : 'Cloud progress loaded.');
  }

  private report(text: string, hasError = false): void {
    this.status(
      [text, this.cacheError, this.cacheReadError].filter(Boolean).join(' '),
      hasError || !!this.cacheError || !!this.cacheReadError,
    );
  }

  private async sync(): Promise<void> {
    try {
      while (this.dirty && !this.stopped) {
        this.report('Saving progress...');
        const revision = this.revision;
        const remote = await this.save(structuredClone(this.profile));
        if (this.stopped) return;
        if (remote.generation !== this.profile.generation) throw new Error('Account changed. Reload before continuing.');
        this.profile = {
          ...remote,
          progress: mergeProgress(remote.progress, this.profile.progress),
          tutorialSeen: remote.tutorialSeen || this.profile.tutorialSeen,
          tutorialDone: remote.tutorialDone || this.profile.tutorialDone,
        };
        this.dirty = revision !== this.revision;
        this.persist();
        for (const listener of this.listeners) listener();
      }
      if (!this.stopped) this.report('Progress synced.');
    } catch (error) {
      this.report(`Not synced: ${message(error)} Your pending saves will be retried.`, true);
    }
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected account error.';
}
