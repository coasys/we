/**
 * The Coasys rail in host mode, drawn with the Coasys app's own bag (`APP_TIER`) as the real build
 * draws it: exactly the host entries, no spaces, no AI chat. The harness's chrome bag hid that the
 * app could not read `hostMode`; this case would have shown it.
 */
export const name = 'host mode: the Coasys rail, at the Coasys app tier, holds only the host entries';
export const scenario = 'host-mode-app:coasys-rail';
export const widths = [390, 1280];

const RAIL = ['Dashboard', 'Users', 'Prices', 'Wallet', 'Host', 'Settings', 'Stop hosting'];
const PERSONAL = ['Club Business', 'Family', 'AI chat', 'Spaces'];

const labels = (evaluate) =>
  evaluate(() => {
    const found = new Set();
    for (const el of document.getElementById('mount').querySelectorAll('*')) {
      for (const v of [el.label, el.getAttribute('aria-label'), el.getAttribute('title')])
        if (typeof v === 'string' && v) found.add(v.trim());
      if (el.childElementCount === 0 && el.textContent) found.add(el.textContent.trim());
    }
    return [...found];
  });

export async function check({ call, evaluate, screenshot }, width) {
  const problems = [];
  await call('mount', scenario, width, width);
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 80)));
  if (width < 640) {
    const opened = await evaluate(() => {
      const menu = [...document.querySelectorAll('we-button')].find((b) => b.label === 'Menu');
      menu?.click();
      return !!menu;
    });
    if (!opened) problems.push('phone menu button missing');
    await evaluate(() => new Promise((resolve) => setTimeout(resolve, 450)));
  }
  const found = await labels(evaluate);
  const text = await evaluate(() => document.getElementById('mount').textContent);
  for (const entry of RAIL) if (!found.includes(entry)) problems.push(`rail entry "${entry}" missing`);
  for (const not of PERSONAL) if (text.includes(not)) problems.push(`"${not}" shown in host mode`);
  await screenshot('host-mode-coasys-rail');
  return problems;
}
