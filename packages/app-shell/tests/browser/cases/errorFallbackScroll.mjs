/**
 * The error fallback centres a short message and scrolls a long one from its first line to its
 * buttons.
 *
 * The fallback's scroller is as tall as the box it replaced. As a flex column it would shrink its
 * content to that height, and centred content taller than its box overflows both ends: what is above
 * the scroll origin cannot be scrolled to, so the icon and the heading were lost.
 */
export const name = 'the error fallback centres a short message and scrolls a long one end to end';
export const scenario = 'blank';
export const widths = [412];

const LONG = 'Cannot read properties of undefined (reading the title of a record that never arrived). '.repeat(20);

async function show({ evaluate }, message, width, height) {
  await evaluate(
    async ([m, w, h]) => {
      window.__harness.editorProbeDispose();
      window.__harness.errorFallbackProbe(m, w, h);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    },
    [message, width, height],
  );
}

/** Where the scroller, its first content and its buttons are, with the scroller at `end` or the top. */
function read({ evaluate }, end) {
  return evaluate((toEnd) => {
    const scroller = document.getElementById('fallback-box').firstElementChild;
    scroller.scrollTop = toEnd ? scroller.scrollHeight : 0;
    const rect = (el) => el.getBoundingClientRect();
    const retry = [...scroller.querySelectorAll('we-button')].find((b) => b.textContent.trim() === 'Try again');
    return {
      top: rect(scroller).top,
      bottom: rect(scroller).bottom,
      range: scroller.scrollHeight - scroller.clientHeight,
      icon: rect(scroller.querySelector('we-icon')).top,
      retryBottom: rect(retry).bottom,
      actionBottom: rect(document.getElementById('fallback-action')).bottom,
    };
  }, end);
}

export async function check(api, width) {
  const problems = [];
  const px = Math.round;

  await show(api, LONG, width, 300);
  const start = await read(api, false);
  await api.screenshot('error-fallback-top');
  const end = await read(api, true);
  await api.screenshot('error-fallback-end');
  if (start.range <= 0) problems.push('the long message does not scroll');
  if (start.icon < start.top - 1)
    problems.push(`unscrolled, the icon starts ${px(start.top - start.icon)}px above the box and cannot be reached`);
  for (const [button, bottom] of [
    ['Try again', end.retryBottom],
    ['Close', end.actionBottom],
  ]) {
    if (bottom > end.bottom + 1)
      problems.push(`scrolled to the end, "${button}" is ${px(bottom - end.bottom)}px below the box`);
  }

  await show(api, 'Cannot read properties of undefined', width, 600);
  const short = await read(api, false);
  const above = short.icon - short.top;
  const below = short.bottom - Math.max(short.retryBottom, short.actionBottom);
  if (short.range > 0) problems.push(`a short message scrolls by ${px(short.range)}px`);
  if (Math.abs(above - below) > 2)
    problems.push(`a short message is off centre: ${px(above)}px above it and ${px(below)}px below`);

  await api.call('editorProbeDispose');
  return problems;
}
