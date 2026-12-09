import { describe, expect, it } from 'vitest';
import { EmailAuth, type AuthStore, type EmailSender } from './auth.ts';
import { createApiHandler } from './routes.ts';
import { Players } from './players.ts';

class EmptyAuthStore implements AuthStore {
  async getAccount() { return undefined; }
  async createAccount(): Promise<never> { throw new Error('Not used by this test.'); }
  async setAccountStatus() {}
  async deleteAccount() {}
  async getChallenge() { return undefined; }
  async putChallenge() { return true; }
  async deleteChallenge() { return true; }
  async reserveEmailSend() { return true; }
  async createSession() {}
  async getSession() { return undefined; }
  async listSessions() { return []; }
  async deleteSession() {}
}

class CapturingEmailSender implements EmailSender {
  sent: string[] = [];
  async sendCode(address: string) { this.sent.push(address); }
}

describe('account API routes', () => {
  const players = () => new Players({
    async get() { return undefined; },
    async write() {},
    async list() { return []; },
  }, []);

  it('returns the same public response for every valid email address', async () => {
    const sender = new CapturingEmailSender();
    const auth = new EmailAuth(new EmptyAuthStore(), sender, 'test-pepper-with-at-least-32-characters');
    const handle = createApiHandler(auth, players());
    const request = (email: string) => ({
      route: 'auth/request-code',
      method: 'POST',
      authorization: null,
      readJson: async () => ({ email }),
    });

    const unknown = await handle(request('new@example.com'));
    const existing = await handle(request('returning@example.com'));

    expect(unknown.status).toBe(202);
    expect(unknown.jsonBody).toEqual(existing.jsonBody);
    expect(unknown.jsonBody).toEqual({ message: 'If this address can receive email, a sign-in code has been sent.' });
    expect(sender.sent).toEqual(['new@example.com', 'returning@example.com']);
  });

  it('requires an authenticated session for profile access', async () => {
    const auth = new EmailAuth(new EmptyAuthStore(), new CapturingEmailSender(), 'test-pepper-with-at-least-32-characters');
    const handle = createApiHandler(auth, players());

    const response = await handle({
      route: 'profile', method: 'GET', authorization: null, readJson: async () => undefined,
    });

    expect(response.status).toBe(401);
    expect(response.headers).toMatchObject({ 'Cache-Control': 'no-store', 'WWW-Authenticate': 'Bearer' });
  });
});
