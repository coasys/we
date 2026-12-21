/**
 * Free and paid hosting look different. The Coasys rail (at the app tier) marks the mode at its
 * top, under the logo, and drops Prices and Wallet while hosting is free. The dashboard opens on a
 * mode card that names the mode and leads to Change mode.
 */
export const name = 'host mode: free and paid hosting are marked in the rail and on the dashboard';
export const scenario = 'host-mode-app:coasys-rail';
export const widths = [390, 1280];

const RAILS = {
  'host-mode-app:coasys-rail': {
    shot: 'host-mode-rail-paid',
    has: ['Paid hosting · HoloFuel', 'Dashboard', 'Users', 'Prices', 'Wallet', 'Node', 'Settings', 'Stop hosting'],
    not: ['Free hosting · Free for everyone'],
  },
  'host-mode-app:coasys-rail-free': {
    shot: 'host-mode-rail-free',
    has: ['Free hosting · Free for everyone', 'Dashboard', 'Users', 'Node', 'Settings', 'Stop hosting'],
    not: ['Paid hosting · HoloFuel', 'Prices', 'Wallet'],
  },
};

const DASHBOARDS = {
  'host-mode-app:dashboard': {
    shot: 'host-mode-dashboard-paid',
    has: ['Paid hosting with HoloFuel', 'Balance: 12.50 HF', 'Change mode', 'operations priced in'],
    not: ['Everyone hosted here uses it for free.'],
  },
  'host-mode-app:dashboard-free': {
    shot: 'host-mode-dashboard-free',
    has: ['Free hosting', 'Everyone hosted here uses it for free.', 'Change mode'],
    not: ['Paid hosting with HoloFuel', 'Balance: ', 'Earned'],
  },
};

const labels = (evaluate) =>
  evaluate(() => {
    const found = new Set();
    for (const el of document.getElementById('mount').querySelectorAll('*')) {
      for (const v of [
        el.label,
        el.content,
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
        el.getAttribute('content'),
      ])
        if (typeof v === 'string' && v) found.add(v.trim());
      if (el.childElementCount === 0 && el.textContent) found.add(el.textContent.trim());
    }
    return [...found];
  });

async function mount({ call, evaluate }, scenario, width, openMenu) {
  await call('mount', scenario, width, width);
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 80)));
  if (openMenu && width < 640) {
    await evaluate(() => [...document.querySelectorAll('we-button')].find((b) => b.label === 'Menu')?.click());
    await evaluate(() => new Promise((resolve) => setTimeout(resolve, 450)));
  }
}

export async function check(ctx, width) {
  const { evaluate, screenshot } = ctx;
  const problems = [];
  for (const [scenario, want] of Object.entries(RAILS)) {
    await mount(ctx, scenario, width, true);
    const found = await labels(evaluate);
    const text = await evaluate(() => document.getElementById('mount').textContent);
    for (const entry of want.has)
      if (!found.includes(entry) && !text.includes(entry)) problems.push(`${scenario}: "${entry}" missing`);
    for (const entry of want.not)
      if (found.includes(entry) || text.includes(entry)) problems.push(`${scenario}: "${entry}" shown`);
    await screenshot(want.shot);
  }
  for (const [scenario, want] of Object.entries(DASHBOARDS)) {
    await mount(ctx, scenario, width, false);
    const text = await evaluate(() => document.getElementById('host-frame').textContent);
    for (const entry of want.has) if (!text.includes(entry)) problems.push(`${scenario}: "${entry}" missing`);
    for (const entry of want.not) if (text.includes(entry)) problems.push(`${scenario}: "${entry}" shown`);
    await screenshot(want.shot);
  }
  return problems;
}
