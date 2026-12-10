// ?reset in the address: start the game as on a first visit (development builds only, see bootstrap.ts).
// Removes everything the game keeps in this browser's localStorage under "shape-match/": progress, tutorial
// state and the cached account data. The login session stays, so an online player is not signed out (their
// progress on the server is not touched; signing in loads it again). The parameter is then removed from the
// address, so a reload does not reset again. Pure parts first (tested in resetParam.test.ts).

export const RESET_PARAM = 'reset';
const PREFIX = 'shape-match/';
const KEEP = new Set(['shape-match/auth-session/v1']);

// which of these keys a reset removes
export function keysToReset(keys: readonly string[]): string[] {
  return keys.filter((k) => k.startsWith(PREFIX) && !KEEP.has(k));
}

// the address without the reset parameter, or null if it has none
export function withoutReset(href: string): string | null {
  const url = new URL(href);
  if (!url.searchParams.has(RESET_PARAM)) return null;
  url.searchParams.delete(RESET_PARAM);
  return url.pathname + url.search + url.hash;
}

// apply ?reset now, before anything reads the stored progress; returns the number of keys removed
export function applyResetParam(storage: Storage = localStorage, location: Location = window.location): number {
  const cleaned = withoutReset(location.href);
  if (cleaned === null) return 0;
  const keys = keysToReset(Array.from({ length: storage.length }, (_, i) => storage.key(i)!));
  for (const k of keys) storage.removeItem(k);
  history.replaceState(history.state, '', cleaned);
  console.info(`Shape Match: ?reset removed ${keys.length} stored item(s) from this browser.`);
  return keys.length;
}
