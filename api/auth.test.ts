import { describe, expect, it } from 'vitest';
import { EmailAuth, type AccountRecord, type AuthStore, type ChallengeRecord, type EmailSender, type SessionRecord } from './auth.ts';

class MemoryAuthStore implements AuthStore {
  accounts = new Map<string, AccountRecord>();
  challenges = new Map<string, ChallengeRecord>();
  sessions = new Map<string, SessionRecord>();
  sentAt: number[] = [];

  async getAccount(emailKey: string) { return this.accounts.get(emailKey); }
  async createAccount(account: Omit<AccountRecord, 'etag'>) {
    if (this.accounts.has(account.emailKey)) throw new Error('Account already exists.');
    const saved = { ...account, etag: '1' };
    this.accounts.set(account.emailKey, saved);
    return saved;
  }
  async setAccountStatus(emailKey: string, accountId: string, status: AccountRecord['status']) {
    const account = this.accounts.get(emailKey);
    if (!account || account.accountId !== accountId) throw new Error('Account not found.');
    this.accounts.set(emailKey, { ...account, status, etag: String(Number(account.etag) + 1) });
  }
  async deleteAccount(emailKey: string, accountId: string) {
    const account = this.accounts.get(emailKey);
    if (account?.accountId === accountId) this.accounts.delete(emailKey);
  }
  async getChallenge(emailKey: string) { return this.challenges.get(emailKey); }
  async putChallenge(challenge: Omit<ChallengeRecord, 'etag'>, etag?: string) {
    const current = this.challenges.get(challenge.emailKey);
    if (current?.etag !== etag) return false;
    this.challenges.set(challenge.emailKey, { ...challenge, etag: String(Number(current?.etag ?? '0') + 1) });
    return true;
  }
  async deleteChallenge(emailKey: string, etag?: string) {
    const current = this.challenges.get(emailKey);
    if (!current || (etag && current.etag !== etag)) return false;
    this.challenges.delete(emailKey);
    return true;
  }
  async reserveEmailSend(now: number, limit: number, windowMs: number) {
    this.sentAt = this.sentAt.filter((sent) => sent > now - windowMs);
    if (this.sentAt.length >= limit) return false;
    this.sentAt.push(now);
    return true;
  }
  async createSession(session: Omit<SessionRecord, 'etag'>) {
    this.sessions.set(session.tokenHash, { ...session, etag: '1' });
  }
  async getSession(tokenHash: string) { return this.sessions.get(tokenHash); }
  async listSessions(accountId: string) {
    return [...this.sessions.values()].filter((session) => session.accountId === accountId);
  }
  async deleteSession(tokenHash: string) { this.sessions.delete(tokenHash); }
}

class MemoryEmailSender implements EmailSender {
  sent: Array<{ address: string; code: string }> = [];
  async sendCode(address: string, code: string) { this.sent.push({ address, code }); }
}

