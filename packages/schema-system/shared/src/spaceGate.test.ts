import { describe, expect, it } from 'vitest';

import { spaceGateFor } from './spaceGate';

const at = ['space', 'space-1'];

describe('spaceGateFor', () => {
  it('draws nothing of its own away from a space address', () => {
    expect(spaceGateFor({ segments: ['settings'], heldKnown: true, held: true })).toBeNull();
  });

  it('joins a space this person does not hold', () => {
    expect(spaceGateFor({ segments: at, heldKnown: true, held: false })).toBe('join');
  });

  it('waits while the held spaces are still arriving', () => {
    expect(spaceGateFor({ segments: at, heldKnown: false, held: false })).toBe('pending');
  });

  it('sets up a dataset that is not a WE space', () => {
    expect(spaceGateFor({ segments: at, heldKnown: true, held: true, onScreen: { weSpace: false } })).toBe(
      'initialize',
    );
  });

  it('draws the space routes for a WE space that asks nothing', () => {
    expect(spaceGateFor({ segments: at, heldKnown: true, held: true, onScreen: { weSpace: true } })).toBeNull();
    expect(
      spaceGateFor({ segments: at, heldKnown: true, held: true, onScreen: { weSpace: true, admissionNeeded: false } }),
    ).toBeNull();
  });

  it('asks for vouches in a WE space that needs them', () => {
    expect(
      spaceGateFor({ segments: at, heldKnown: true, held: true, onScreen: { weSpace: true, admissionNeeded: true } }),
    ).toBe('vouches');
  });
});
