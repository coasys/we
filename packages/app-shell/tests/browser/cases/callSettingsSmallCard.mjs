/**
 * Call settings, opened from a call shown in a small card, is all on screen.
 *
 * The panel was positioned absolutely inside the stage, and the card the stage sits in clips what
 * overflows it — so in a card shorter than the panel its header and its Topology section were cut
 * off at the card's top edge, leaving "Quality preference" and "Connection" showing. The More menu
 * opens from the same bar and is checked the same way.
 *
 * Seen rather than measured: a clipped element still has its full box, so each section's label is
 * hit-tested at its centre — what the pointer would land on there is the label, or it is not visible.
 *
 * Two widths: 900 has room for the gear in the row; 360 is below `base`, where the gear folds into
 * the More menu's "Call settings…" line, so the panel opens from the second of its two openers.
 */
export const name = 'call settings and the More menu are all on screen from a small call card';
export const scenario = 'call:stage-small-card';
export const widths = [360, 900];

/** The labels that have to be visible, in the order the panel draws them. */
const SETTINGS = ['Call settings', 'Topology', 'Quality preference', 'Connection'];

/** Whether each text is drawn where it is, and on top: what is under its centre is it. */
const visible = (texts) => {
  const out = {};
  for (const text of texts) {
    const el = [...document.querySelectorAll('we-text, we-menu-item')].find(
      (node) => (node.textContent ?? '').trim() === text,
    );
    if (!el) {
      out[text] = 'missing';
      continue;
    }
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const inWindow = x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight;
    const hit = inWindow ? document.elementFromPoint(x, y) : null;
    out[text] = !inWindow
      ? 'outside the window'
      : hit && (hit === el || el.contains(hit))
        ? 'ok'
        : 'covered or clipped';
  }
  return out;
};

/** The icons of the call bar's buttons that the open panel overlaps — the panel found by a label in it. */
const coveredButtons = (label) => {
  const text = [...document.querySelectorAll('we-text')].find((node) => (node.textContent ?? '').trim() === label);
  // The slotted node is the renderer's boxless wrapper, which measures as nothing: measure what it holds.
  let panel = text?.closest('[slot="content"]');
  while (panel && getComputedStyle(panel).display === 'contents') panel = panel.firstElementChild;
  if (!panel) return ['(no panel found to measure)'];
  const p = panel.getBoundingClientRect();
  // The bar is the first box around the More button; the stage behind it is the panel's to cover.
  let bar = document.querySelector('we-icon[name="dots-three"]')?.closest('we-button')?.parentElement;
  while (bar && getComputedStyle(bar).display === 'contents') bar = bar.parentElement;
  if (!bar) return ['(no call bar found)'];
  return [...bar.querySelectorAll('we-button')]
    .filter((button) => !panel.contains(button)) // the panel is in the bar's markup, drawn in the top layer
    .filter((button) => {
      const b = button.getBoundingClientRect();
      return b.width > 0 && b.left < p.right && b.right > p.left && b.top < p.bottom && b.bottom > p.top;
    })
    .map((button) => button.querySelector('we-icon')?.getAttribute('name') ?? 'a button');
};

/** The bar's square with this icon — not a menu line that happens to wear the same one. */
const pressButton = (icon) =>
  [...document.querySelectorAll(`we-icon[name="${icon}"]`)]
    .map((el) => el.closest('we-button'))
    .find(Boolean)
    ?.shadowRoot?.querySelector('button')
    ?.click();

/** The check, for a card named in its screenshots — `callSettingsTallCard` runs it too. */
export const checkCallSettings =
  (card) =>
  async ({ evaluate, pressAt, screenshot }) => {
    const problems = [];
    const settle = () => evaluate(() => new Promise((r) => setTimeout(r, 200)));

    // The More menu first: open it, see its lines, put it away.
    await evaluate(pressButton, 'dots-three');
    await settle();
    await screenshot(`call-more-menu-${card}-card`);
    const menu = await evaluate(visible, ['Camera and microphone…', 'Leave and start a new call']);
    for (const [text, state] of Object.entries(menu)) {
      if (state !== 'ok') problems.push(`the More menu's "${text}" is ${state}`);
    }

    // Then Call settings, from whichever opener this width has.
    const hasGear = await evaluate(() =>
      [...document.querySelectorAll('we-icon[name="gear"]')].some((el) => el.closest('we-button')),
    );
    if (hasGear) {
      await pressAt(1, 1); // put the menu away the way a person would
      await settle();
      await evaluate(pressButton, 'gear');
    } else {
      // A real press, as a person makes it: the line answers the pointer, not a scripted `click()`.
      const line = await evaluate(() => {
        const item = [...document.querySelectorAll('we-menu-item')].find(
          (node) => (node.textContent ?? '').trim() === 'Call settings…',
        );
        const r = item?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      });
      if (!line) return [...problems, 'no "Call settings…" line in the More menu'];
      await pressAt(line.x, line.y);
    }
    await settle();
    await screenshot(`call-settings-${card}-card-${hasGear ? 'gear' : 'menu'}`);

    const settings = await evaluate(visible, SETTINGS);
    for (const [text, state] of Object.entries(settings)) {
      if (state !== 'ok') problems.push(`Call settings' "${text}" is ${state}`);
    }
    // Opened above the bar, from either opener, not over it: no button the bar draws is under the panel.
    const covered = await evaluate(coveredButtons, 'Quality preference');
    if (covered.length) problems.push(`Call settings covers the bar's ${covered.join(', ')}`);

    // Closed again from outside, so the store's flag follows and the next case starts closed.
    await pressAt(1, 1);
    await settle();
    const after = await evaluate(visible, ['Quality preference']);
    if (after['Quality preference'] === 'ok') problems.push('Call settings stayed open after a click outside it');

    return problems;
  };

export const check = checkCallSettings('small');
