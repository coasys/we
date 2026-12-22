/**
 * The theme's paint room (`--we-paint-room`): how far a glow or a ring can paint past its box.
 *
 * A content scroller (`we-scroll-area`) keeps it inside its edges, so what it holds is never cut off,
 * at the price of its content sitting that much further in than the box's edge. Where a scroller sits
 * in empty gutter, a template can hand the room back with `PAINT_ROOM_OUTSET` as a negative margin on
 * that axis: its content then lines up with its neighbours (a stream's chips and its box to write in),
 * and the band it reaches into holds nothing to cover. Not towards anything a scroll could pass over:
 * there the band would show scrolled rows over it.
 */
export const PAINT_ROOM = 'var(--we-paint-room, 0px)';
export const PAINT_ROOM_OUTSET = 'calc(-1 * var(--we-paint-room, 0px))';
