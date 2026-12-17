import { describe, expect, it } from 'vitest';
import { subscriptParts } from './mathText.ts';

describe('subscripts in UI text', () => {
  it('turns P_ij and N_i(u) into subscripts', () => {
    expect(subscriptParts('control points P_ij: share R_ij(u, v)')).toEqual([
      { text: 'control points P' }, { text: '', sub: 'i,j' }, { text: ': share R' }, { text: '', sub: 'i,j' }, { text: '(u, v)' },
    ]);
    expect(subscriptParts('one curve N_i(u) per column')).toEqual([{ text: 'one curve N' }, { text: '', sub: 'i' }, { text: '(u) per column' }]);
  });

  it('leaves text without subscripts and constant names alone', () => {
    expect(subscriptParts('the shares add up to 1')).toEqual([{ text: 'the shares add up to 1' }]);
    expect(subscriptParts('E_START and snake_case')).toEqual([{ text: 'E_START and snake_case' }]);
  });
});
