import { PublicClientApplication } from '@azure/msal-browser';
import { parseNickname, parseProfile, type LeaderboardEntry, type PlayerProfile } from '../shared/account.ts';
import { allTasks } from './target.ts';
import { CloudProgress } from './cloudProgress.ts';
import { setAccountSession } from './accountSession.ts';
import './accounts.css';

export async function startAccountApp(): Promise<void> {
  const clientId = import.meta.env.VITE_AUTH_CLIENT_ID as string | undefined;
  const authority = import.meta.env.VITE_AUTH_AUTHORITY as string | undefined;
  const scope = import.meta.env.VITE_AUTH_SCOPE as string | undefined;
  const apiUrl = import.meta.env.VITE_API_URL as string | undefined;

  if (import.meta.env.DEV && !clientId && !authority && !scope && !apiUrl) {
    await import('./main.ts');
    return;
  }
  document.body.classList.add('account-locked');
  const gate = document.createElement('main');
  gate.id = 'accountGate';
  gate.innerHTML = `<h1>Shape Match</h1>
    <p>Sign in or create an account with an email code to play and save your Board progress. No invitation is needed.</p>
    <p id="accountMessage" role="status" aria-live="polite"></p>
    <button id="accountLogin" hidden>Sign in or create account with email</button>
    <form id="accountCreate" hidden>
      <label for="accountNickname">Public nickname (2-24 letters, numbers, spaces, _ or -)</label>
      <input id="accountNickname" name="nickname" minlength="2" maxlength="24" required autocomplete="nickname">
      <p>Your nickname and total Stars appear to signed-in players. Your email stays private.</p>
      <button>Create game profile</button>
    </form>`;
  document.body.append(gate);
  const notice = gate.querySelector<HTMLElement>('#accountMessage')!;
  try {
    if (!clientId || !authority || !scope || !apiUrl) {
      throw new Error('Online accounts are not configured. Set the VITE_AUTH_* and VITE_API_URL deployment settings and rebuild.');
    }
    await connectAccounts(gate, notice, { clientId, authority, scope, apiUrl });
  } catch (error) {
    notice.textContent = text(error);
    console.error('Shape Match account startup failed. See the sign-in screen for details.');
  }
}

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function connectAccounts(
  gate: HTMLElement, notice: HTMLElement,
  config: { clientId: string; authority: string; scope: string; apiUrl: string },
): Promise<void> {
  const authorityUrl = new URL(config.authority);
  const api = new URL(config.apiUrl);
  const authorityPath = authorityUrl.pathname.split('/').filter(Boolean);
  if (authorityUrl.protocol !== 'https:' || authorityUrl.hostname !== 'login.microsoftonline.com'
    || authorityPath.length !== 1 || ['common', 'organizations', 'consumers'].includes(authorityPath[0])
    || authorityUrl.search || authorityUrl.hash) {
    throw new Error('Use the HTTPS authority of the configured Entra workforce tenant.');
  }
  if (api.protocol !== 'https:' && !(import.meta.env.DEV && api.hostname === 'localhost')) {
    throw new Error('The account API must use HTTPS.');
  }
  const redirectUri = `${location.origin}/`;
  const auth = new PublicClientApplication({
    auth: { clientId: config.clientId, authority: config.authority, redirectUri, postLogoutRedirectUri: redirectUri },
    cache: { cacheLocation: 'sessionStorage' },
  });
  await auth.initialize();
  const redirect = await auth.handleRedirectPromise();
  const account = redirect?.account ?? auth.getActiveAccount() ?? auth.getAllAccounts()[0];
  if (account) auth.setActiveAccount(account);
  const login = () => auth.loginRedirect({ scopes: [config.scope] });
  const loginButton = gate.querySelector<HTMLButtonElement>('#accountLogin')!;
  loginButton.hidden = false;
  loginButton.onclick = () => { void login().catch((error: unknown) => { notice.textContent = text(error); }); };
  if (!account) {
    notice.textContent = 'No password or Microsoft account is required. Desktop Chrome or Edge with WebGPU is needed to play.';
    return;
  }
  notice.textContent = 'Loading cloud progress...';
  const levels = allTasks().map((task) => task.id);
  const cacheKey = `shape-match/account/v1/${account.homeAccountId}`;
  let storage: Storage | null = null;
  try { storage = window.localStorage; }
  catch { notice.textContent = 'Browser storage is unavailable; pending saves cannot survive closing this tab.'; }

  const request = async (path: string, method = 'GET', body?: unknown): Promise<unknown> => {
    const token = await auth.acquireTokenSilent({ account, scopes: [config.scope] });
    const response = await fetch(`${config.apiUrl.replace(/\/$/, '')}/${path}`, {
      method, headers: { Authorization: `Bearer ${token.accessToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 204) return undefined;
    const data: unknown = await response.json();
    if (!response.ok) {
      const error = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ? data.error : 'Account request failed.';
      throw new ApiError(response.status, error);
    }
    return data;
  };

  let profile: PlayerProfile;
  try {
    profile = parseProfile(await request('profile'), levels);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      let cacheWarning = '';
      try { storage?.removeItem(cacheKey); }
      catch { cacheWarning = ' The old browser cache could not be cleared; it will not be imported into your new profile.'; }
      const form = gate.querySelector<HTMLFormElement>('#accountCreate')!;
      form.hidden = false;
      notice.textContent = `Choose a nickname. Your new account starts with a fresh Board; old anonymous progress is not imported.${cacheWarning}`;
      form.onsubmit = (event) => {
        event.preventDefault();
        const button = form.querySelector('button')!;
        button.disabled = true;
        void (async () => {
          const nickname = parseNickname(new FormData(form).get('nickname'));
          await request('profile', 'POST', { nickname });
          location.reload();
        })().catch((error: unknown) => { notice.textContent = text(error); button.disabled = false; });
      };
      return;
    }
    throw error;
  }

  const bar = document.createElement('section');
  bar.id = 'accountBar';
  bar.setAttribute('aria-label', 'Account');
  bar.innerHTML = `<strong id="accountName"></strong>
    <button id="accountRetry">Sync now / retry</button><button id="accountReauth">Sign in again</button>
    <button id="accountLeaders">Leaderboard</button><button id="accountLogout">Sign out</button>
    <button id="accountDelete">Delete my account</button>
    <p id="accountSync" role="status" aria-live="polite"></p>`;
  const dialog = document.createElement('dialog');
  dialog.id = 'accountDialog';
  dialog.innerHTML = '<h2>Leaderboard</h2><p id="leaderStatus" role="status"></p><table><thead><tr><th>Rank</th><th>Player</th><th>Stars</th></tr></thead><tbody></tbody></table><button>Close</button>';
  dialog.querySelector('button')!.onclick = () => dialog.close();
  document.body.append(bar, dialog);
  const syncStatus = bar.querySelector<HTMLElement>('#accountSync')!;
  const cloud = new CloudProgress(profile, levels, storage, cacheKey,
    async (update) => parseProfile(await request('profile', 'PUT', update), levels),
    (message) => { syncStatus.textContent = message; });
  setAccountSession(cloud);
  bar.querySelector<HTMLElement>('#accountName')!.textContent = cloud.nickname;
  bar.querySelector<HTMLButtonElement>('#accountRetry')!.onclick = () => { void cloud.flush(true); };
  bar.querySelector<HTMLButtonElement>('#accountReauth')!.onclick = () => {
    void login().catch((error: unknown) => { syncStatus.textContent = text(error); });
  };
  bar.querySelector<HTMLButtonElement>('#accountLogout')!.onclick = () => {
    if (cloud.pending && !confirm('Some progress is not synced. Signing out can lose it if browser storage is unavailable or cleared. Sign out anyway?')) return;
    cloud.stop();
    document.body.classList.add('account-locked');
    gate.hidden = false;
    notice.textContent = 'Signing out...';
    void auth.logoutRedirect({ account }).catch((error: unknown) => { notice.textContent = text(error); });
  };
  bar.querySelector<HTMLButtonElement>('#accountDelete')!.onclick = () => {
    if (!confirm('Permanently delete your game progress and leaderboard entry? Your separate email login identity remains; contact the site administrator to remove it.')) return;
    const button = bar.querySelector<HTMLButtonElement>('#accountDelete')!;
    button.disabled = true;
    void (async () => {
      await request('profile', 'DELETE');
      cloud.stop();
      let cacheWarning = '';
      try { cloud.clear(); }
      catch { cacheWarning = ' This browser cache could not be cleared; clear the site data manually on this device.'; }
      document.body.classList.add('account-locked');
      gate.hidden = false;
      notice.textContent = `Game data deleted. Signing out. Your login identity remains until an administrator removes it.${cacheWarning}`;
      await auth.logoutRedirect({ account });
    })().catch((error: unknown) => { syncStatus.textContent = text(error); notice.textContent = text(error); button.disabled = false; });
  };
  bar.querySelector<HTMLButtonElement>('#accountLeaders')!.onclick = () => {
    dialog.showModal();
    const status = dialog.querySelector<HTMLElement>('#leaderStatus')!;
    const rows = dialog.querySelector('tbody')!;
    rows.replaceChildren();
    status.textContent = 'Loading saved results...';
    void request('leaderboard').then((value) => {
      const entries = leaderboard(value);
      status.textContent = "Total Best Stars. Equal totals share a rank. Casual results are reported by players' browsers.";
      rows.replaceChildren(...entries.map((entry) => {
        const row = document.createElement('tr');
        row.dataset.me = String(entry.me);
        for (const value of [entry.rank, `${entry.nickname}${entry.me ? ' (you)' : ''}`, entry.stars]) {
          const cell = document.createElement('td');
          cell.textContent = String(value);
          row.append(cell);
        }
        return row;
      }));
    }).catch((error: unknown) => { status.textContent = text(error); });
  };
  window.addEventListener('online', () => { void cloud.flush(); });
  setInterval(() => { if (cloud.pending) void cloud.flush(); }, 30_000);
  window.addEventListener('beforeunload', (event) => {
    if (cloud.pending) { event.preventDefault(); event.returnValue = ''; }
  });
  await import('./main.ts');
  gate.hidden = true;
  document.body.classList.remove('account-locked');
  void cloud.flush();
}

function leaderboard(value: unknown): LeaderboardEntry[] {
  if (!Array.isArray(value)) throw new Error('Invalid leaderboard response.');
  return value.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || !('nickname' in entry) || !('stars' in entry) || !('rank' in entry) || !('me' in entry)
      || typeof entry.nickname !== 'string' || typeof entry.stars !== 'number' || typeof entry.rank !== 'number' || typeof entry.me !== 'boolean') {
      throw new Error('Invalid leaderboard entry.');
    }
    return { nickname: entry.nickname, stars: entry.stars, rank: entry.rank, me: entry.me };
  });
}

function text(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected account error. Retry or sign in again.';
}
