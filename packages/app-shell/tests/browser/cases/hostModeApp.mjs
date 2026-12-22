/**
 * Host mode is the whole app: the Coasys rail holds the host's pages (Dashboard, Users, Prices,
 * Wallet, Node, Settings, Stop hosting) instead of the person's spaces and assistant, beside the host
 * view on each of its pages. The person has spaces in the store; none may show anywhere.
 */
export const name = 'host mode: the rail holds the host pages, never the spaces, on every host page';
export const scenario = 'host-mode-app:dashboard';
export const widths = [390, 1280];

const PERSONAL = ['Club Business', 'Family', 'AI chat', 'Spaces'];

const PAGES = [
  ['dashboard', ['Host mode', '12.50 HF', 'out-of-credits@example.org is out of credits.', '2026-12-14 19:05'], []],
  ['users', ['tenant@example.org', 'out-of-credits@example.org'], []],
  ['prices', ['Local LLM'], []],
  ['wallet', ['Pay out automatically', 'skips a payout smaller than 5.00.'], ['above .']],
  ['wallet-no-payout', ['Automatic payout is not supported by this node.'], ['Pay out automatically']],
  ['node', ['Hosting'], []],
  ['stop', ['Stop hosting on this computer?', 'Cancel'], []],
  ['node-no-address', ['No public address is saved on this device.', 'Add public address'], ['Verify now']],
  ['node-unverified', ['https://host.example:12001 is not verified yet.', 'Verify now'], ['Add public address']],
];

const RAIL = ['Dashboard', 'Users', 'Prices', 'Wallet', 'Node', 'Settings', 'Stop hosting'];

/** Rail entries present, by the label each carries (a collapsed rail shows icons, its labels named for assistive tech). */
const railLabels = (evaluate) =>
  evaluate(() => {
    const found = new Set();
    for (const el of document.getElementById('mount').querySelectorAll('*')) {
      for (const v of [el.label, el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('tooltip')])
        if (typeof v === 'string' && v) found.add(v.trim());
      if (el.childElementCount === 0 && el.textContent) found.add(el.textContent.trim());
    }
    return [...found];
  });

const frame = (evaluate) =>
  evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 60))));

export async function check({ call, evaluate, screenshot }, width) {
  const problems = [];
  for (const [page, expected, absent] of PAGES) {
    await call('mount', `host-mode-app:${page}`, width, width);
    await frame(evaluate);
    const state = await evaluate(() => ({
      text: document.getElementById('mount').innerText,
      all: document.getElementById('mount').textContent,
      overflow: (() => {
        const f = document.getElementById('host-frame');
        return f ? f.scrollWidth > f.clientWidth + 1 : true;
      })(),
    }));
    for (const want of expected) if (!state.all.includes(want)) problems.push(`${page}: "${want}" missing`);
    for (const not of [...absent, ...PERSONAL])
      if (state.all.includes(not)) problems.push(`${page}: "${not}" shown in host mode`);
    if (width >= 640) {
      const labels = await railLabels(evaluate);
      for (const entry of RAIL) if (!labels.includes(entry)) problems.push(`${page}: rail entry "${entry}" missing`);
    }
    if (state.overflow) problems.push(`${page}: the host page overflows its frame`);
    await screenshot(`host-mode-${page}`);
    // The public-address warnings, close up: on a phone they sit below the fold.
    if (page.startsWith('node-')) {
      const marked = await evaluate(() => {
        const alerts = [...document.getElementById('mount').querySelectorAll('we-alert')];
        const alert = alerts.find((a) => /public address is saved|is not verified yet/.test(a.textContent));
        alert?.setAttribute('data-shot', 'warning');
        alert?.scrollIntoView({ block: 'center' });
        return !!alert;
      });
      if (!marked) problems.push(`${page}: the warning is missing`);
      else await screenshot(`host-mode-${page}-warning`, '[data-shot="warning"]');
    }
  }
  // On a phone the rail is a bar; opened, it lists the host pages and nothing personal.
  if (width < 640) {
    await call('mount', 'host-mode-app:dashboard', width, width);
    await frame(evaluate);
    const opened = await evaluate(() => {
      const menu = [...document.querySelectorAll('we-button')].find((b) => b.label === 'Menu');
      menu?.click();
      return !!menu;
    });
    if (!opened) problems.push('phone menu button missing');
    // The rail opens over the window with a transition; read it once it has.
    await evaluate(() => new Promise((resolve) => setTimeout(resolve, 450)));
    const open = await evaluate(() => document.getElementById('mount').textContent);
    for (const entry of RAIL) if (!open.includes(entry)) problems.push(`phone menu: "${entry}" missing`);
    for (const not of PERSONAL) if (open.includes(not)) problems.push(`phone menu: "${not}" shown`);
    await screenshot('host-mode-phone-menu');
  }
  // WE's own sidebar holds the same host pages.
  await call('mount', 'host-mode-app:we-dashboard', width, width);
  await frame(evaluate);
  const we = await evaluate(() => document.getElementById('mount').textContent);
  for (const not of PERSONAL) if (we.includes(not)) problems.push(`WE sidebar: "${not}" shown in host mode`);
  if (width >= 640) {
    const labels = await railLabels(evaluate);
    for (const entry of RAIL) if (!labels.includes(entry)) problems.push(`WE sidebar: rail entry "${entry}" missing`);
  }
  await screenshot('host-mode-we-sidebar');
  return problems;
}
