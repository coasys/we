/**
 * The interpretation panel's "Things to interpret" chips, over the transcribe module's real store.
 *
 * They were reported slow, shifting, and pressing the wrong one. Pressing a chip drew every chip
 * again (its rows had no identity, so `$each` kept them by reference and the host handed back new
 * objects), and the tick that came and went widened the chip, so a wrapped row reflowed on each press.
 *
 * Two presses made before either write lands must both show, nothing may move, and no chip may be
 * drawn again. Chips sit under the bundle that brought them, in install order, with the space's own
 * last; each heading's switch turns its whole group on or off.
 *
 * `WE_BROWSER_SHOTS=<dir>` photographs the panel at rest, just after two quick presses, and after a
 * group switch.
 */
export const name = 'Interpretation chips: grouped by bundle, steady under quick presses, one switch per group';
export const scenario = 'interpret:targets';
export const widths = [390];

const wait = (evaluate, ms) => evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);

/** Each chip's label, whether it is on, and where it is; with a mark that survives only if it was not redrawn. */
const read = (evaluate, mark = false) =>
  evaluate((stamp) => {
    const chips = [...document.querySelectorAll('we-button')].filter((b) => b.textContent.trim());
    return chips.map((b) => {
      if (stamp) b.__kept = true;
      const r = b.getBoundingClientRect();
      return {
        label: b.textContent.trim(),
        // The tick's slot is always there and is only shown when the chip is on.
        on: [...b.querySelectorAll('we-icon')].some((i) => {
          // As seen: every ancestor's opacity up to the chip, across shadow roots.
          let shown = 1;
          for (let e = i; e && e !== b; e = e.parentElement ?? e.getRootNode().host)
            shown *= Number(getComputedStyle(e).opacity);
          return i.getAttribute('name') === 'check' && shown === 1;
        }),
        kept: Boolean(b.__kept),
        box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(','),
      };
    });
  }, mark);

/** Press chips by label, all in one turn of the page: faster than any write can land. */
const pressChips = (evaluate, labels) =>
  evaluate((wanted) => {
    const chips = [...document.querySelectorAll('we-button')];
    for (const label of wanted) chips.find((b) => b.textContent.trim() === label)?.click();
  }, labels);

const headings = (evaluate) =>
  evaluate(() =>
    [...document.querySelectorAll('we-switch')].map((s) => ({
      label: s.getAttribute('label') ?? s.label,
      checked: Boolean(s.checked),
      name: s.parentElement?.parentElement?.innerText?.split('\n')[0]?.trim() ?? '',
    })),
  );

const flipSwitch = (evaluate, index) =>
  evaluate((i) => {
    const sw = document.querySelectorAll('we-switch')[i];
    if (!sw) return;
    sw.checked = !sw.checked;
    sw.dispatchEvent(new CustomEvent('change', { detail: sw.checked, bubbles: true }));
  }, index);

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await wait(evaluate, 300);
  await screenshot('interpret-targets-rest');

  const before = await read(evaluate, true);
  const order = before.map((c) => c.label).join(',');
  // Install order: Field Guide's two, Events, then the space's own. Never by what is on.
  if (order !== 'Sighting,Species,Event,Task,Note') problems.push(`the chips read in the order ${order}`);
  const switches = await headings(evaluate);
  if (switches.length !== 3) problems.push(`${switches.length} group switches, expected 3`);
  if (!/Field Guide/.test(switches[0]?.name ?? '')) problems.push(`the first group is "${switches[0]?.name}"`);
  if (!/This space/.test(switches[2]?.name ?? '')) problems.push(`the last group is "${switches[2]?.name}"`);

  // ── Two quick presses ──
  await pressChips(evaluate, ['Event', 'Note']);
  await wait(evaluate, 60);
  await screenshot('interpret-targets-after-two-presses');
  const quick = await read(evaluate);
  const onNow = quick
    .filter((c) => c.on)
    .map((c) => c.label)
    .join(',');
  if (onNow !== 'Sighting,Event,Task,Note') problems.push(`after two quick presses these are on: ${onNow}`);
  quick.forEach((c, i) => {
    if (c.box.split(',').slice(0, 2).join() !== before[i].box.split(',').slice(0, 2).join())
      problems.push(`${c.label} moved from ${before[i].box} to ${c.box}`);
    if (c.box.split(',')[2] !== before[i].box.split(',')[2])
      problems.push(`${c.label} changed width from ${before[i].box} to ${c.box}`);
    if (!c.kept) problems.push(`${c.label} was drawn again by a press`);
  });

  // ── The writes land: the same ──
  await wait(evaluate, 500);
  const landed = await read(evaluate);
  const onLater = landed
    .filter((c) => c.on)
    .map((c) => c.label)
    .join(',');
  if (onLater !== onNow) problems.push(`once the writes landed these are on: ${onLater}`);
  if (landed.map((c) => c.box).join('|') !== before.map((c) => c.box).join('|'))
    problems.push('the chips are not where they began once the writes landed');

  // ── A group switch: Field Guide began with one of its two on, so the switch was off ──
  await flipSwitch(evaluate, 0);
  await wait(evaluate, 60);
  const ofGuide = (chips) => chips.filter((c) => c.label === 'Sighting' || c.label === 'Species').map((c) => c.on);
  const allOn = ofGuide(await read(evaluate));
  if (allOn.join() !== 'true,true') problems.push(`the Field Guide switch left them ${allOn.join()}`);
  await wait(evaluate, 400);
  await screenshot('interpret-targets-group-on');
  await flipSwitch(evaluate, 0);
  await wait(evaluate, 60);
  const allOff = ofGuide(await read(evaluate));
  if (allOff.join() !== 'false,false') problems.push(`turning the Field Guide switch off left them ${allOff.join()}`);
  await wait(evaluate, 400);
  if (ofGuide(await read(evaluate)).join() !== 'false,false')
    problems.push('the group came back on once the write landed');
  await screenshot('interpret-targets-group-off');
  return problems;
}
