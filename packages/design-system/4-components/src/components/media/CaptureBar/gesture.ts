/**
 * The capture button's gestures, as a pure machine: a press, a hold, a flick up, a slide left, a tap.
 *
 * Kept apart from the component so every path can be tested without a pointer — and because the
 * paths are where a recorder goes wrong. A hold that starts recording and a tap that films share a
 * press; a slide that cancels and a release that sends share a hold; and once locked, letting go must
 * do nothing at all.
 *
 *     idle ──press──▶ pressing ──held holdMs──▶ holding ──flick up──▶ locked
 *                        │                        │                      │
 *                      release                 release                send / cancel
 *                        ▼                        ▼                      ▼
 *                   idle (+ tap)        idle (+ send, or cancel     idle (+ send / cancel)
 *                                       when slid all the way left)
 *
 * From the keyboard there is no hold: the button toggles a hands-free recording, starting it locked
 * and sending it on the next press.
 */

export type GesturePhase = 'idle' | 'pressing' | 'holding' | 'locked';

/** What the machine asks the bar to say. */
export type GestureEffect = 'tap' | 'start' | 'lock' | 'send' | 'cancel';

export interface GestureState {
  phase: GesturePhase;
  /** Where and when the press began. */
  x: number;
  y: number;
  t: number;
  /** How far the thumb has flicked towards the lock, 0–1. */
  rise: number;
  /** How far it has slid towards cancelling, 0–1. */
  leave: number;
}

export type GestureEvent =
  | { type: 'down'; x: number; y: number; t: number }
  | { type: 'move'; x: number; y: number }
  | { type: 'held'; t: number }
  | { type: 'up' }
  /** The send arrow, while locked. */
  | { type: 'send' }
  /** The Cancel button, while locked — or the recording ended without the bar (it hit its length, or never started). */
  | { type: 'cancel' }
  /** The recording stopped by itself: back to idle, saying nothing. */
  | { type: 'reset' }
  /** The button pressed from the keyboard. */
  | { type: 'key' };

export interface GestureOptions {
  /** How long a press must last to be a hold. Default 260 ms. */
  holdMs: number;
  /** How far up a flick must travel to lock. Default 60 px. */
  lockPx: number;
  /** How far left a slide must travel to cancel. Default 120 px. */
  cancelPx: number;
}

export const GESTURE_DEFAULTS: GestureOptions = { holdMs: 260, lockPx: 60, cancelPx: 120 };

export const IDLE: GestureState = { phase: 'idle', x: 0, y: 0, t: 0, rise: 0, leave: 0 };

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** One step: the next state, and what the bar should say because of it. */
export function step(
  state: GestureState,
  event: GestureEvent,
  options: GestureOptions = GESTURE_DEFAULTS,
): { state: GestureState; effects: GestureEffect[] } {
  const stay = { state, effects: [] as GestureEffect[] };
  switch (event.type) {
    case 'down':
      if (state.phase !== 'idle') return stay;
      return { state: { ...IDLE, phase: 'pressing', x: event.x, y: event.y, t: event.t }, effects: [] };

    case 'held':
      if (state.phase !== 'pressing' || event.t - state.t < options.holdMs) return stay;
      return { state: { ...state, phase: 'holding' }, effects: ['start'] };

    case 'move': {
      if (state.phase !== 'holding') return stay;
      const dx = event.x - state.x;
      const dy = event.y - state.y;
      if (-dy >= options.lockPx) return { state: { ...state, phase: 'locked', rise: 0, leave: 0 }, effects: ['lock'] };
      return {
        state: { ...state, rise: clamp(-dy / options.lockPx), leave: clamp(-dx / options.cancelPx) },
        effects: [],
      };
    }

    case 'up':
      if (state.phase === 'pressing') return { state: IDLE, effects: ['tap'] };
      if (state.phase === 'holding') return { state: IDLE, effects: [state.leave >= 1 ? 'cancel' : 'send'] };
      // Locked: letting go is how a hands-free recording begins, not how it ends.
      return stay;

    case 'send':
      return state.phase === 'locked' || state.phase === 'holding' ? { state: IDLE, effects: ['send'] } : stay;

    case 'cancel':
      return state.phase === 'idle' ? stay : { state: IDLE, effects: state.phase === 'pressing' ? [] : ['cancel'] };

    case 'reset':
      return { state: IDLE, effects: [] };

    case 'key':
      if (state.phase === 'idle') return { state: { ...IDLE, phase: 'locked' }, effects: ['start', 'lock'] };
      if (state.phase === 'locked') return { state: IDLE, effects: ['send'] };
      return stay;
  }
}
