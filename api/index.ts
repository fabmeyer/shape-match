import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { allTasks } from '../src/target.ts';
import { InputError } from '../shared/account.ts';
import { EmailAuth } from './auth.ts';
import { TableAuthStore } from './authStore.ts';
import { CommunicationEmailSender } from './emailSender.ts';
import { Players } from './players.ts';
import { createApiHandler } from './routes.ts';
import { TablePlayerStore } from './tableStore.ts';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing API configuration: ${name}`);
  return value;
}

function json(request: HttpRequest): Promise<unknown> {
  return request.text().then((body) => {
    if (body.length > 16_384) throw new InputError('Request is too large.');
    try { return JSON.parse(body) as unknown; }
    catch { throw new InputError('Invalid JSON request.'); }
  });
}

const levels = allTasks().map((task) => task.id);
const players = new Players(
  new TablePlayerStore(required('TABLE_ENDPOINT'), required('TABLE_NAME')),
  levels,
);
const auth = new EmailAuth(
  new TableAuthStore(
    required('TABLE_ENDPOINT'),
    required('ACCOUNTS_TABLE_NAME'),
    required('AUTH_STATE_TABLE_NAME'),
  ),
  new CommunicationEmailSender(required('ACS_EMAIL_SENDER'), required('ACS_EMAIL_ENDPOINT')),
  required('AUTH_OTP_PEPPER'),
);
const handleApi = createApiHandler(auth, players, undefined, levels);

app.setup({ enableHttpStream: true });

function dispatch(request: HttpRequest, context: InvocationContext, route: string): Promise<HttpResponseInit> {
  return handleApi({
    route,
    method: request.method,
    authorization: request.headers.get('authorization'),
    readJson: () => json(request),
    invocationId: context.invocationId,
    reportFailure: () => context.error('Account API request failed.', { invocationId: context.invocationId }),
    reportSignup: (email) => context.info(`ShapeMatchSignupCreated ${JSON.stringify({ email })}`),
  });
}

app.http('authRequestCode', {
  route: 'auth/request-code',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: (request, context) => dispatch(request, context, 'auth/request-code'),
});

app.http('authVerifyCode', {
  route: 'auth/verify-code',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: (request, context) => dispatch(request, context, 'auth/verify-code'),
});

app.http('authLogout', {
  route: 'auth/logout',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: (request, context) => dispatch(request, context, 'auth/logout'),
});

app.http('accounts', {
  route: '{resource}',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  authLevel: 'anonymous',
  handler: (request, context) => dispatch(request, context, request.params.resource ?? ''),
});
