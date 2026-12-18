/**
 * Activity: the filters narrow the list by kind, what happened today sits under Today and the rest
 * under Earlier, and a reaction row names the latest reactor and counts the rest. Wide, pressing a row opens
 * it beside the list with the way into its space; narrow, pressing a row goes straight there.
 *
 * `WE_BROWSER_SHOTS` photographs each width.
 */
export const name = 'Activity filters its rows, groups today’s, and opens a row beside the list where it fits';
export const scenario = 'activity:rows';
export const widths = [1280, 560];

export async function check({ click, count, evaluate, screenshot }, width) {
  const problems = [];
  const wide = width >= 900;
  for (const heading of ['Today', 'Earlier'])
    if (!(await count(`text="${heading}"`))) problems.push(`no “${heading}” group`);
  if (!(await count('text=and 2 others'))) problems.push('the reaction row does not count the others');
  await screenshot?.('activity');

  await click('we-button:has-text("Mentions")');
  const shown = await count('text=mentioned you');
  const others = await count('text=reacted to');
  if (!shown || others) problems.push(`the Mentions filter shows ${shown} mentions and ${others} reactions`);
  await click('we-button:has-text("All")');

  await click('text=mentioned you');
  const opened = await evaluate(() => document.body.getAttribute('data-opened'));
  if (wide) {
    if (opened) problems.push(`wide, pressing a row went to it (${opened}) rather than opening it beside the list`);
    if (!(await count('we-button:has-text("Open in space")'))) problems.push('wide, no pane with “Open in space”');
    if (!(await count('text=Larch House >> nth=1'))) problems.push('the pane does not say which space');
    await screenshot?.('activity-opened');
    await click('we-button:has-text("Open in space")');
    if ((await evaluate(() => document.body.getAttribute('data-opened'))) !== 'm1')
      problems.push('“Open in space” did not open the row');
  } else if (opened !== 'm1') problems.push(`narrow, pressing a row opened ${opened}, not m1`);
  return problems;
}
