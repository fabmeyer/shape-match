import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { domainToASCII } from 'node:url';
import { InputError } from '../shared/account.ts';

const CODE_TTL_MS = 10 * 60 * 1_000;
const CODE_COOLDOWN_MS = 60 * 1_000;
const MAX_CODE_ATTEMPTS = 5;
const EMAIL_SEND_WINDOW_MS = 60 * 60 * 1_000;
const MAX_EMAILS_PER_WINDOW = 10;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1_000;

export interface AccountRecord {
  emailKey: string;
  accountId: string;
  email: string;
  status: 'active' | 'deleting';
  etag: string;
}

export interface ChallengeRecord {
  emailKey: string;
  codeHash: string;
  expiresAt: number;
  failedAttempts: number;
  lastSentAt: number;
  etag: string;
}

export interface SessionRecord {
  tokenHash: string;
  accountId: string;
  emailKey: string;
  expiresAt: number;
  etag: string;
}

export interface AuthStore {
  getAccount(emailKey: string): Promise<AccountRecord | undefined>;
  createAccount(account: Omit<AccountRecord, 'etag'>): Promise<AccountRecord>;
  setAccountStatus(emailKey: string, accountId: string, status: AccountRecord['status']): Promise<void>;
  deleteAccount(emailKey: string, accountId: string): Promise<void>;
  getChallenge(emailKey: string): Promise<ChallengeRecord | undefined>;
  putChallenge(challenge: Omit<ChallengeRecord, 'etag'>, etag?: string): Promise<boolean>;
  deleteChallenge(emailKey: string, etag?: string): Promise<boolean>;
  reserveEmailSend(now: number, limit: number, windowMs: number): Promise<boolean>;
  createSession(session: Omit<SessionRecord, 'etag'>): Promise<void>;
  getSession(tokenHash: string): Promise<SessionRecord | undefined>;
  listSessions(accountId: string): Promise<SessionRecord[]>;
  deleteSession(tokenHash: string): Promise<void>;
}

export interface EmailSender {
  sendCode(address: string, code: string): Promise<void>;
}

export interface AuthenticatedSession {
  accountId: string;
  emailKey: string;
  tokenHash: string;
}

export class AuthenticationError extends Error {}

export class EmailAuth {
  constructor(
    private readonly store: AuthStore,
    private readonly sender: EmailSender,
    private readonly pepper: string,
    private readonly now: () => number = Date.now,
  ) {
    if (Buffer.byteLength(pepper, 'utf8') < 32) {
      throw new Error('AUTH_OTP_PEPPER must contain at least 32 bytes.');
    }
  }

  async requestCode(input: unknown): Promise<void> {
    const email = normalizeEmail(input);
    const emailKey = this.emailKey(email);
    const now = this.now();
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    let claimed = false;

    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await this.store.getChallenge(emailKey);
      if (current && now - current.lastSentAt < CODE_COOLDOWN_MS) return;
      claimed = await this.store.putChallenge({
        emailKey,
        codeHash: this.codeHash(emailKey, code),
        expiresAt: now + CODE_TTL_MS,
        failedAttempts: 0,
        lastSentAt: now,
      }, current?.etag);
      if (claimed) break;
    }
    if (!claimed) throw new Error('Could not reserve an email verification challenge.');

