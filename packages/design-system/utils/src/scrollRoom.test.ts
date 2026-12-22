import { describe, expect, it } from 'vitest';

import { scrollRoomPadding, scrollsBox } from './index';

describe('scrollRoomPadding', () => {
  it('keeps each side at least the paint room', () => {
    expect(scrollRoomPadding(['var(--we-space-300)', '8px', '8px', '8px'])).toBe(
      'max(var(--we-space-300), var(--we-paint-room, 0px)) max(8px, var(--we-paint-room, 0px)) max(8px, var(--we-paint-room, 0px)) max(8px, var(--we-paint-room, 0px))',
    );
  });

  it('writes a bare zero as a length, whole or as a fallback, so max() can compare it', () => {
    expect(scrollRoomPadding(['0', 'var(--x, 0)', '0.5rem', '10px'])).toBe(
      'max(0px, var(--we-paint-room, 0px)) max(var(--x, 0px), var(--we-paint-room, 0px)) max(0.5rem, var(--we-paint-room, 0px)) max(10px, var(--we-paint-room, 0px))',
    );
  });
});

describe('scrollsBox', () => {
  it('is a box that scrolls on either axis, and not one that clips', () => {
    expect(scrollsBox({ overflow: 'auto' })).toBe(true);
    expect(scrollsBox({ overflowY: 'scroll' })).toBe(true);
    expect(scrollsBox({ overflow: 'hidden' })).toBe(false);
    expect(scrollsBox({})).toBe(false);
  });
});
