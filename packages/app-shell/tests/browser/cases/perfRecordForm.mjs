/**
 * The record forms held in the template, against what the record store's form did before them.
 *
 * Two ways of drawing a form that makes a record, each over the same kind and the same real
 * composition (see `recordFormProbe.ts`): the kit's template-held form, and a `RecordForm` node,
 * which the host draws as the held form in a pass of its own. Each is measured over the field guide's
 * Sighting and over two made-up kinds of 20 and 60 fields, with the CPU slowed four times, as a slow
 * machine would be.
 *
 * The record store's form these replaced was measured by this case, on the same machine and the same
 * kinds, before it was removed; `BASELINE` holds what it gave, and the bars are set against it.
 * Because that machine is not the one the case runs on, every bar is scaled by how much slower this
 * machine is: a fixed piece of work is timed here under the same throttle and set against what it
 * took where `BASELINE` was measured (`CALIBRATION`). A faster machine is never given a lower bar.
 *
 * ## What is measured, and what fails
 *
 * - **Focus and text.** Real key presses: 120 characters into the name, 400 into the notes, then the
 *   caret moved back ten and five more typed, four times over, then a composition as an input method
 *   makes one. A place is pinned part-way through where the kind has one. After every step the
 *   focused node (followed through shadow roots) must be the one typed into, with the caret where it
 *   was put; at the end each control, and the record the save stored, must hold exactly what was
 *   typed. Any slip fails.
 * - **Row mounts.** Every `we-form-field` arriving or leaving while keys are pressed, put down to the
 *   press it happened in (a mutation observer, not a renderer counter). Any row other than the edited
 *   one fails.
 * - **Keystroke cost.** 400 characters put into the name's control one at a time, each timed from its
 *   `input` being dispatched to the end of the work it set off. p95 fails above the larger of 4 ms and
 *   1.25 times the store form's p95 for kinds of up to 20 fields, and of 8 ms for 60, scaled by the
 *   machine. Long animation frames seen meanwhile are printed beside it as a cross-check.
 * - **Save to drawn.** Create pressed, timed to the record appearing in a live list of the kind on the
 *   same page. Fails beyond the store form's time, scaled by the machine, plus 150 ms. None of these
 *   kinds has a picture of its own, so this is a save with no file in it.
 */
export const name = 'record forms against the store form they replaced';
export const scenario = 'perf:recordForm';
export const widths = [640];
/** The kinds, as the probe names them. */
export const scales = ['sighting', 'twenty', 'sixty'];

const WAYS = ['held', 'component'];
/**
 * What the record store's form gave on this case, per kind: keystroke p95 and save to drawn, in ms,
 * at four times CPU throttle (measured 2026-12-01, before it was removed).
 */
const BASELINE = {
  sighting: { p95: 1.2, save: 16.5 },
  twenty: { p95: 1.1, save: 4.9 },
  sixty: { p95: 1.2, save: 4.4 },
};
const THROTTLE = 4;
const KEYSTROKES = 400;
/**
 * What `calibrate` took, in ms, on the machine `BASELINE` was measured on, at the same throttle: 11
 * to 17 over nine runs (2026-12-03), so the low middle of that, which leans the bars loose rather
 * than tight.
 */
const CALIBRATION = 14;

/**
 * Time a fixed piece of work in the page: objects made, strings built and a sort, the kind of work a
 * keystroke sets off. The median of seven runs, after one to warm up.
 */
async function calibrate(api) {
  const runs = await api.evaluate(() => {
    const once = () => {
      const t0 = performance.now();
      const rows = [];
      for (let i = 0; i < 20000; i += 1) rows.push({ id: `r${i}`, label: String(i * 7919), n: i % 97 });
      rows.sort((a, b) => a.n - b.n || a.label.localeCompare(b.label));
      let size = 0;
      for (const row of rows) size += JSON.stringify(row).length;
      return size > 0 ? performance.now() - t0 : -1;
    };
    once();
    return Array.from({ length: 7 }, once);
  });
  return pct(runs, 50);
}

const PROSE =
  'Seen low over the reed bed at first light, then again by the sluice, calling twice and gone upstream. ' +
  'Wind light from the west, water high after rain, two walkers on the far bank and a heron fishing the margin. ';
const text = (n, offset = 0) => {
  let out = '';
  while (out.length < n + offset) out += PROSE;
  return out.slice(offset, offset + n);
};

/** p-th percentile of a list of numbers, nearest rank. */
const pct = (xs, p) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
};
const r1 = (n) => (n === null || n === undefined ? 'n/a' : (Math.round(n * 10) / 10).toString());

const settle = (api, ms = 300) => api.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);