    if (!await this.store.reserveEmailSend(now, MAX_EMAILS_PER_WINDOW, EMAIL_SEND_WINDOW_MS)) return;
    await this.sender.sendCode(email, code);
  }

  async verifyCode(
    emailInput: unknown, codeInput: unknown, reportSignup?: (email: string) => void,
  ): Promise<{ token: string; expiresAt: number }> {
    const email = normalizeEmail(emailInput);
    if (typeof codeInput !== 'string' || !/^\d{6}$/.test(codeInput)) {
      throw new InputError('Enter the six-digit code from your email.');
    }
    const emailKey = this.emailKey(email);

    let verified = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      const challenge = await this.store.getChallenge(emailKey);
      if (!challenge || challenge.expiresAt <= this.now() || challenge.failedAttempts >= MAX_CODE_ATTEMPTS) {
        if (challenge && challenge.expiresAt <= this.now()) await this.store.deleteChallenge(emailKey, challenge.etag);
        throw new AuthenticationError('That code is invalid or expired. Request a new code.');
      }

      const expected = Buffer.from(this.codeHash(emailKey, codeInput), 'hex');
      const actual = Buffer.from(challenge.codeHash, 'hex');
      if (actual.length !== expected.length) throw new Error('Stored email verification challenge is invalid.');
      if (!timingSafeEqual(actual, expected)) {
        const updated = await this.store.putChallenge({
          emailKey,
          codeHash: challenge.codeHash,
          expiresAt: challenge.expiresAt,
          failedAttempts: challenge.failedAttempts + 1,
          lastSentAt: challenge.lastSentAt,
        }, challenge.etag);
        if (updated) throw new AuthenticationError('That code is invalid or expired. Request a new code.');
        continue;
      }

      if (!await this.store.deleteChallenge(emailKey, challenge.etag)) continue;
      verified = true;
      break;
    }
    if (!verified) throw new AuthenticationError('That code is invalid or expired. Request a new code.');

    const { account, created } = await this.getOrCreateAccount(email, emailKey);
    if (created) reportSignup?.(email);
    if (account.status !== 'active') throw new AuthenticationError('That code is invalid or expired. Request a new code.');

    const token = randomBytes(32).toString('base64url');
    const expiresAt = this.now() + SESSION_TTL_MS;
    await this.store.createSession({
      tokenHash: this.tokenHash(token),
      accountId: account.accountId,
      emailKey,
      expiresAt,
    });
    return { token, expiresAt };
  }

  async authenticate(header: string | null): Promise<AuthenticatedSession> {
    const token = bearerToken(header);
    const tokenHash = this.tokenHash(token);
    const session = await this.store.getSession(tokenHash);
    if (!session) throw new AuthenticationError('Sign in to continue.');
    if (session.expiresAt <= this.now()) {
      await this.store.deleteSession(tokenHash);
      throw new AuthenticationError('Your sign-in expired. Request a new code.');
    }
    const account = await this.store.getAccount(session.emailKey);
    if (!account || account.accountId !== session.accountId || account.status !== 'active') {
      await this.store.deleteSession(tokenHash);
      throw new AuthenticationError('Your sign-in is no longer active. Request a new code.');
    }
    return { accountId: session.accountId, emailKey: session.emailKey, tokenHash };
  }

  async logout(header: string | null): Promise<void> {
    const token = bearerToken(header);
    await this.store.deleteSession(this.tokenHash(token));
  }

  async deleteAccount(session: AuthenticatedSession, deleteGameData: (accountId: string) => Promise<void>): Promise<void> {
    const account = await this.store.getAccount(session.emailKey);
    if (!account || account.accountId !== session.accountId || account.status !== 'active') {
      throw new AuthenticationError('Your sign-in is no longer active. Request a new code.');
    }

    await this.store.setAccountStatus(session.emailKey, session.accountId, 'deleting');
    try {
      await deleteGameData(session.accountId);
      await this.store.deleteChallenge(session.emailKey);
      for (const savedSession of await this.store.listSessions(session.accountId)) {
        await this.store.deleteSession(savedSession.tokenHash);
      }
      await this.store.deleteAccount(session.emailKey, session.accountId);
    } catch (error) {
      await this.store.setAccountStatus(session.emailKey, session.accountId, 'active');
      throw error;
    }
  }

  private async getOrCreateAccount(email: string, emailKey: string): Promise<{ account: AccountRecord; created: boolean }> {
    const current = await this.store.getAccount(emailKey);
    if (current) return { account: current, created: false };
    try {
      const account = await this.store.createAccount({
        emailKey, accountId: randomUUID(), email, status: 'active',
      });
      return { account, created: true };
    } catch (error) {
      const concurrent = await this.store.getAccount(emailKey);
      if (concurrent) return { account: concurrent, created: false };
      throw error;
    }
  }

  private emailKey(email: string): string {
    return createHmac('sha256', this.pepper).update(`email\0${email}`).digest('hex');
  }

  private codeHash(emailKey: string, code: string): string {
    return createHmac('sha256', this.pepper).update(`${emailKey}\0${code}`).digest('hex');
  }

  private tokenHash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}

function normalizeEmail(input: unknown): string {
  if (typeof input !== 'string' || input.length > 254) throw new InputError('Enter a valid email address.');
  const [local, domain, extra] = input.trim().split('@');
  const asciiDomain = domain ? domainToASCII(domain).toLowerCase() : '';
  if (extra !== undefined || !local || local.length > 64 || /[\s<>]/.test(local)
    || !asciiDomain || asciiDomain.length > 253
    || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(asciiDomain)) {
    throw new InputError('Enter a valid email address.');
  }
  return `${local.toLowerCase()}@${asciiDomain}`;
}

function bearerToken(header: string | null): string {
  const match = header?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i);
  if (!match) throw new AuthenticationError('Sign in to continue.');
  return match[1];
}
