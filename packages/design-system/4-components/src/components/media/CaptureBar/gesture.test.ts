/**
 * Every path through the capture button. The machine is pure, so each test is a list of events and
 * what the bar should have said.
 */
import { describe, expect, it } from 'vitest';

import { type GestureEffect, type GestureEvent, type GestureState, IDLE, step } from './gesture';

function run(events: GestureEvent[], from: GestureState = IDLE) {
  let state = from;
  const said: GestureEffect[] = [];
  for (const event of events) {
    const next = step(state, event);
    state = next.state;
    said.push(...next.effects);
  }
  return { state, said };
}

const down: GestureEvent = { type: 'down', x: 100, y: 100, t: 0 };
const held: GestureEvent = { type: 'held', t: 300 };

describe('the capture button', () => {
  it('a tap films', () => {
    expect(run([down, { type: 'up' }]).said).toEqual(['tap']);
  });

  it('a hold speaks, and letting go sends', () => {
    const { said, state } = run([down, held, { type: 'up' }]);
    expect(said).toEqual(['start', 'send']);
    expect(state.phase).toBe('idle');
  });

  it('a timer that fires early is not a hold', () => {
    expect(run([down, { type: 'held', t: 100 }, { type: 'up' }]).said).toEqual(['tap']);
  });

  it('a flick up locks, and letting go then does nothing', () => {
    const { said, state } = run([down, held, { type: 'move', x: 100, y: 30 }, { type: 'up' }]);
    expect(said).toEqual(['start', 'lock']);
    expect(state.phase).toBe('locked');
  });

  it('locked, the arrow sends and Cancel cancels', () => {
    const locked = run([down, held, { type: 'move', x: 100, y: 30 }, { type: 'up' }]).state;
    expect(run([{ type: 'send' }], locked).said).toEqual(['send']);
    expect(run([{ type: 'cancel' }], locked).said).toEqual(['cancel']);
  });

  it('a slide all the way left cancels on release; part of the way still sends', () => {
    expect(run([down, held, { type: 'move', x: -30, y: 100 }, { type: 'up' }]).said).toEqual(['start', 'cancel']);
    expect(run([down, held, { type: 'move', x: 40, y: 100 }, { type: 'up' }]).said).toEqual(['start', 'send']);
  });

  it('reports how far it has travelled towards locking and cancelling', () => {
    const { state } = run([down, held, { type: 'move', x: 40, y: 70 }]);
    expect(state.rise).toBeCloseTo(0.5);
    expect(state.leave).toBeCloseTo(0.5);
  });

  it('a slide back from the edge is not a cancel', () => {
    const { said } = run([
      down,
      held,
      { type: 'move', x: -30, y: 100 },
      { type: 'move', x: 90, y: 100 },
      { type: 'up' },
    ]);
    expect(said).toEqual(['start', 'send']);
  });

  it('moving before the hold neither locks nor cancels', () => {
    expect(run([down, { type: 'move', x: 100, y: 0 }, { type: 'up' }]).said).toEqual(['tap']);
  });

  it('from the keyboard: one press starts hands-free, the next sends', () => {
    const first = run([{ type: 'key' }]);
    expect(first.said).toEqual(['start', 'lock']);
    expect(run([{ type: 'key' }], first.state).said).toEqual(['send']);
  });

  it('a recording that stopped by itself ends the gesture without a word', () => {
    const holding = run([down, held]).state;
    const { state, said } = run([{ type: 'reset' }], holding);
    expect(state).toEqual(IDLE);
    expect(said).toEqual([]);
  });

  it('a second press while one is held is ignored', () => {
    expect(run([down, held, { ...down, x: 0 }, { type: 'up' }]).said).toEqual(['start', 'send']);
  });
});
