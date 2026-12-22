/**
 * Drawings mounted a few per frame rather than all at once.
 *
 * A grid of live previews mounts a whole template in each card, synchronously. Forty of them at once
 * is one long task: the page cannot scroll or animate until every card is laid out, so a spinner
 * standing in for them cannot spin either. Each drawing asks for its turn here; each frame takes turns
 * until its budget is spent, and the rest wait for the next frame.
 */

/** How long one frame may spend mounting drawings, in milliseconds. At least one is always drawn. */
const FRAME_BUDGET_MS = 8;

const waiting: Array<() => void> = [];
let scheduled = false;

function drain() {
  scheduled = false;
  const start = performance.now();
  do {
    waiting.shift()?.();
  } while (waiting.length && performance.now() - start < FRAME_BUDGET_MS);
  if (waiting.length) schedule();
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(drain);
}

/** Run `draw` on a coming frame, in turn. The returned function takes it out of the queue. */
export function drawSoon(draw: () => void): () => void {
  if (typeof requestAnimationFrame === 'undefined') {
    draw();
    return () => {};
  }
  waiting.push(draw);
  schedule();
  return () => {
    const at = waiting.indexOf(draw);
    if (at >= 0) waiting.splice(at, 1);
  };
}
