/**
 * The renderer's default behaviours, in an order that lets a press on a line reach `select`. See
 * `pan-zoom and select, in both orders` in the core's behaviour tests for why the order is the contract.
 */
import { describe, expect, it } from 'vitest';

import { DEFAULT_BEHAVIOURS } from './GraphView.solid';

describe('the default behaviours', () => {
  it('put select before pan-zoom, so a line can be clicked and the background clears', () => {
    expect(DEFAULT_BEHAVIOURS.indexOf('select')).toBeGreaterThanOrEqual(0);
    expect(DEFAULT_BEHAVIOURS.indexOf('select')).toBeLessThan(DEFAULT_BEHAVIOURS.indexOf('pan-zoom'));
  });
});
