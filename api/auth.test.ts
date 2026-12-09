import { beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { authenticate } from './auth.ts';

const config = { issuer: 'https://login.microsoftonline.com/tenant/v2.0', audience: 'game-api', clientId: 'game-spa', scope: 'play' };
let keys: ReturnType<typeof createLocalJWKSet>;
let privateKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'test', alg: 'RS256' }] });
});

async function token(overrides: Record<string, unknown> = {}) {
  return new SignJWT({
    sub: 'player-a', iss: config.issuer, aud: config.audience, scp: 'play',
    azp: config.clientId, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 60,
    ...overrides,
  }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).sign(privateKey);
}

describe('API access token validation', () => {
  it('derives a private stable key from a valid scoped API access token', async () => {
    const key = await authenticate(`Bearer ${await token()}`, config, keys);
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(await authenticate(`Bearer ${await token()}`, config, keys)).toBe(key);
    expect(await authenticate(`Bearer ${await token({ sub: 'player-b' })}`, config, keys)).not.toBe(key);
  });

  it('rejects missing, expired, wrong-issuer, wrong-audience, wrong-client and unscoped tokens', async () => {
    await expect(authenticate(null, config, keys)).rejects.toThrow();
    for (const overrides of [
      { exp: 1 }, { iss: 'https://other.invalid' }, { aud: 'game-spa' },
      { azp: 'other-client' }, { scp: '' }, { sub: '' },
    ]) {
      await expect(authenticate(`Bearer ${await token(overrides)}`, config, keys)).rejects.toThrow();
    }
    const signed = await token();
    const parts = signed.split('.');
    parts[2] = `${parts[2][0] === 'a' ? 'b' : 'a'}${parts[2].slice(1)}`;
    await expect(authenticate(`Bearer ${parts.join('.')}`, config, keys)).rejects.toThrow();
  });
});
