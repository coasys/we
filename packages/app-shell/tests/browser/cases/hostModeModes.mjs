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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
    if (width >= 640) {
      // The marker keeps one line per text, as the other rows do, so its height does not change
      // when the rail opens. Read it closed, then again after the reveal has finished. The reveal
      // is 250ms (RAIL_REVEAL in packages/schema-system/kit/src/layout/rail.ts); a height taken
      // during it disagrees with the settled one on a slow frame.
      const faceOffset = () =>
        evaluate(() => {
          const icons = [...document.querySelectorAll('we-icon')];
          const mark = icons.find((i) => ['coins', 'hand-heart'].includes(i.getAttribute('name') ?? i.name));
          const dash = icons.find((i) => (i.getAttribute('name') ?? i.name) === 'gauge');
          if (!mark || !dash) return null;
          const m = mark.getBoundingClientRect();
          const d = dash.getBoundingClientRect();
          return Math.round(m.left + m.width / 2 - (d.left + d.width / 2));
        });
      // The row is found from its icon, which is there closed and open. The label's box is that
      // same row. The icon does not say the rail opened: that is the caption check below.
      const markerHeight = () =>
        evaluate(() => {
          const icons = [...document.querySelectorAll('we-icon')];
          const mark = icons.find((i) => ['coins', 'hand-heart'].includes(i.getAttribute('name') ?? i.name));
          const row = mark?.parentElement?.parentElement;
          return row ? row.getBoundingClientRect().height : -1;
        });
      const heights = [await markerHeight()];
      // The marker's face sits at the same x as the rows' icons, closed, opening and open.
      const offsets = [await faceOffset()];
      await evaluate(() => {
        // The rail is the outermost box at its closed width; a pointer arriving on it opens it.
        const rail = [...document.querySelectorAll('#mount *')].find(
          (el) => Math.round(el.getBoundingClientRect().width) === 72,
        );
        rail?.dispatchEvent(new MouseEvent('mouseenter'));
        rail?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      });
      await sleep(60);
      offsets.push(await faceOffset());
      await screenshot(`${want.shot}-opening`);
      // The same wait the other rail cases use, past the 250ms reveal.
      await sleep(450);
      // The face's aria-label is present while the rail is closed. The caption is the detail
      // we-text, mounted only once the rail is open (hostRail modeMark, on local.expanded).
      const caption = await evaluate((name) => {
        const detail = String(name).split(' · ')[1] ?? '';
        const icons = [...document.querySelectorAll('we-icon')];
        const mark = icons.find((i) => ['coins', 'hand-heart'].includes(i.getAttribute('name') ?? i.name));
        const row = mark?.parentElement?.parentElement;
        const text = [...(row?.querySelectorAll('we-text') ?? [])].find((t) => (t.textContent ?? '').trim() === detail);
        return text ? text.textContent.trim() : '';
      }, want.has[0]);
      if (!caption) problems.push(`${scenario}: mode marker caption not mounted after the rail opened`);
      heights.push(await markerHeight());
      await screenshot(`${want.shot}-open`);
      offsets.push(await faceOffset());
      if (offsets.some((o) => o === null || Math.abs(o) > 1))
        problems.push(`${scenario}: mode marker face off the icon column (closed, opening, open: ${offsets})`);
      if (heights.some((h) => h <= 0)) problems.push(`${scenario}: mode marker not found (${heights})`);
      else if (heights[0] !== heights[1])
        problems.push(`${scenario}: mode marker grew while the rail opened (${heights})`);
    }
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
