import type { HttpResponseInit } from '@azure/functions';
import { InputError, parseUpdate } from '../shared/account.ts';
import { AuthenticationError, EmailAuth } from './auth.ts';
import { AccountError, Players } from './players.ts';

export interface ApiRequest {
  route: string;
  method: string;
  authorization: string | null;
  readJson(): Promise<unknown>;
  invocationId?: string;
  reportFailure?: () => void;
  reportSignup?: (email: string) => void;
}

export function createApiHandler(
  auth: EmailAuth,
  players: Players,
  reportFailure: (invocationId: string) => void = () => {},
  levels: string[] = [],
): (request: ApiRequest) => Promise<HttpResponseInit> {
  return async (request) => {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    try {
      if (request.route === 'auth/request-code' && request.method === 'POST') {
        await auth.requestCode(field(await request.readJson(), 'email'));
        return {
          status: 202, headers,
          jsonBody: { message: 'If this address can receive email, a sign-in code has been sent.' },
        };
      }
      if (request.route === 'auth/verify-code' && request.method === 'POST') {
        const body = await request.readJson();
        return { headers, jsonBody: await auth.verifyCode(field(body, 'email'), field(body, 'code'), request.reportSignup) };
      }
      if (request.route === 'auth/logout' && request.method === 'POST') {
        await auth.logout(request.authorization);
        return { status: 204, headers };
      }

      const session = await auth.authenticate(request.authorization);
      if (request.route === 'leaderboard' && request.method === 'GET') {
        return { headers, jsonBody: await players.leaderboard(session.accountId) };
      }
      if (request.route === 'account' && request.method === 'DELETE') {
        await auth.deleteAccount(session, (accountId) => players.delete(accountId));
        return { status: 204, headers };
      }
      if (request.route !== 'profile') return { status: 404, headers, jsonBody: { error: 'Not found.' } };

      switch (request.method) {
        case 'GET': return { headers, jsonBody: await players.get(session.accountId) };
        case 'POST': {
          const body = await request.readJson();
          return { status: 201, headers, jsonBody: await players.create(session.accountId, field(body, 'nickname')) };
        }
        case 'PUT': return {
          headers,
          jsonBody: await players.update(session.accountId, parseUpdate(await request.readJson(), levels)),
        };
        default: return { status: 405, headers, jsonBody: { error: 'Method not allowed.' } };
      }
    } catch (error) {
      if (error instanceof AuthenticationError) {
        return {
          status: 401, headers: { ...headers, 'WWW-Authenticate': 'Bearer' },
          jsonBody: { error: error.message },
        };
      }
      if (error instanceof InputError) return { status: 400, headers, jsonBody: { error: error.message } };
      if (error instanceof AccountError) return { status: error.status, headers, jsonBody: { error: error.message } };
      if (request.reportFailure) request.reportFailure();
      else reportFailure(request.invocationId ?? 'unknown');
      return {
        status: 503, headers,
        jsonBody: { error: 'Account service is unavailable. Your pending saves can be retried.' },
      };
    }
  };
}

function field(value: unknown, name: string): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, name)) {
    throw new InputError(`A ${name} value is required.`);
  }
  const fieldValue: unknown = Object.getOwnPropertyDescriptor(value, name)?.value;
  return fieldValue;
}
