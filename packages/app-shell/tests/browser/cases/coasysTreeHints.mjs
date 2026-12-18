/**
 * The Coasys sidebar's hover hints sit on their triggers.
 *
 * The sidebar is drawn at `zoom: 0.77`, and its hints were placed as if it were not, so each one
 * floated short of its button with the arrow pointing at nothing. Every hint with a box of its own is
 * hovered in turn; the bubble's centre must be its trigger's centre, and it must not touch it.
 */
export const name = "the Coasys sidebar's hints sit on their triggers";
export const scenario = 'coasys:tree-dna';
export const widths = [320];

export async function check({ evaluate, hover, pointTo, screenshot }) {
  await evaluate(async () => {
    for (const item of document.querySelectorAll('we-tree-item')) item.open = true;
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  const count = await evaluate(() => document.querySelectorAll('we-tooltip').length);
  const problems = [];
  let checked = 0;
  for (let i = 0; i < count; i++) {
    const trigger = await evaluate((i) => {
      const tip = document.querySelectorAll('we-tooltip')[i];
      const box = (el) => (el.getBoundingClientRect().width > 0 ? el : null);
      const find = (el) =>
        box(el) ?? [...el.children, ...(el.shadowRoot?.children ?? [])].map(find).find(Boolean) ?? null;
      return find(tip) ? tip.content : null;
    }, i);
    if (!trigger) continue;
    await pointTo(1, 1);
    await hover('we-tooltip', i);
    await evaluate(() => new Promise((resolve) => setTimeout(resolve, 250)));
    const got = await evaluate((i) => {
      const tip = document.querySelectorAll('we-tooltip')[i];
      const anchor = tip.anchorEl.getBoundingClientRect();
      const bubble = tip.shadowRoot.querySelector("[part='tooltip']").getBoundingClientRect();
      return { content: tip.content, placement: tip.placement, open: tip.open, anchor, bubble };
    }, i);
    if (!got.open) continue;
    checked++;
    if (checked === 1 || got.content === 'Edit Social DNA')
      await screenshot(`sidebar-hint-${got.content.toLowerCase().replace(/\W+/g, '-')}`);
    const { anchor, bubble, placement, content } = got;
    const off = bubble.x + bubble.width / 2 - (anchor.x + anchor.width / 2);
    if (Math.abs(off) > 3) problems.push(`"${content}" is ${Math.round(off)}px off its trigger's centre`);
    const gap = placement === 'top' ? anchor.y - (bubble.y + bubble.height) : bubble.y - (anchor.y + anchor.height);
    if (Math.abs(gap - 10) > 3) problems.push(`"${content}" is ${Math.round(gap)}px from its trigger, not 10`);
  }
  if (checked < 5) problems.push(`only ${checked} hints opened; expected the sidebar's buttons`);
  return problems;
}
