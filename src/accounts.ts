import { parseNickname, parseProfile, type LeaderboardEntry, type PlayerProfile } from '../shared/account.ts';
import { allTasks } from './target.ts';
import { CloudProgress } from './cloudProgress.ts';
import { accountSession, setAccountSession } from './accountSession.ts';
import './game.css';
import './accounts.css';

const SESSION_STORAGE_KEY = 'shape-match/auth-session/v1';

interface BrowserSession {
  token: string;
  expiresAt: number;
  cacheKey: string;
}

export async function startAccountApp(): Promise<void> {
  const configuredApiUrl = import.meta.env.VITE_API_URL as string | undefined;
  if (import.meta.env.DEV && !configuredApiUrl) {
    await import('./main.ts');
    return;
  }

  document.body.classList.add('account-locked');
  const gate = document.createElement('main');
  gate.id = 'accountGate';
  gate.innerHTML = `<h1 class="party-title" aria-label="Shape Match">Shape<br>Match!</h1>
    <p>Sign in with an email code to play and save your Board progress. No password is needed.</p>
    <p id="accountMessage" role="status" aria-live="polite"></p>
    <form id="accountEmailForm">
      <label for="accountEmail">Email address</label>
      <input id="accountEmail" name="email" type="email" maxlength="254" required autocomplete="email">
      <button>Send sign-in code</button>
    </form>
    <form id="accountCodeForm" hidden>
      <label for="accountCode">Six-digit email code</label>
      <input id="accountCode" name="code" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required autocomplete="one-time-code">
      <button>Verify and sign in</button>
      <button id="accountChangeEmail" type="button">Use a different email</button>
    </form>
    <form id="accountCreate" hidden>
      <label for="accountNickname">Public nickname (2-24 letters, numbers, spaces, _ or -)</label>
      <input id="accountNickname" name="nickname" minlength="2" maxlength="24" required autocomplete="nickname">
      <p>Your nickname and total Stars appear to signed-in players. Your email stays private.</p>
      <button>Create game profile</button>
    </form>`;
  document.body.append(gate);
  const notice = gate.querySelector<HTMLElement>('#accountMessage')!;
  let storage: Storage | null = null;
  let storageWarning = '';
  let apiUrl: string | undefined;
  try { storage = window.localStorage; }
  catch { storageWarning = ' Browser storage is unavailable; this sign-in will not be remembered on this device.'; }

  try {
    if (!configuredApiUrl) {
      throw new Error('Online accounts are not configured. Set VITE_API_URL and rebuild.');
    }
    apiUrl = validateApiUrl(configuredApiUrl);
    const saved = readSession(storage);
    if (saved && saved.expiresAt > Date.now()) {
      try {
        await connectSession(gate, notice, apiUrl, saved, storage, storageWarning);
        return;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        storageWarning = `Your sign-in expired. Request a new email code. ${clearSavedSession(storage)}`;
      }
    } else if (saved) {
      storageWarning = `Your sign-in expired. Request a new email code. ${clearSavedSession(storage)}`;
    }
    showSignIn(gate, notice, apiUrl, storage, storageWarning);
  } catch (error) {
    notice.textContent = text(error);
    if (apiUrl) showSignIn(gate, notice, apiUrl, storage, text(error));
    else showEmailForm(gate);
    console.error('Shape Match account startup failed. See the sign-in screen for details.');
  }
}

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function connectSession(
  gate: HTMLElement,
  notice: HTMLElement,
  apiUrl: string,
  session: BrowserSession,
  storage: Storage | null,
  storageWarning: string,
): Promise<void> {
  notice.textContent = 'Loading cloud progress...';
  const levels = allTasks().map((task) => task.id);
  const request = (path: string, method = 'GET', body?: unknown) =>
    apiRequest(apiUrl, path, method, body, session.token);

  let profile: PlayerProfile;
  try {
    profile = parseProfile(await request('profile'), levels);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
    showCreateProfile(gate, notice, request, storageWarning);
    return;
  }

  const bar = document.createElement('section');
  bar.id = 'accountBar';
  bar.setAttribute('aria-label', 'Account');
  bar.innerHTML = `<details id="accountMenu">
    <summary>User menu: <strong id="accountName"></strong></summary>
    <div class="account-menu-items">
      <button id="accountRetry">Sync now / retry</button>
      <button id="accountLeaders">Leaderboard</button>
      <a id="accountFeedback" href="https://forms.cloud.microsoft/e/C2qKgRMjAs" target="_blank" rel="noopener noreferrer" aria-label="Send feedback (opens Microsoft Forms in a new tab)">Send feedback</a>
      <button id="accountLogout">Sign out</button>
      <button id="accountDelete">Delete my account</button>
      <p id="accountSync" role="status" aria-live="polite"></p>
    </div>
  </details>`;
  const dialog = document.createElement('dialog');
  dialog.id = 'accountDialog';
  dialog.innerHTML = '<h2>Leaderboard</h2><p id="leaderStatus" role="status"></p><table><thead><tr><th>Rank</th><th>Player</th><th>Stars</th></tr></thead><tbody></tbody></table><button>Close</button>';
  dialog.querySelector('button')!.onclick = () => dialog.close();
  document.body.append(bar, dialog);
  const syncStatus = bar.querySelector<HTMLElement>('#accountSync')!;
  const menu = bar.querySelector<HTMLDetailsElement>('#accountMenu')!;
  const cloud = new CloudProgress(
    profile, levels, storage, progressCacheKey(session),
    async (update) => parseProfile(await request('profile', 'PUT', update), levels),
    (message, hasError) => {
      syncStatus.textContent = message;
      if (hasError) menu.open = true;
    },
  );
  setAccountSession(cloud);
  bar.querySelector<HTMLElement>('#accountName')!.textContent = cloud.nickname;
  if (storageWarning) {
    syncStatus.textContent = storageWarning;
    menu.open = true;
  }
  bar.querySelector<HTMLButtonElement>('#accountRetry')!.onclick = () => { void cloud.flush(true); };

  const onlineHandler = () => { void cloud.flush(); };
  const interval = window.setInterval(() => { if (cloud.pending) void cloud.flush(); }, 30_000);
  window.addEventListener('online', onlineHandler);
  window.addEventListener('beforeunload', warnBeforeUnload);

  const endSession = () => {
    cloud.stop();
    setAccountSession(undefined);
    window.clearInterval(interval);
    window.removeEventListener('online', onlineHandler);
    window.removeEventListener('beforeunload', warnBeforeUnload);
    bar.remove();
    dialog.remove();
    document.body.classList.add('account-locked');
    gate.hidden = false;
  };

  bar.querySelector<HTMLButtonElement>('#accountLogout')!.onclick = () => {
    if (cloud.pending && !confirm('Some progress is not synced. Signing out can lose it if browser storage is unavailable or cleared. Sign out anyway?')) return;
    const button = bar.querySelector<HTMLButtonElement>('#accountLogout')!;
    button.disabled = true;
    void (async () => {
      let signOutMessage: string;
      try {
        await request('auth/logout', 'POST');
        signOutMessage = 'Signed out.';
      } catch (error) {
        signOutMessage = `Signed out on this device. The server could not confirm revocation: ${text(error)} The session expires within 30 days.`;
      }
      signOutMessage += ` ${clearSavedSession(storage)}`;
      endSession();
      showSignIn(gate, notice, apiUrl, storage, signOutMessage);
    })().catch((error: unknown) => { notice.textContent = text(error); });
  };

  bar.querySelector<HTMLButtonElement>('#accountDelete')!.onclick = () => {
    if (!confirm('Permanently delete your email login, all sessions, saved game progress, leaderboard entry, and local pending saves? This cannot be undone.')) return;
    const button = bar.querySelector<HTMLButtonElement>('#accountDelete')!;
    button.disabled = true;
    void (async () => {
      await request('account', 'DELETE');
      let cacheWarning = '';
      try { cloud.clear(); }
      catch { cacheWarning = " The local progress cache could not be cleared; remove this site's browser data manually."; }
      cacheWarning += ` ${clearSavedSession(storage)}`;
      endSession();
      showSignIn(gate, notice, apiUrl, storage, `Account deleted.${cacheWarning}`);
    })().catch((error: unknown) => {
      syncStatus.textContent = text(error);
      button.disabled = false;
    });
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

  await import('./main.ts');
  gate.hidden = true;
  document.body.classList.remove('account-locked');
  void cloud.flush();
}

function showSignIn(
  gate: HTMLElement,
  notice: HTMLElement,
  apiUrl: string,
  storage: Storage | null,
  initialMessage = '',
): void {
  showEmailForm(gate);
  const emailForm = gate.querySelector<HTMLFormElement>('#accountEmailForm')!;
  const codeForm = gate.querySelector<HTMLFormElement>('#accountCodeForm')!;
  const emailInput = gate.querySelector<HTMLInputElement>('#accountEmail')!;
  const codeInput = gate.querySelector<HTMLInputElement>('#accountCode')!;
  const emailButton = emailForm.querySelector<HTMLButtonElement>('button')!;
  const codeButton = codeForm.querySelector<HTMLButtonElement>('button')!;
  const changeEmail = gate.querySelector<HTMLButtonElement>('#accountChangeEmail')!;
  notice.textContent = initialMessage;

  emailForm.onsubmit = (event) => {
    event.preventDefault();
    emailButton.disabled = true;
    const email = emailInput.value.trim();
    void apiRequest(apiUrl, 'auth/request-code', 'POST', { email }).then(() => {
      codeForm.hidden = false;
      emailForm.hidden = true;
      codeInput.value = '';
      notice.textContent = 'If this address can receive email, a sign-in code has been sent. Enter it below.';
      codeInput.focus();
    }).catch((error: unknown) => {
      notice.textContent = text(error);
      emailButton.disabled = false;
    });
  };

  codeForm.onsubmit = (event) => {
    event.preventDefault();
    codeButton.disabled = true;
    const email = emailInput.value.trim();
    const code = codeInput.value.trim();
    void (async () => {
      const result = await apiRequest(apiUrl, 'auth/verify-code', 'POST', { email, code });
      const cacheKey = await cacheKeyForEmail(email);
      const session = parseSession(result, cacheKey);
      const persistenceWarning = saveSession(storage, session);
      await connectSession(gate, notice, apiUrl, session, storage, persistenceWarning);
    })().catch((error: unknown) => {
      notice.textContent = text(error);
      codeButton.disabled = false;
    });
  };

  changeEmail.onclick = () => {
    codeForm.hidden = true;
    emailForm.hidden = false;
    codeInput.value = '';
    notice.textContent = 'Enter an email address to request a new code.';
    emailInput.focus();
  };
}

function showCreateProfile(
  gate: HTMLElement,
  notice: HTMLElement,
  request: (path: string, method?: string, body?: unknown) => Promise<unknown>,
  storageWarning: string,
): void {
  gate.querySelector<HTMLFormElement>('#accountEmailForm')!.hidden = true;
  gate.querySelector<HTMLFormElement>('#accountCodeForm')!.hidden = true;
  const form = gate.querySelector<HTMLFormElement>('#accountCreate')!;
  form.hidden = false;
  notice.textContent = `Choose a nickname. Your new account starts with a fresh Board; old anonymous progress is not imported.${storageWarning}`;
  form.onsubmit = (event) => {
    event.preventDefault();
    const button = form.querySelector<HTMLButtonElement>('button')!;
    button.disabled = true;
    void (async () => {
      const nickname = parseNickname(new FormData(form).get('nickname'));
      await request('profile', 'POST', { nickname });
      location.reload();
    })().catch((error: unknown) => {
      notice.textContent = text(error);
      button.disabled = false;
    });
  };
}

async function apiRequest(
  apiUrl: string,
  path: string,
  method = 'GET',
  body?: unknown,
  token?: string,
): Promise<unknown> {
  const response = await fetch(`${apiUrl.replace(/\/$/, '')}/${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 204) return undefined;
  let data: unknown;
  try { data = await response.json() as unknown; }
  catch { throw new Error('The account API returned an invalid response.'); }
  if (!response.ok) {
    const error = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
      ? data.error : 'Account request failed.';
    throw new ApiError(response.status, error);
  }
  return data;
}

function validateApiUrl(value: string): string {
  const url = new URL(value);
  if ((url.protocol !== 'https:' && !(import.meta.env.DEV && url.hostname === 'localhost'))
    || url.username || url.password || url.search || url.hash) {
    throw new Error('The account API must use HTTPS.');
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

function readSession(storage: Storage | null): BrowserSession | undefined {
  const raw = storage?.getItem(SESSION_STORAGE_KEY);
  if (!raw) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object' && 'token' in value && 'expiresAt' in value && 'cacheKey' in value
      && typeof value.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value.token)
      && typeof value.expiresAt === 'number' && Number.isFinite(value.expiresAt)
      && typeof value.cacheKey === 'string' && /^[a-f0-9]{64}$/.test(value.cacheKey)) {
      return { token: value.token, expiresAt: value.expiresAt, cacheKey: value.cacheKey };
    }
  } catch {
    clearSavedSession(storage);
    throw new Error('The saved sign-in could not be read. Request a new email code.');
  }
  clearSavedSession(storage);
  return undefined;
}

function parseSession(value: unknown, cacheKey: string): BrowserSession {
  if (!value || typeof value !== 'object' || !('token' in value) || !('expiresAt' in value)
    || typeof value.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value.token)
    || typeof value.expiresAt !== 'number' || !Number.isFinite(value.expiresAt) || value.expiresAt <= Date.now()) {
    throw new Error('The account API returned an invalid sign-in session.');
  }
  return { token: value.token, expiresAt: value.expiresAt, cacheKey };
}

function saveSession(storage: Storage | null, session: BrowserSession): string {
  try {
    if (!storage) throw new Error('Browser storage is unavailable.');
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    return '';
  } catch {
    return ' This sign-in cannot be remembered on this device; it will end when the page closes.';
  }
}

function clearSavedSession(storage: Storage | null): string {
  try {
    storage?.removeItem(SESSION_STORAGE_KEY);
    return '';
  } catch {
    return ' The saved sign-in could not be cleared from browser storage.';
  }
}

function progressCacheKey(session: BrowserSession): string {
  return `shape-match/account/v1/${session.cacheKey}`;
}

async function cacheKeyForEmail(email: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.trim().toLowerCase()));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function showEmailForm(gate: HTMLElement): void {
  gate.querySelector<HTMLFormElement>('#accountEmailForm')!.hidden = false;
  gate.querySelector<HTMLFormElement>('#accountCodeForm')!.hidden = true;
  gate.querySelector<HTMLFormElement>('#accountCreate')!.hidden = true;
}

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  if (accountSession?.pending) { event.preventDefault(); event.returnValue = ''; }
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
  return error instanceof Error ? error.message : 'Unexpected account error. Retry or request a new code.';
}
