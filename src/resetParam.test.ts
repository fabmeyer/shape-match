import { describe, expect, it } from 'vitest';
import { keysToReset, withoutReset } from './resetParam.ts';

describe('?reset', () => {
  it('removes the game data but keeps the login session and other sites\' keys', () => {
    expect(keysToReset([
      'shape-match/progress/v1',
      'shape-match/tutorial/v1',
      'shape-match/account/v1/abc',
      'shape-match/auth-session/v1',
      'other-app/settings',
    ])).toEqual(['shape-match/progress/v1', 'shape-match/tutorial/v1', 'shape-match/account/v1/abc']);
  });

  it('takes the parameter out of the address and keeps the others', () => {
    expect(withoutReset('http://localhost:5173/?reset')).toBe('/');
    expect(withoutReset('http://localhost:5173/?task=house&reset&debug')).toBe('/?task=house&debug=');
    expect(withoutReset('http://localhost:5173/?task=house#x')).toBeNull();
  });
});
