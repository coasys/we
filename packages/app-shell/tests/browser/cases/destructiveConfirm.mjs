/**
 * A destructive confirmation answers in the red outline, not a solid red block: under Slate and a
 * light theme. `WE_BROWSER_SHOTS` photographs each.
 */
export const name = 'a destructive confirmation answers in the red outline';
export const scenario = 'dialog:destructive';
export const widths = [900];
export const scales = [0, 1];
const THEMES = ['slate', 'light'];
let run = 0;

export async function check({ evaluate, screenshot }) {
  const theme = THEMES[run++ % THEMES.length];
  await screenshot(`destructive-confirm-${theme}`);
  const seen = await evaluate(() => {
    const button = [...document.querySelectorAll('we-button')].find((b) => b.textContent.trim() === 'Discard');
    if (!button) return null;
    const base = getComputedStyle(button.shadowRoot.querySelector('[part=base]'));
    return { bg: base.backgroundColor, border: base.borderTopColor, width: base.borderTopWidth, text: base.color };
  });
  if (!seen) return [`${theme}: no Discard button`];
  const problems = [];
  if (seen.width === '0px') problems.push(`${theme}: Discard has no outline`);
  if (seen.bg !== 'rgba(0, 0, 0, 0)' && seen.bg === seen.border)
    problems.push(`${theme}: Discard is filled with ${seen.bg}, not outlined`);
  return problems;
}
