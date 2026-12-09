import { TableClient, type TableEntityResult } from '@azure/data-tables';
import { azureCredential } from './azureCredential.ts';
import type { AccountRecord, AuthStore, ChallengeRecord, SessionRecord } from './auth.ts';

type AccountEntity = TableEntityResult<{ accountId: string; email: string; status: string }>;
type ChallengeEntity = TableEntityResult<{
  codeHash: string;
  expiresAt: number;
  failedAttempts: number;
  lastSentAt: number;
}>;
type SessionEntity = TableEntityResult<{
  tokenHash: string;
  accountId: string;
  emailKey: string;
  expiresAt: number;
}>;
type LimitEntity = TableEntityResult<{ timestamps: string }>;

function status(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'statusCode' in error && typeof error.statusCode === 'number') {
    return error.statusCode;
  }
}

function etag(entity: { etag?: string; rowKey?: string }): string {
  if (!entity.rowKey || !entity.etag) throw new Error('Stored authentication data is missing concurrency metadata.');
  return entity.etag;
}

function account(entity: AccountEntity): AccountRecord {
  if (entity.status !== 'active' && entity.status !== 'deleting') {
    throw new Error('Stored account status is invalid.');
  }
  return {
    emailKey: entity.rowKey ?? '',
    accountId: entity.accountId,
    email: entity.email,
    status: entity.status,
    etag: etag(entity),
  };
}

function challenge(entity: ChallengeEntity): ChallengeRecord {
  return {
    emailKey: entity.rowKey ?? '',
    codeHash: entity.codeHash,
    expiresAt: entity.expiresAt,
    failedAttempts: entity.failedAttempts,
    lastSentAt: entity.lastSentAt,
    etag: etag(entity),
  };
}

function session(entity: SessionEntity): SessionRecord {
  return {
    tokenHash: entity.rowKey ?? '',
    accountId: entity.accountId,
    emailKey: entity.emailKey,
    expiresAt: entity.expiresAt,
    etag: etag(entity),
  };
}

export class TableAuthStore implements AuthStore {
  private readonly accounts: TableClient;
  private readonly state: TableClient;

  constructor(endpoint: string, accountsTable: string, authStateTable: string) {
    const credential = azureCredential();
    this.accounts = new TableClient(endpoint, accountsTable, credential);
    this.state = new TableClient(endpoint, authStateTable, credential);
  }

  async getAccount(emailKey: string): Promise<AccountRecord | undefined> {
    try {
      return account(await this.accounts.getEntity<{ accountId: string; email: string; status: string }>('accounts', emailKey));
    } catch (error) {
      if (status(error) === 404) return undefined;
      throw error;
    }
  }

  async createAccount(record: Omit<AccountRecord, 'etag'>): Promise<AccountRecord> {
    await this.accounts.createEntity({
      partitionKey: 'accounts',
      rowKey: record.emailKey,
      accountId: record.accountId,
      email: record.email,
      status: record.status,
    });
    const saved = await this.getAccount(record.emailKey);
    if (!saved) throw new Error('Created account could not be read.');
    return saved;
  }

