/**
 * A hint inside a zoomed lane points at its trigger.
 *
 * The Coasys sidebar is drawn at `zoom: 0.77`. Floating UI answers in viewport pixels and the bubble
 * takes them as `left`/`top`, which the zoom then scaled: every hint in the sidebar sat short of its
 * trigger, further short the further the trigger was from the page's origin, with its arrow
 * pointing at nothing. Measured as the bubble's centre against its trigger's, and its gap to it.
 */
export const name = 'a hint in a zoomed lane points at its trigger';
export const scenario = 'tooltip:zoomed';
export const widths = [1280];

export async function check({ evaluate, screenshot }) {
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
  await screenshot('hints-in-a-zoomed-lane');
  const rows = await evaluate(() =>
    [...document.querySelectorAll('we-tooltip')].map((t) => {
      const r = (el) => el.getBoundingClientRect();
      const bubble = r(t.shadowRoot.querySelector("[part='tooltip']"));
      const trigger = r(t.querySelector('we-button'));
      return { placement: t.placement, bubble, trigger };
    }),
  );
  const problems = [];
  if (rows.length !== 2) return [`expected two open hints, found ${rows.length}`];
  for (const { placement, bubble, trigger } of rows) {
    const off = bubble.x + bubble.width / 2 - (trigger.x + trigger.width / 2);
    if (Math.abs(off) > 3) problems.push(`a ${placement} hint is ${Math.round(off)}px off its trigger's centre`);
    // The offset is 10px; the arrow sits in it.
    const gap = placement === 'top' ? trigger.y - (bubble.y + bubble.height) : bubble.y - (trigger.y + trigger.height);
    if (Math.abs(gap - 10) > 3) problems.push(`a ${placement} hint is ${Math.round(gap)}px from its trigger, not 10`);
  }
  return problems;
}
