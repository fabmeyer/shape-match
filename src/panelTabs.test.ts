import { describe, expect, it } from 'vitest';
import { tabFromKey } from './panelTabs.ts';

describe('side panel tabs', () => {
  it('moves with the arrow keys and wraps around', () => {
    expect(tabFromKey('ArrowRight', 0, 3)).toBe(1);
    expect(tabFromKey('ArrowRight', 2, 3)).toBe(0);
    expect(tabFromKey('ArrowLeft', 0, 3)).toBe(2);
    expect(tabFromKey('Home', 2, 3)).toBe(0);
    expect(tabFromKey('End', 0, 3)).toBe(2);
    expect(tabFromKey('Enter', 1, 3)).toBeUndefined();
  });
});
