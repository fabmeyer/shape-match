import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import appHtml from '../index.html?raw';

const api = 'https://accounts.example.invalid/api';
const sessionKey = 'shape-match/auth-session/v1';
const profile = {
  nickname: 'Player', generation: 'test-generation',
  progress: { best: {}, hintUsed: {} }, tutorialSeen: false, tutorialDone: false,
};
let bootWidth = 0;
const realFetch = globalThis.fetch.bind(globalThis);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  bootWidth = 0;
  vi.stubEnv('VITE_API_URL', api);
  vi.doMock('./main.ts', () => {
    bootWidth = document.getElementById('gpuCanvas')!.clientWidth;
    return {};
  });
  document.body.innerHTML = '<canvas id="gpuCanvas" style="width:640px;height:480px"></canvas>';
  document.body.className = '';
  localStorage.clear();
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
  document.body.innerHTML = '';
  document.body.className = '';
  localStorage.clear();
});

describe('online account bootstrap', () => {
  it('loads the game stylesheet under the production content security policy', async () => {
    const policy = new DOMParser().parseFromString(appHtml, 'text/html')
      .querySelector<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy"]')!.content;
    const frame = document.createElement('iframe');
    frame.srcdoc = '<!doctype html><html><head></head><body></body></html>';
    document.body.append(frame);
    try {
      await new Promise<void>((resolve) => { frame.onload = () => resolve(); });
      const doc = frame.contentDocument!;
      const csp = doc.createElement('meta');
      csp.httpEquiv = 'Content-Security-Policy';
      csp.content = policy;
      doc.head.append(csp);
      const stylesheet = doc.createElement('link');
      stylesheet.rel = 'stylesheet';
      stylesheet.href = '/src/game.css';
      const loaded = new Promise<boolean>((resolve) => {
        stylesheet.onload = () => resolve(true);
        stylesheet.onerror = () => resolve(false);
      });
      doc.head.append(stylesheet);
      expect(await loaded).toBe(true);
    } finally {
      frame.remove();
    }
  });

  it('requires email-code sign-in before initializing gameplay', async () => {
    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();

    expect(document.body.classList.contains('account-locked')).toBe(true);
    expect(document.querySelector<HTMLFormElement>('#accountEmailForm')!.hidden).toBe(false);
    expect(document.querySelector<HTMLFormElement>('#accountCodeForm')!.hidden).toBe(true);
    expect(bootWidth).toBe(0);
    expect(getComputedStyle(document.getElementById('gpuCanvas')!).visibility).toBe('hidden');
  });

  it('shows the game logo and a full-width email field before sign-in', async () => {
    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();

    const logo = document.querySelector<HTMLElement>('#accountGate .party-title')!;
    const email = document.querySelector<HTMLInputElement>('#accountEmail')!;
    const form = document.querySelector<HTMLFormElement>('#accountEmailForm')!;
    expect(logo.getAttribute('aria-label')).toBe('Shape Match');
    expect(logo.textContent).toBe('ShapeMatch!');
    expect(getComputedStyle(logo).fontFamily).toContain('Lilita One');
    expect((await document.fonts.load('16px "Lilita One"')).length).toBeGreaterThan(0);
    expect(email.getBoundingClientRect().width).toBeCloseTo(form.getBoundingClientRect().width);
    expect(parseFloat(getComputedStyle(email).fontSize)).toBeGreaterThanOrEqual(16);
  });

  it('loads gameplay only after an email code succeeds and persists the 30-day session', async () => {
    const token = 's'.repeat(43);
    const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1_000;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/request-code')) return new Response(JSON.stringify({ message: 'sent' }), { status: 202 });
      if (url.endsWith('/auth/verify-code')) return new Response(JSON.stringify({ token, expiresAt }));
      if (url.endsWith('/profile')) return new Response(JSON.stringify(profile));
      return realFetch(input, init);
    });
    vi.stubGlobal('fetch', fetch);

    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();
    const emailForm = document.querySelector<HTMLFormElement>('#accountEmailForm')!;
    emailForm.querySelector<HTMLInputElement>('#accountEmail')!.value = 'player@example.com';
    emailForm.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(fetch).toHaveBeenCalled();
    expect(document.querySelector<HTMLFormElement>('#accountCodeForm')!.hidden, document.getElementById('accountMessage')!.textContent).toBe(false);
    expect(document.getElementById('accountMessage')!.textContent).toContain('If this address can receive email');
    expect(bootWidth).toBe(0);

    document.querySelector<HTMLInputElement>('#accountCode')!.value = '123456';
    document.querySelector<HTMLFormElement>('#accountCodeForm')!.dispatchEvent(
      new SubmitEvent('submit', { bubbles: true, cancelable: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(fetch).toHaveBeenCalledWith(`${api}/auth/request-code`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ email: 'player@example.com' }),
    }));
    expect(fetch).toHaveBeenCalledWith(`${api}/auth/verify-code`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ email: 'player@example.com', code: '123456' }),
    }));
    expect(fetch).toHaveBeenCalledWith(`${api}/profile`, expect.objectContaining({
      headers: { Authorization: `Bearer ${token}` },
    }));
    expect(bootWidth).toBe(640);
    expect(document.body.classList.contains('account-locked')).toBe(false);
    expect(JSON.parse(localStorage.getItem(sessionKey)!).token).toBe(token);
    expect(JSON.parse(localStorage.getItem(sessionKey)!).expiresAt).toBe(expiresAt);
    const menu = document.querySelector<HTMLDetailsElement>('#accountMenu')!;
    const feedback = document.querySelector<HTMLAnchorElement>('#accountFeedback')!;
    expect(menu.open).toBe(false);
    expect(feedback.checkVisibility()).toBe(false);
    menu.querySelector('summary')!.click();
    expect(menu.open).toBe(true);
    expect(feedback.checkVisibility()).toBe(true);
    expect(feedback.href).toBe('https://forms.cloud.microsoft/e/C2qKgRMjAs');
    expect(feedback.target).toBe('_blank');
    expect(feedback.relList.contains('noopener')).toBe(true);
    expect(feedback.relList.contains('noreferrer')).toBe(true);
    menu.querySelector('summary')!.click();
    expect(menu.open).toBe(false);
    menu.querySelector('summary')!.focus();
    await userEvent.keyboard('{Enter}');
    expect(menu.open).toBe(true);
    await userEvent.keyboard('{Enter}');
    expect(menu.open).toBe(false);
  });

  it('opens the user menu when a background sync fails', async () => {
    localStorage.setItem(sessionKey, JSON.stringify({
      token: 'w'.repeat(43), expiresAt: Date.now() + 60_000, cacheKey: 'd'.repeat(64),
    }));
    let finishSave!: (response: Response) => void;
    const saveResult = new Promise<Response>((resolve) => { finishSave = resolve; });
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'PUT' ? saveResult : new Response(JSON.stringify(profile)));
    vi.stubGlobal('fetch', fetch);

    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();
    const menu = document.querySelector<HTMLDetailsElement>('#accountMenu')!;
    const summary = menu.querySelector('summary')!;
    summary.click();
    document.querySelector<HTMLButtonElement>('#accountRetry')!.click();
    summary.click();
    expect(menu.open).toBe(false);

    finishSave(new Response(JSON.stringify({ message: 'Unavailable' }), { status: 503 }));
    await vi.waitFor(() => {
      expect(menu.open).toBe(true);
      expect(document.getElementById('accountSync')!.textContent).toContain('Not synced');
    });
  });

  it('reuses an unexpired saved session without requesting another code', async () => {
    const token = 't'.repeat(43);
    localStorage.setItem(sessionKey, JSON.stringify({
      token, expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1_000, cacheKey: 'a'.repeat(64),
    }));
    const fetch = vi.fn(async () => new Response(JSON.stringify(profile)));
    vi.stubGlobal('fetch', fetch);

    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();

    expect(fetch).toHaveBeenCalledWith(`${api}/profile`, expect.objectContaining({
      headers: { Authorization: `Bearer ${token}` },
    }));
    expect(document.body.classList.contains('account-locked')).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('revokes the server session and clears this device on sign-out', async () => {
    const token = 'u'.repeat(43);
    localStorage.setItem(sessionKey, JSON.stringify({
      token, expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1_000, cacheKey: 'b'.repeat(64),
    }));
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/auth/logout')) return new Response(null, { status: 204 });
      return new Response(JSON.stringify(profile));
    });
    vi.stubGlobal('fetch', fetch);

    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();
    document.querySelector<HTMLButtonElement>('#accountLogout')!.click();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(fetch).toHaveBeenCalledWith(`${api}/auth/logout`, expect.objectContaining({
      method: 'POST', headers: { Authorization: `Bearer ${token}` },
    }));
    expect(localStorage.getItem(sessionKey)).toBeNull();
    expect(document.body.classList.contains('account-locked')).toBe(true);
    expect(document.querySelector<HTMLFormElement>('#accountEmailForm')!.hidden).toBe(false);
  });

  it('clears local progress and the login session after whole-account deletion', async () => {
    const token = 'v'.repeat(43);
    localStorage.setItem(sessionKey, JSON.stringify({
      token, expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1_000, cacheKey: 'c'.repeat(64),
    }));
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/account')) return new Response(null, { status: 204 });
      return new Response(JSON.stringify(profile));
    });
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('confirm', () => true);

    const { startAccountApp } = await import('./accounts.ts');
    await startAccountApp();
    document.querySelector<HTMLButtonElement>('#accountDelete')!.click();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(fetch).toHaveBeenCalledWith(`${api}/account`, expect.objectContaining({
      method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
    }));
    expect(localStorage.length).toBe(0);
    expect(document.body.classList.contains('account-locked')).toBe(true);
    expect(document.querySelector<HTMLFormElement>('#accountEmailForm')!.hidden).toBe(false);
  });
});
