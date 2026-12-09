import type { CloudProgress } from './cloudProgress.ts';

export let accountSession: CloudProgress | undefined;

export function setAccountSession(session: CloudProgress | undefined): void {
  accountSession = session;
}