  async setAccountStatus(emailKey: string, accountId: string, nextStatus: AccountRecord['status']): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await this.getAccount(emailKey);
      if (!current || current.accountId !== accountId) throw new Error('Account identity is unavailable.');
      if (current.status === nextStatus) return;
      try {
        await this.accounts.updateEntity({
          partitionKey: 'accounts', rowKey: emailKey, status: nextStatus,
        }, 'Merge', { etag: current.etag });
        return;
      } catch (error) {
        if (status(error) !== 412) throw error;
      }
    }
    throw new Error('Account status changed concurrently.');
  }

  async deleteAccount(emailKey: string, accountId: string): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await this.getAccount(emailKey);
      if (!current) return;
      if (current.accountId !== accountId || current.status !== 'deleting') {
        throw new Error('Account identity changed during deletion.');
      }
      try {
        await this.accounts.deleteEntity('accounts', emailKey, { etag: current.etag });
        return;
      } catch (error) {
        if (status(error) === 404) return;
        if (status(error) !== 412) throw error;
      }
    }
    throw new Error('Account identity changed concurrently.');
  }

  async getChallenge(emailKey: string): Promise<ChallengeRecord | undefined> {
    try {
      return challenge(await this.state.getEntity<{
        codeHash: string;
        expiresAt: number;
        failedAttempts: number;
        lastSentAt: number;
      }>('challenges', emailKey));
    } catch (error) {
      if (status(error) === 404) return undefined;
      throw error;
    }
  }

  async putChallenge(record: Omit<ChallengeRecord, 'etag'>, expectedEtag?: string): Promise<boolean> {
    const entity = {
      partitionKey: 'challenges', rowKey: record.emailKey,
      codeHash: record.codeHash, expiresAt: record.expiresAt,
      failedAttempts: record.failedAttempts, lastSentAt: record.lastSentAt,
    };
    try {
      if (expectedEtag) await this.state.updateEntity(entity, 'Replace', { etag: expectedEtag });
      else await this.state.createEntity(entity);
      return true;
    } catch (error) {
      if (status(error) === 409 || status(error) === 412) return false;
      throw error;
    }
  }

  async deleteChallenge(emailKey: string, expectedEtag?: string): Promise<boolean> {
    try {
      if (expectedEtag) await this.state.deleteEntity('challenges', emailKey, { etag: expectedEtag });
      else await this.state.deleteEntity('challenges', emailKey);
      return true;
    } catch (error) {
      if (status(error) === 404 || status(error) === 412) return false;
      throw error;
    }
  }

  async reserveEmailSend(now: number, limit: number, windowMs: number): Promise<boolean> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await this.getSendLimit();
      const timestamps = (current?.timestamps ?? []).filter((sentAt) => sentAt > now - windowMs);
      if (timestamps.length >= limit) return false;
      const next = [...timestamps, now];
      try {
        if (current) {
          await this.state.updateEntity({
            partitionKey: 'limits', rowKey: 'email-send-window', timestamps: JSON.stringify(next),
          }, 'Replace', { etag: current.etag });
        } else {
          await this.state.createEntity({
            partitionKey: 'limits', rowKey: 'email-send-window', timestamps: JSON.stringify(next),
          });
        }
        return true;
      } catch (error) {
        if (status(error) !== 409 && status(error) !== 412) throw error;
      }
    }
    throw new Error('Email send limit changed concurrently.');
  }

  async createSession(record: Omit<SessionRecord, 'etag'>): Promise<void> {
    await this.state.createEntity({
      partitionKey: 'sessions', rowKey: record.tokenHash,
      accountId: record.accountId, emailKey: record.emailKey, expiresAt: record.expiresAt,
    });
  }

  async getSession(tokenHash: string): Promise<SessionRecord | undefined> {
    try {
      return session(await this.state.getEntity<{
        tokenHash: string;
        accountId: string;
        emailKey: string;
        expiresAt: number;
      }>('sessions', tokenHash));
    } catch (error) {
      if (status(error) === 404) return undefined;
      throw error;
    }
  }

  async listSessions(accountId: string): Promise<SessionRecord[]> {
    const sessions: SessionRecord[] = [];
    const escaped = accountId.replaceAll("'", "''");
    const filter = `PartitionKey eq 'sessions' and accountId eq '${escaped}'`;
    for await (const entity of this.state.listEntities<{
      tokenHash: string;
      accountId: string;
      emailKey: string;
      expiresAt: number;
    }>({ queryOptions: { filter } })) {
      sessions.push(session(entity));
    }
    return sessions;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    try {
      await this.state.deleteEntity('sessions', tokenHash);
    } catch (error) {
      if (status(error) !== 404) throw error;
    }
  }

  private async getSendLimit(): Promise<{ timestamps: number[]; etag: string } | undefined> {
    let entity: LimitEntity;
    try {
      entity = await this.state.getEntity<{ timestamps: string }>('limits', 'email-send-window');
    } catch (error) {
      if (status(error) === 404) return undefined;
      throw error;
    }
    const parsed: unknown = JSON.parse(entity.timestamps);
    if (!Array.isArray(parsed) || parsed.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
      throw new Error('Stored email send limit is invalid.');
    }
    return { timestamps: parsed, etag: etag(entity) };
  }
}
