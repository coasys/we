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
      // The marker row holds the face and, once the rail is open, one line of label and one of
      // detail. Read that row closed, then again after the reveal has finished. The reveal is
      // 250ms (RAIL_REVEAL in packages/schema-system/kit/src/layout/rail.ts); a height taken
      // during it disagrees with the settled one on a slow frame. The face is a fixed 2rem, so
      // its height cannot show the row grow. The two line boxes are 19px and 14px, one pixel over
      // that face, so an open row may be 1px taller. A wrapped line is another line past that.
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
      // The row is the second box above the icon. Wrappers whose computed display is contents are
      // skipped: the first box is the face, the second is the row that holds the face and the
      // caption. The icon is there closed and open. It does not say the rail opened: that is the
      // caption check below.
      const markerHeight = () =>
        evaluate(() => {
          const icons = [...document.querySelectorAll('we-icon')];
          const mark = icons.find((i) => ['coins', 'hand-heart'].includes(i.getAttribute('name') ?? i.name));
          let node = mark?.parentElement ?? null;
          let boxes = 0;
          while (node) {
            if (getComputedStyle(node).display !== 'contents') {
              boxes += 1;
              if (boxes === 2) return node.getBoundingClientRect().height;
            }
            node = node.parentElement;
          }
          return -1;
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
      // "Paid hosting · HoloFuel" is the face's aria-label while the rail is closed, so the
      // combined string cannot show that the hover opened it. The detail is a leaf only once the
      // caption is mounted (hostRail modeMark, on local.expanded). It is not a we-text under
      // icon.parentElement.parentElement: that node is the face. Each schema node sits in a
      // display:contents wrapper, and the caption is on the row two wrappers further up.
      const detail = want.has[0].split(' · ')[1] ?? '';
      const openLabels = await labels(evaluate);
      if (!detail || !openLabels.includes(detail))
        problems.push(`${scenario}: mode marker caption not mounted after the rail opened`);
      heights.push(await markerHeight());
      await screenshot(`${want.shot}-open`);
      offsets.push(await faceOffset());
      if (offsets.some((o) => o === null || Math.abs(o) > 1))
        problems.push(`${scenario}: mode marker face off the icon column (closed, opening, open: ${offsets})`);
      if (heights.some((h) => h <= 0)) problems.push(`${scenario}: mode marker not found (${heights})`);
      // 1px of slack: the label and caption line boxes are 19px and 14px, one pixel over the face.
      else if (Math.abs(heights[0] - heights[1]) > 1)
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
