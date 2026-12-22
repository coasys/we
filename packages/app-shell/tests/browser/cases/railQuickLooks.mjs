/**
 * Messages and Activity in the shut rail: the pointer resting on either button opens a quick look
 * beside it, and a press goes to the page and closes the look. Looking does not mark Activity seen;
 * opening the page does. The pointer crossing from the button to the look keeps it open, and a
 * pointer only passing over the button opens nothing.
 *
 * `WE_BROWSER_SHOTS` photographs each look.
 */
export const name = 'the rail’s Messages and Activity open a quick look on hover and go to the page on a press';
export const scenario = 'rail:quick-looks';
export const widths = [1280];

const BUTTONS = [
  { label: 'Messages', view: 'messages', heading: 'Messages', row: 'Ade Bello' },
  { label: 'Activity', view: 'activity', heading: 'Activity', row: 'Larch House' },
];

export async function check({ evaluate, moveTo, pointTo, clickAt, count, screenshot, key }) {
  const problems = [];
  const reset = () =>
    evaluate(() => {
      for (const a of ['data-view', 'data-seen', 'data-conversation']) document.body.removeAttribute(a);
    });
  /** The open look, by its heading: a popover panel that is showing. */
  const lookOpen = (heading) =>
    evaluate(
      (h) =>
        [...document.querySelectorAll('we-popover[data-quick-look]')].some(
          (p) => p.open && p.getAttribute('data-quick-look') === h.toLowerCase(),
        ),
      heading,
    );
  const tile = (label) => `we-popover[data-quick-look="${label.toLowerCase()}"] [slot="trigger"] we-button:visible`;
  const wait = (ms) => evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);

  for (const b of BUTTONS) {
    await reset();
    if (!(await count(tile(b.label)))) {
      problems.push(`no ${b.label} tile in a hover popover`);
      continue;
    }
    // Passing over: in and out before the intent delay, and nothing opens.
    await moveTo(tile(b.label));
    await pointTo(400, 600);
    await wait(400);
    if (await lookOpen(b.heading)) problems.push(`${b.label}: the look opened for a pointer only passing over`);

    // Resting: the look opens, without marking anything seen.
    await moveTo(tile(b.label));
    await wait(400);
    if (!(await lookOpen(b.heading))) problems.push(`${b.label}: resting on the button opened no look`);
    else {
      await screenshot(`quick-look-${b.view}`);
      if (!(await count(`text=${b.row}`))) problems.push(`${b.label}: the look does not show its rows`);
      if (await evaluate(() => document.body.getAttribute('data-seen')))
        problems.push(`${b.label}: looking marked Activity seen`);
      // Crossing to the look keeps it open.
      await moveTo(`we-popover[open][data-quick-look="${b.view}"] [slot="content"] we-text:has-text("${b.heading}")`);
      await wait(400);
      if (!(await lookOpen(b.heading))) problems.push(`${b.label}: the look closed as the pointer crossed to it`);
      // Leaving both closes it.
      await pointTo(900, 700);
      await wait(500);
      if (await lookOpen(b.heading)) problems.push(`${b.label}: the look stayed open after the pointer left it`);
    }

    // A press goes to the page, and closes the look.
    await clickAt(tile(b.label));
    const view = await evaluate(() => document.body.getAttribute('data-view'));
    if (view !== JSON.stringify([b.view])) problems.push(`${b.label}: a press opened ${view}, not the ${b.view} page`);
    if (await lookOpen(b.heading)) problems.push(`${b.label}: the look stayed open after a press`);
    if (b.view === 'activity' && !(await evaluate(() => document.body.getAttribute('data-seen'))))
      problems.push('Activity: opening the page did not mark it seen');
    await pointTo(900, 700);
    await wait(400);
  }

  // Keyboard focus opens the look at once, with no pointer to rest.
  await evaluate(() => document.activeElement?.blur());
  await pointTo(900, 700);
  await wait(400);
  for (let i = 0; i < 12 && !(await lookOpen('Messages')); i++) await key('Tab');
  if (!(await lookOpen('Messages'))) problems.push('tabbing to Messages opened no look');
  return problems;
}
