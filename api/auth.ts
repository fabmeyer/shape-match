import { createHash } from 'node:crypto';
import { jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface AuthConfig {
  issuer: string;
  audience: string;
  clientId: string;
  scope: string;
}

export class AuthenticationError extends Error {}

export async function authenticate(header: string | null, config: AuthConfig, keys: JWTVerifyGetKey): Promise<string> {
  if (!header || !/^Bearer \S+$/i.test(header)) throw new AuthenticationError('Sign in to continue.');
  let payload;
  try {
    ({ payload } = await jwtVerify(header.slice(7), keys, {
      issuer: config.issuer, audience: config.audience, algorithms: ['RS256'],
      requiredClaims: ['sub', 'exp', 'iat'],
    }));
  } catch (error) {
    if (error instanceof Error && (error.name.startsWith('JWT') || error.name.startsWith('JWS')
      || error.name === 'JOSEAlgNotAllowed' || error.name === 'JWKSNoMatchingKey')) {
      throw new AuthenticationError('Your sign-in expired or is invalid. Sign in again.');
    }
    throw error;
  }
  if (!payload.sub || typeof payload.scp !== 'string' || !payload.scp.split(' ').includes(config.scope)
    || payload.azp !== config.clientId) {
    throw new AuthenticationError('This token cannot access Shape Match.');
  }
  return createHash('sha256').update(`${config.issuer}\0${payload.sub}`).digest('hex');
}
