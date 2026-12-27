/**
 * WE's mark keeps its whole shape under every theme.
 *
 * The sidebar draws it as a gradient masked by the mark, inside `we-image`. An image takes the
 * theme's surface radius, which is right for a photo. It reached the masked box too, and in a theme
 * with large corners (Hollyhock's Garden, 20px on a 36px mark) the rounded box cut the mark's
 * corners off. A mask is the picture's shape already, so nothing on the way to it may round or clip.
 * Run with `WE_BROWSER_SHOTS=<dir>` to see every theme's mark side by side.
 */
export const name = "WE's mark under every theme";
export const scenario = 'theme:marks';
export const widths = [1100];

export async function check({ evaluate, screenshot }) {
  await screenshot('mark-themes');
  const seen = await evaluate(() =>
    [...document.querySelectorAll('[id^="mark-"]')].map((cell) => {
      const image = cell.querySelector('we-image');
      const wrapper = image?.shadowRoot?.querySelector('.gradient-wrapper');
      if (!wrapper) return { theme: cell.id, missing: true };
      // Every box from the masked one out to the element: a radius on the masked box cuts its own
      // paint; one further out cuts only where that box also hides what overflows it.
      const clips = [];
      for (let el = wrapper; el; el = el.parentElement ?? el.getRootNode().host) {
        const s = getComputedStyle(el);
        const round = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].some(
          (c) => parseFloat(s[`border${c}Radius`]) > 0,
        );
        if (round && (el === wrapper || s.overflow !== 'visible' || s.clipPath !== 'none'))
          clips.push(`${el.className || el.localName} rounds ${s.borderRadius}`);
        if (el === image) break;
      }
      const box = wrapper.getBoundingClientRect();
      return { theme: cell.id, clips, width: box.width, mask: getComputedStyle(wrapper).maskImage };
    }),
  );
  const problems = [];
  if (seen.length < 20) problems.push(`only ${seen.length} themes drawn, so this proves little`);
  for (const s of seen) {
    if (s.missing) problems.push(`${s.theme}: no masked mark drawn`);
    else if (!s.mask || s.mask === 'none') problems.push(`${s.theme}: the mark has no mask`);
    else if (s.width < 30) problems.push(`${s.theme}: the mark is ${s.width}px wide, not 36`);
    else if (s.clips.length) problems.push(`${s.theme}: ${s.clips.join(', ')}, cutting the mark's corners`);
  }
  return problems;
}
