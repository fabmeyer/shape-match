import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = 'https://accounts.example.invalid/api';
const profile = {
  nickname: 'Player', generation: 'test-generation',
  progress: { best: {}, hintUsed: {} }, tutorialSeen: false,
};
let signedIn = false;
let bootWidth = 0;
const logout = vi.fn().mockResolvedValue(undefined);
const realFetch = globalThis.fetch.bind(globalThis);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  signedIn = false;
  bootWidth = 0;
  vi.stubEnv('VITE_AUTH_CLIENT_ID', 'test-spa');
  vi.stubEnv('VITE_AUTH_AUTHORITY', 'https://login.microsoftonline.com/test-tenant');
  vi.stubEnv('VITE_AUTH_SCOPE', 'api://test-api/play');
  vi.stubEnv('VITE_API_URL', api);
  vi.doMock('@azure/msal-browser', () => ({
    PublicClientApplication: class {
      async initialize() {}
      async handleRedirectPromise() { return null; }
      getActiveAccount() { return signedIn ? { homeAccountId: 'account-test' } : undefined; }
      getAllAccounts() { return []; }
      setActiveAccount() {}
      async acquireTokenSilent() { return { accessToken: 'test-token' }; }
      async loginRedirect() {}
      logoutRedirect = logout;
    },
  }));
  vi.doMock('./main.ts', () => {
    bootWidth = document.getElementById('gpuCanvas')!.clientWidth;
    return {};
  });
  document.body.innerHTML = '<canvas id="gpuCanvas" style="width:640px;height:480px"></canvas>';
  document.body.className = '';
  localStorage.removeItem('shape-match/account/v1/account-test');
});

afterEach(async () => {
  const { accountSession } = await import('./accountSession.ts');
  accountSession?.stop();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.doUnmock('./main.ts');
  vi.doUnmock('@azure/msal-browser');
  document.body.innerHTML = '';
  document.body.className = '';
  localStorage.removeItem('shape-match/account/v1/account-test');
});

describe('online account bootstrap', () => {
  it('requires login before initializing gameplay', async () => {
    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();
    expect(document.body.classList.contains('account-locked')).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('#accountLogin')!.hidden).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('#accountLogin')!.textContent).toContain('create account');
    expect(bootWidth).toBe(0);
    expect(getComputedStyle(document.getElementById('gpuCanvas')!).visibility).toBe('hidden');
  });

  it('rejects identity authorities outside the configured Entra workforce tenant endpoint', async () => {
    vi.stubEnv('VITE_AUTH_AUTHORITY', 'https://attacker.example/test-tenant');
    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();
    expect(document.getElementById('accountMessage')!.textContent).toContain('Entra workforce tenant');
    expect(document.body.classList.contains('account-locked')).toBe(true);
  });

  it('loads the cloud profile before gameplay, without collapsing the canvas during WebGPU initialization', async () => {
    signedIn = true;
    const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith(api)) return Promise.resolve(new Response(JSON.stringify(profile)));
      return realFetch(input, init);
    });
    vi.stubGlobal('fetch', fetch);
    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();
    expect(bootWidth).toBe(640);
    expect(document.body.classList.contains('account-locked')).toBe(false);
    expect(document.getElementById('accountName')!.textContent).toBe('Player');
    expect(fetch).toHaveBeenCalledWith(`${api}/profile`, expect.objectContaining({
      headers: { Authorization: 'Bearer test-token' },
    }));
  });

  it('keeps gameplay gated when the API rejects the signed-in token', async () => {
    signedIn = true;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith(api)) {
        return Promise.resolve(new Response(JSON.stringify({ error: 'Sign in again.' }), { status: 401 }));
      }
      return realFetch(input, init);
    });
    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();
    expect(bootWidth).toBe(0);
    expect(document.body.classList.contains('account-locked')).toBe(true);
    expect(document.getElementById('accountMessage')!.textContent).toBe('Sign in again.');
  });
});
