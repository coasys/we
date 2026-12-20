/**
 * A member's `groupHoverProps` apply while its hover group is under the pointer, and a `current` row
 * is drawn in the theme's selected roles and says so to assistive technology.
 *
 * Without the group state an affordance shown "when the row is hovered" needed local state written
 * by pointer handlers on every row; without `current` every list spelled its chosen item's fill out
 * in a ternary, so no theme could say what chosen looks like.
 */
export const name = 'a hover group lights its member, and the current row is drawn as chosen';
export const scenario = 'state:group-current';
export const widths = [480];

export async function check({ evaluate, pointTo }) {
  const problems = [];
  const opacity = () => evaluate(() => getComputedStyle(document.querySelector('[data-probe="member"]')).opacity);

  if ((await opacity()) !== '0') problems.push(`the member shows before its group is hovered (${await opacity()})`);
  // The group's padding, well away from the member itself.
  const corner = await evaluate(() => {
    const r = document.querySelector('[data-probe="group"]').getBoundingClientRect();
    return { x: r.left + 4, y: r.top + 4 };
  });
  await pointTo(corner.x, corner.y);
  await new Promise((r) => setTimeout(r, 100));
  if ((await opacity()) !== '1')
    problems.push(`the member stays hidden while its group is hovered (${await opacity()})`);

  const looks = await evaluate(() => {
    const read = (probe) => {
      const el = document.querySelector(`[data-probe="${probe}"]`);
      return { bg: getComputedStyle(el).backgroundColor, aria: el.getAttribute('aria-current') };
    };
    const selected = getComputedStyle(document.documentElement).getPropertyValue('--we-role-selected').trim();
    const probe = document.createElement('div');
    probe.style.background = selected;
    document.body.append(probe);
    const want = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { current: read('current'), plain: read('plain'), want };
  });
  if (looks.current.bg !== looks.want)
    problems.push(`the current row is ${looks.current.bg}, not the theme's selected fill ${looks.want}`);
  if (looks.current.aria !== 'true')
    problems.push(`the current row does not say it is current (${looks.current.aria})`);
  if (looks.plain.bg === looks.want) problems.push('a row that is not current is drawn as chosen');
  return problems;
}
