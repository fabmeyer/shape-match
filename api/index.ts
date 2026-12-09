import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { createRemoteJWKSet } from 'jose';
import { allTasks } from '../src/target.ts';
import { InputError, parseUpdate } from '../shared/account.ts';
import { authenticate, AuthenticationError } from './auth.ts';
import { AccountError, Players } from './players.ts';
import { TablePlayerStore } from './tableStore.ts';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing API configuration: ${name}`);
  return value;
}

const config = {
  issuer: required('AUTH_ISSUER'), audience: required('AUTH_AUDIENCE'),
  clientId: required('AUTH_CLIENT_ID'), scope: required('AUTH_SCOPE'),
};
const keys = createRemoteJWKSet(new URL(required('AUTH_JWKS_URI')));
const levels = allTasks().map((task) => task.id);
const players = new Players(new TablePlayerStore(required('TABLE_ENDPOINT'), required('TABLE_NAME')), levels);

app.setup({ enableHttpStream: true });

async function json(request: HttpRequest): Promise<unknown> {
  const body = await request.text();
  if (body.length > 16_384) throw new InputError('Request is too large.');
  try { return JSON.parse(body); }
  catch { throw new InputError('Invalid JSON request.'); }
}

async function handle(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  try {
    const key = await authenticate(request.headers.get('authorization'), config, keys);
    const resource = request.params.resource;
    if (resource === 'leaderboard' && request.method === 'GET') {
      return { headers, jsonBody: await players.leaderboard(key) };
    }
    if (resource !== 'profile') return { status: 404, headers, jsonBody: { error: 'Not found.' } };
    switch (request.method) {
      case 'GET': return { headers, jsonBody: await players.get(key) };
      case 'POST': {
        const body = await json(request);
        if (!body || typeof body !== 'object' || !('nickname' in body)) throw new InputError('Choose a nickname.');
        return { status: 201, headers, jsonBody: await players.create(key, body.nickname) };
      }
      case 'PUT': return { headers, jsonBody: await players.update(key, parseUpdate(await json(request), levels)) };
      case 'DELETE':
        await players.delete(key);
        return { status: 204, headers };
      default: return { status: 405, headers, jsonBody: { error: 'Method not allowed.' } };
    }
  } catch (error) {
    if (error instanceof AuthenticationError) return { status: 401, headers: { ...headers, 'WWW-Authenticate': 'Bearer' }, jsonBody: { error: error.message } };
    if (error instanceof InputError) return { status: 400, headers, jsonBody: { error: error.message } };
    if (error instanceof AccountError) return { status: error.status, headers, jsonBody: { error: error.message } };
    // Do not log request bodies, tokens, or SDK errors that can include personal data.
    context.error('Account API request failed.', { invocationId: context.invocationId });
    return { status: 503, headers, jsonBody: { error: 'Account service is unavailable. Your pending saves can be retried.' } };
  }
}

app.http('accounts', {
  route: '{resource}', methods: ['GET', 'POST', 'PUT', 'DELETE'], authLevel: 'anonymous', handler: handle,
});
