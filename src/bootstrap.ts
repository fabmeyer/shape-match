import { startAccountApp } from './accounts.ts';
import { applyResetParam } from './resetParam.ts';

// ?reset: start as on a first visit (resetParam.ts). Development builds only (npm run dev), so a link
// can't wipe a player's progress in the deployed game
if (import.meta.env.DEV) applyResetParam();

await startAccountApp();