describe('email sign-in', () => {
  it('creates a persistent account session from a single email code', async () => {
    const now = 1_800_000_000_000;
    const store = new MemoryAuthStore();
    const sender = new MemoryEmailSender();
    const auth = new EmailAuth(store, sender, 'test-pepper-with-at-least-32-characters', () => now);

    await auth.requestCode(' Player@example.com ');
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0].address).toBe('player@example.com');

    const result = await auth.verifyCode('PLAYER@example.com', sender.sent[0].code);
    expect(result.expiresAt).toBe(now + 30 * 24 * 60 * 60 * 1_000);
    await expect(auth.authenticate(`Bearer ${result.token}`)).resolves.toMatchObject({
      accountId: expect.any(String),
    });
    await expect(auth.verifyCode('player@example.com', sender.sent[0].code)).rejects.toThrow();
  });

  it('locks a code after five incorrect guesses', async () => {
    const store = new MemoryAuthStore();
    const sender = new MemoryEmailSender();
    const auth = new EmailAuth(store, sender, 'test-pepper-with-at-least-32-characters');
    await auth.requestCode('player@example.com');
    const wrongCode = sender.sent[0].code === '000000' ? '000001' : '000000';

    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(auth.verifyCode('player@example.com', wrongCode)).rejects.toThrow('invalid or expired');
    }
    await expect(auth.verifyCode('player@example.com', sender.sent[0].code)).rejects.toThrow('invalid or expired');
  });

  it('expires codes after ten minutes and permits a resend after the cooldown', async () => {
    let now = 1_800_000_000_000;
    const store = new MemoryAuthStore();
    const sender = new MemoryEmailSender();
    const auth = new EmailAuth(store, sender, 'test-pepper-with-at-least-32-characters', () => now);
    await auth.requestCode('player@example.com');
    await auth.requestCode('player@example.com');
    expect(sender.sent).toHaveLength(1);

    now += 10 * 60 * 1_000;
    await expect(auth.verifyCode('player@example.com', sender.sent[0].code)).rejects.toThrow('invalid or expired');
    await auth.requestCode('player@example.com');
    expect(sender.sent).toHaveLength(2);
  });

  it('enforces the provider-wide rolling hourly email limit', async () => {
    let now = 1_800_000_000_000;
    const store = new MemoryAuthStore();
    const sender = new MemoryEmailSender();
    const auth = new EmailAuth(store, sender, 'test-pepper-with-at-least-32-characters', () => now);

    for (let index = 0; index < 11; index++) await auth.requestCode(`player${index}@example.com`);
    expect(sender.sent).toHaveLength(10);

    now += 60 * 60 * 1_000 + 1;
    await auth.requestCode('player10@example.com');
    expect(sender.sent).toHaveLength(11);
  });

  it('expires sessions after thirty days and revokes them on sign-out', async () => {
    let now = 1_800_000_000_000;
    const store = new MemoryAuthStore();
    const sender = new MemoryEmailSender();
    const auth = new EmailAuth(store, sender, 'test-pepper-with-at-least-32-characters', () => now);
    await auth.requestCode('player@example.com');
    const first = await auth.verifyCode('player@example.com', sender.sent[0].code);
    await auth.logout(`Bearer ${first.token}`);
    await expect(auth.authenticate(`Bearer ${first.token}`)).rejects.toThrow('Sign in to continue');

    now += 60 * 1_000;
    await auth.requestCode('player@example.com');
    const second = await auth.verifyCode('player@example.com', sender.sent[1].code);
    now += 30 * 24 * 60 * 60 * 1_000;
    await expect(auth.authenticate(`Bearer ${second.token}`)).rejects.toThrow('expired');
  });

  it('deletes the login identity, every session, and game data', async () => {
    let now = 1_800_000_000_000;
    const store = new MemoryAuthStore();
    const sender = new MemoryEmailSender();
    const auth = new EmailAuth(store, sender, 'test-pepper-with-at-least-32-characters', () => now);
    await auth.requestCode('player@example.com');
    const first = await auth.verifyCode('player@example.com', sender.sent[0].code);
    now += 60 * 1_000;
    await auth.requestCode('player@example.com');
    await auth.verifyCode('player@example.com', sender.sent[1].code);
    const user = await auth.authenticate(`Bearer ${first.token}`);
    const deleteGameData = async (accountId: string) => {
      expect(accountId).toBe(user.accountId);
    };

    await auth.deleteAccount(user, deleteGameData);

    expect(store.accounts.size).toBe(0);
    expect(store.sessions.size).toBe(0);
    expect(store.challenges.size).toBe(0);
    await expect(auth.authenticate(`Bearer ${first.token}`)).rejects.toThrow();
  });

  it('restores sign-in if game-data deletion fails', async () => {
    const store = new MemoryAuthStore();
    const sender = new MemoryEmailSender();
    const auth = new EmailAuth(store, sender, 'test-pepper-with-at-least-32-characters');
    await auth.requestCode('player@example.com');
    const login = await auth.verifyCode('player@example.com', sender.sent[0].code);
    const user = await auth.authenticate(`Bearer ${login.token}`);

    await expect(auth.deleteAccount(user, async () => { throw new Error('Storage unavailable.'); }))
      .rejects.toThrow('Storage unavailable');
    expect(store.accounts.get(user.emailKey)?.status).toBe('active');
    await expect(auth.authenticate(`Bearer ${login.token}`)).resolves.toMatchObject({ accountId: user.accountId });
  });
});
