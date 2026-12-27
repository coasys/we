/**
 * A space's tile in WE's rail has a context menu: a right-click, or Shift+F10 from the keyboard,
 * opens a menu named by the space, with what can be done with it without going there. Entries the
 * person cannot use are not there: a personal space has no one to invite and no link, a space with
 * nothing unread has nothing to mark. Leave asks first. A plain press still goes to the space.
 *
 * `scale` picks the theme (see `rail:spaces`); `WE_BROWSER_SHOTS` photographs the open menu.
 */
export const name = 'a space tile’s context menu offers what can be done with that space';
export const scenario = 'rail:spaces';
export const widths = [1280];
export const scales = [0, 1, 2];

const THEMES = ['slate-dark', 'slate-light', 'garden'];

export async function check({ evaluate, pressAt, rightClickAt, pointTo, screenshot, key }, _width, scale = 0) {
  const problems = [];
  const wait = (ms) => evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  /** A visible tile's centre, by the space's name. */
  const tileAt = (name) =>
    evaluate((n) => {
      const deep = (root, out = []) => {
        for (const el of root.querySelectorAll('*')) {
          if (el.tagName === 'WE-BUTTON' && el.label === n && el.getBoundingClientRect().width > 0) out.push(el);
          if (el.shadowRoot) deep(el.shadowRoot, out);
        }
        return out;
      };
      const r = deep(document)[0]?.getBoundingClientRect();
      return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, name);
  /** The open menu: its heading and its entries' words, or null. */
  const openMenu = () =>
    evaluate(() => {
      const menu = [...document.querySelectorAll('we-popover[data-we-menu]')].find((p) => p.open);
      if (!menu) return null;
      return {
        heading: menu.querySelector('[data-menu-heading]')?.textContent?.trim() ?? null,
        entries: [...menu.querySelectorAll('we-menu-item')]
          .filter((i) => i.getBoundingClientRect().height > 0)
          .map((i) => i.textContent.trim()),
      };
    });
  /** A real press on an entry of the open menu, by its words. */
  const pressEntry = async (words) => {
    const at = await evaluate((w) => {
      const menu = [...document.querySelectorAll('we-popover[data-we-menu]')].find((p) => p.open);
      const item = [...(menu?.querySelectorAll('we-menu-item') ?? [])].find((i) => i.textContent.trim() === w);
      const r = item?.getBoundingClientRect();
      return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, words);
    if (at) await pressAt(at.x, at.y);
    else problems.push(`no ${words} entry to press`);
  };
  const closeMenus = async () => {
    await key('Escape');
    await wait(150);
  };

  const cases = [
    {
      space: 'Larch House',
      entries: [
        'Space settings',
        'Invite people',
        'Copy link',
        'Mark all as read',
        'Mute until tomorrow',
        'Leave space',
      ],
    },
    { space: 'Harlow Street', entries: ['Space settings', 'Invite people', 'Copy link', 'Unmute', 'Leave space'] },
    { space: 'Book Swap', entries: ['Space settings', 'Mute until tomorrow', 'Delete space'] },
  ];
  for (const c of cases) {
    const at = await tileAt(c.space);
    if (!at) {
      problems.push(`no tile for ${c.space}`);
      continue;
    }
    await rightClickAt(at.x, at.y);
    await wait(250);
    const menu = await openMenu();
    if (!menu) {
      problems.push(`${c.space}: a right-click opened no menu`);
      continue;
    }
    if (menu.heading !== c.space) problems.push(`${c.space}: the menu is headed ${JSON.stringify(menu.heading)}`);
    if (JSON.stringify(menu.entries) !== JSON.stringify(c.entries))
      problems.push(`${c.space}: entries ${JSON.stringify(menu.entries)}, not ${JSON.stringify(c.entries)}`);
    if (c.space === 'Larch House') await screenshot(`space-menu-${THEMES[scale]}`);
    await closeMenus();
  }

  // An entry does what it says: Copy link copies that space's.
  const larch = await tileAt('Larch House');
  await rightClickAt(larch.x, larch.y);
  await wait(250);
  await pressEntry('Copy link');
  await wait(150);
  const copied = await evaluate(() => document.body.getAttribute('data-copied'));
  if (copied !== JSON.stringify(['s1'])) problems.push(`Copy link copied ${copied}, not Larch House's`);

  // Leave asks first, and says which space.
  await rightClickAt(larch.x, larch.y);
  await wait(250);
  await pressEntry('Leave space');
  await wait(300);
  const asked = await evaluate(() => document.body.innerText.includes('Leave “Larch House”?'));
  if (!asked) problems.push('Leave did not ask first');
  if (await evaluate(() => document.body.getAttribute('data-removed'))) problems.push('Leave left without asking');
  if (asked && scale === 0) await screenshot('space-leave-question');
  await closeMenus();

  // Shift+F10 opens it from the keyboard, with focus in it.
  await pointTo(900, 700);
  await evaluate(() => document.activeElement?.blur());
  let focused = null;
  for (let i = 0; i < 30 && focused !== 'Harlow Street'; i++) {
    await key('Tab');
    focused = await evaluate(() => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      const host = el?.closest?.('we-button') ?? el?.getRootNode?.()?.host;
      return host?.label ?? null;
    });
  }
  if (focused !== 'Harlow Street') problems.push('could not tab to a space tile');
  else {
    await key('Shift+F10');
    await wait(250);
    const menu = await openMenu();
    if (menu?.heading !== 'Harlow Street') problems.push(`Shift+F10 opened ${JSON.stringify(menu?.heading)}`);
    const inMenu = await evaluate(() => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return Boolean(el?.closest?.('we-menu-item') ?? el?.getRootNode?.()?.host?.closest?.('we-menu-item'));
    });
    if (!inMenu) problems.push('Shift+F10 left focus outside the menu');
    await closeMenus();
  }

  // A plain press still goes to the space, with no menu.
  await pressAt(larch.x, larch.y);
  await wait(200);
  if (await openMenu()) problems.push('a plain press opened the menu');
  return problems;
}