/**
 * Type into the focused control and check after each run that nothing moved: the same node focused,
 * the caret where the typing left it, the text what was typed.
 */
function tracker(api, slips, label) {
  let value = '';
  let caret = 0;
  const check = async (step) => {
    const now = await api.evaluate(() => window.__harness.recordFormCaret());
    if (!now.same) slips.push(`${label}: focus left the control after ${step}`);
    else if (now.at !== caret || now.end !== caret)
      slips.push(`${label}: caret at ${now.at}-${now.end}, expected ${caret}, after ${step}`);
    if (now.value !== value) slips.push(`${label}: holds ${JSON.stringify(now.value)} after ${step}`);
  };
  return {
    get value() {
      return value;
    },
    async type(s, step) {
      await api.keyboard.type(s);
      value = value.slice(0, caret) + s + value.slice(caret);
      caret += s.length;
      await check(step);
    },
    async left(n, step) {
      for (let i = 0; i < n; i += 1) await api.keyboard.press('ArrowLeft');
      caret = Math.max(0, caret - n);
      await check(step);
    },
    async compose(cdp, steps, final, step) {
      for (const s of steps)
        await cdp.send('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length });
      await cdp.send('Input.insertText', { text: final });
      value = value.slice(0, caret) + final + value.slice(caret);
      caret += final.length;
      await check(step);
    },
    check,
  };
}

/** One form over one kind: every measure but the keystroke cost, which wants a fresh form. */
async function typeAndSave(api, cdp, way, kind) {
  const slips = [];
  const form = await api.evaluate(([w, k]) => window.__harness.recordFormProbe(w, k), [way, kind]);
  await settle(api, 500);
  for (const label of [form.nameLabel, form.notesLabel])
    if (!(await api.evaluate((l) => window.__harness.recordFormHasRow(l), label)))
      return { form, slips: [`no "${label}" row was drawn`], rows: null, save: null };

  // The name: typed in runs, a place pinned part-way, then mid-string inserts and a composition.
  if (!(await api.evaluate((l) => window.__harness.recordFormFocus(l), form.nameLabel)))
    slips.push(`could not focus "${form.nameLabel}"`);
  await api.evaluate((l) => window.__harness.recordFormRowsStart(l), form.nameLabel);
  const name = tracker(api, slips, form.nameLabel);
  const nameText = text(120);
  for (let i = 0; i < 120; i += 20) await name.type(nameText.slice(i, i + 20), `typing ${i + 20} characters`);
  const nameRows = await api.evaluate(() => window.__harness.recordFormRowsStop());

  let pinned = 'no place on this kind';
  if (await api.evaluate(() => Boolean(document.querySelector('we-location-picker')))) {
    await api.evaluate(() =>
      window.__harness.recordFormPick('we-location-picker', {
        latitude: 51.163,
        longitude: -2.818,
        city: 'Shapwick',
        address: 'Shapwick Heath',
      }),
    );
    await settle(api);
    const before = slips.length;
    await name.check('a place was pinned');
    pinned = slips.length === before ? 'pinned, focus kept' : 'pinned, focus lost';
  }

  await api.evaluate((l) => window.__harness.recordFormRowsStart(l), form.nameLabel);
  for (let k = 0; k < 4; k += 1) {
    await name.left(10, `caret moved left ${10} (insert ${k + 1})`);
    await name.type(text(5, 7 * k + 3), `5 typed mid-string (insert ${k + 1})`);
  }
  await name.compose(cdp, ['k', 'か', 'かい'], 'かい', 'a composition');
  const midRows = await api.evaluate(() => window.__harness.recordFormRowsStop());

  // The notes: 400 characters in runs.
  if (!(await api.evaluate((l) => window.__harness.recordFormFocus(l), form.notesLabel)))
    slips.push(`could not focus "${form.notesLabel}"`);
  await api.evaluate((l) => window.__harness.recordFormRowsStart(l), form.notesLabel);
  const notes = tracker(api, slips, form.notesLabel);
  const notesText = text(400, 31);
  for (let i = 0; i < 400; i += 40) await notes.type(notesText.slice(i, i + 40), `typing ${i + 40} characters`);
  const notesRows = await api.evaluate(() => window.__harness.recordFormRowsStop());

  // Each control holds exactly what was typed.
  for (const [label, want] of [
    [form.nameLabel, name.value],
    [form.notesLabel, notes.value],
  ]) {
    const got = await api.evaluate((l) => window.__harness.recordFormValue(l), label);
    if (got !== want) slips.push(`${label} holds ${JSON.stringify(got)}, typed ${JSON.stringify(want)}`);
  }

  // What a save needs that typing did not give it: the Sighting's required moment.
  if (kind === 'sighting')
    await api.evaluate(() => window.__harness.recordFormPick('we-date-picker', '2026-11-30T07:40'));
  await settle(api);
  const save = await api.evaluate(() => window.__harness.recordFormSave());
  if (save === null) slips.push('the record was not drawn within 10 s of pressing Create');
  else {
    const stored = await api.evaluate((e) => window.__harness.recordFormStored(e), form.entity);
    const record = stored[0] ?? {};
    const nameField = form.nameLabel.toLowerCase();
    if (record[nameField] !== name.value)
      slips.push(`stored ${nameField} ${JSON.stringify(record[nameField])}, typed ${JSON.stringify(name.value)}`);
    if (record.notes !== notes.value)
      slips.push(`stored notes ${JSON.stringify(record.notes)}, typed ${JSON.stringify(notes.value)}`);
  }

  const rows = [nameRows, midRows, notesRows].reduce(
    (a, b) => ({
      keys: a.keys + b.keys,
      edited: a.edited + b.edited,
      other: a.other + b.other,
      worstOther: Math.max(a.worstOther, b.worstOther),
    }),
    { keys: 0, edited: 0, other: 0, worstOther: 0 },
  );
  return { form, slips, rows, save, pinned };
}

/** The keystroke cost, over a fresh form. */
async function keystrokes(api, way, kind) {
  const form = await api.evaluate(([w, k]) => window.__harness.recordFormProbe(w, k), [way, kind]);
  await settle(api, 500);
  const run = await api.evaluate(([l, n]) => window.__harness.recordFormKeystrokes(l, n), [form.nameLabel, KEYSTROKES]);
  return {
    p50: pct(run.times, 50),
    p95: pct(run.times, 95),
    max: Math.max(...run.times),
    detachedAt: run.detachedAt,
    loaf: run.loaf,
  };
}

export async function check(api, _width, kind) {
  const problems = [];
  const cdp = await api.cdp();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  const results = {};
  let calibration;
  try {
    calibration = await calibrate(api);
    for (const way of WAYS) {
      const typed = await typeAndSave(api, cdp, way, kind);
      const cost = await keystrokes(api, way, kind);
      results[way] = { ...typed, cost };
    }
  } finally {
    await api.evaluate(() => window.__harness.recordFormProbeDispose());
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  }

  const base = BASELINE[kind];
  const fields = results.held.form.fields;
  const floor = fields > 20 ? 8 : 4;
  const scale = Math.max(1, calibration / CALIBRATION);
  const bar = Math.max(floor, 1.25 * base.p95) * scale;
  const saveBar = base.save * scale + 150;
  api.note(`machine: calibration ${r1(calibration)} ms against ${r1(CALIBRATION)} ms, bars ×${r1(scale)}`);
  for (const way of WAYS) {
    const r = results[way];
    const loaf = r.cost.loaf ? `LoAF ${r.cost.loaf.frames} (worst ${r1(r.cost.loaf.worst)} ms)` : 'LoAF n/a';
    const rows = r.rows
      ? `row mounts while typing: other ${r.rows.other} (worst/key ${r.rows.worstOther}), edited ${r.rows.edited}, over ${r.rows.keys} keys`
      : 'row mounts: not measured';
    api.note(
      `${kind} (${fields} fields) ${way.padEnd(9)} focus ${r.slips.length ? `${r.slips.length} slip(s)` : 'ok'}` +
        ` · ${r.pinned ?? ''} · ${rows}` +
        ` · key p50 ${r1(r.cost.p50)} p95 ${r1(r.cost.p95)} max ${r1(r.cost.max)} ms (bar ${r1(bar)})` +
        ` · ${loaf} · save→drawn ${r1(r.save)} ms (bar ${r1(saveBar)})`,
    );
    const say = (p) => problems.push(`${way}: ${p}`);
    for (const s of r.slips.slice(0, 6)) say(s);
    if (r.slips.length > 6) say(`…and ${r.slips.length - 6} more slip(s)`);
    if (r.rows && r.rows.other > 0)
      say(`${r.rows.other} row mount(s) outside the edited row while typing (worst ${r.rows.worstOther} on one key)`);
    if (r.cost.detachedAt >= 0)
      say(`the name's control was redrawn by keystroke ${r.cost.detachedAt + 1}, so its cost is not measured`);
    if (r.cost.p95 > bar) say(`keystroke p95 ${r1(r.cost.p95)} ms over the bar of ${r1(bar)} ms`);
    if (r.save !== null && r.save > saveBar) say(`save to drawn ${r1(r.save)} ms over the bar of ${r1(saveBar)} ms`);
  }
  return problems;
}
