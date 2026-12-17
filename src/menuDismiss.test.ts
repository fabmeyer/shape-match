import { describe, expect, it } from 'vitest';
import { menuAction } from './menuDismiss.ts';

describe('toolbar menu (#14)', () => {
  it('closes on a press outside, not inside', () => {
    expect(menuAction(true, { type: 'pointerdown' }, false)).toBe('close');
    expect(menuAction(true, { type: 'pointerdown' }, true)).toBe('keep');
  });

  it('closes on Escape, not on other keys', () => {
    expect(menuAction(true, { type: 'keydown', key: 'Escape' }, false)).toBe('close');
    expect(menuAction(true, { type: 'keydown', key: 'z' }, false)).toBe('keep');
  });

  it('leaves a closed menu alone', () => {
    expect(menuAction(false, { type: 'pointerdown' }, false)).toBe('keep');
    expect(menuAction(false, { type: 'keydown', key: 'Escape' }, false)).toBe('keep');
  });
});
