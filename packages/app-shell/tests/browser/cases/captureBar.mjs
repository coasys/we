/**
 * The capture bar on the capture module's store, in a real browser on Chrome's fake microphone.
 *
 * A hold records and a release sends: the recording reaches the file store as real audio bytes and
 * becomes an AudioBlock under the parent the template named. A slide left keeps nothing. A flick up
 * keeps recording after the finger lifts, until the arrow sends it. A recording the page is closed on
 * is read back from IndexedDB as a draft. Words go to the template, not the recorder.
 *
 * Every press goes through the space bag's gesture gate, so the hold — which starts recording from a
 * timer after the press — is proved to be paid for by the press that began it.
 *
 * Each step waits for what it is about to check, up to a deadline, rather than for a fixed time: the
 * recorder's clock starts once the microphone opens, which on a loaded runner can be seconds after
 * the press.
 *
 * `WE_BROWSER_SHOTS=<dir>` photographs the bar idle, recording, locked and with words typed, for the
 * side-by-side against the design.
 */
export const name = 'Capture bar: hold to speak, slide to cancel, flick to lock, kept across a reload';
export const scenario = 'capture:bar';
export const widths = [390];

const BUTTON = '.we-capture-bar__go';
const wait = (evaluate, ms) => evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);

/** How long a step waits for what it checks. Only a failing run takes this long. */
const DEADLINE_MS = 15_000;

/** Reads until `accept` holds, and returns the last thing read either way: the case says what is wrong. */
async function settled(read, accept) {
  const end = performance.now() + DEADLINE_MS;
  for (;;) {
    const value = await read();
    if (accept(value) || performance.now() > end) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** The bar's clock in seconds, or -1 when it shows none. */
const seconds = (time) => {
  const [, m, s] = /^(\d+):(\d\d)$/.exec(time ?? '') ?? [];
  return m === undefined ? -1 : Number(m) * 60 + Number(s);
};

export async function check({ evaluate, press, pointTo, release, measure, screenshot, click, type, recorded }) {
  const problems = [];
  await screenshot('capture-bar-idle', '.we-capture-bar');

  const bar = () =>
    evaluate(() => {
      const bars = [...document.querySelectorAll('.we-capture-bar__wave i')];
      return {
        live: Boolean(document.querySelector('.we-capture-bar__live')),
        time: document.querySelector('.we-capture-bar__time')?.textContent,
        loud: bars.filter((b) => parseFloat(b.style.height) > 8).length,
        sweep: Boolean(document.querySelector('.we-capture-bar__sweep')),
        cancel: Boolean(document.querySelector('.we-capture-bar__cancel')),
        send: Boolean(document.querySelector('.we-capture-bar__go--send')),
      };
    });
  const recording = () => settled(bar, (b) => b.live);
  const idle = () => settled(bar, (b) => !b.live);
  const recordsOf = (count) =>
    settled(
      () => recorded('__captureRecords'),
      (made) => made.length >= count,
    );

  // ── Hold to speak, let go to send ──
  const pressed = performance.now();
  await press(BUTTON);
  const live = await settled(bar, (b) => b.live && seconds(b.time) >= 1 && b.loud > 0 && b.sweep);
  const held = (performance.now() - pressed) / 1000;
  await screenshot('capture-bar-recording', '.we-capture-bar');
  if (!live.live) problems.push('a hold did not show a recording');
  // At least a second, and never more than the button has been held.
  if (seconds(live.time) < 1 || seconds(live.time) > held)
    problems.push(`elapsed reads "${live.time}" after ${held.toFixed(1)} s`);
  if (live.loud === 0) problems.push('the wave drew no level from the microphone');
  if (!live.sweep) problems.push('no moment sweep around the held button');
  await release();

  let records = await recordsOf(1);
  const files = await recorded('__captureFiles');
  if (records.length !== 1) problems.push(`a hold and release made ${records.length} records, expected 1`);
  else {
    const [r] = records;
    if (r.entity !== 'AudioBlock') problems.push(`the recording became a ${r.entity}`);
    if (!/^audio\//.test(r.mime ?? '')) problems.push(`the record's file is "${r.mime}", not audio`);
    if (r.options?.parent?.id !== 'thread-1')
      problems.push('the record was not made under the parent the template named');
    if (r.options?.dataset !== 'harness-space')
      problems.push('the record was not made in the space it was recorded in');
  }
  if (!files[0] || files[0].bytes < 2000) problems.push(`the file store got ${files[0]?.bytes ?? 0} bytes of audio`);
  const rows = await settled(
    () => evaluate(() => [...document.querySelectorAll('.capture-row')].map((r) => r.textContent)),
    (now) => now.join() === 'voice landed',
  );
  if (rows.join() !== 'voice landed') problems.push(`the outbox reads "${rows.join(', ')}"`);

  // ── Slide left, let go: nothing kept ──
  {
    const b = await measure(BUTTON);
    await press(BUTTON);
    // Past the shortest recording that is kept, so it is the slide that drops this one.
    await settled(bar, (now) => now.live && seconds(now.time) >= 1);
    await pointTo(b.x + b.w / 2 - 160, b.y + b.h / 2);
    const slide = await settled(
      () => evaluate(() => document.querySelector('.we-capture-bar__slide')?.textContent),
      (text) => text === 'Release to cancel',
    );
    if (slide !== 'Release to cancel') problems.push(`sliding left says "${slide}"`);
    await release();
    await idle();
    // Nothing to wait for: a moment in which a record that should not be made could be.
    await wait(evaluate, 500);
    records = await recorded('__captureRecords');
    if (records.length !== 1) problems.push(`a slide to cancel still made a record (${records.length})`);
  }

  // ── Flick up: locked, carries on after letting go, sent by the arrow ──
  {
    const b = await measure(BUTTON);
    await press(BUTTON);
    await recording();
    await pointTo(b.x + b.w / 2, b.y + b.h / 2 - 90);
    await release();
    const lifted = seconds((await bar()).time);
    // Its clock still running after the finger lifted is what shows it carried on.
    const locked = await settled(bar, (now) => now.cancel && now.send && seconds(now.time) > Math.max(0, lifted));
    await screenshot('capture-bar-locked', '.we-capture-bar');
    if (!locked.live || seconds(locked.time) <= lifted)
      problems.push('a locked recording stopped when the finger lifted');
    if (!locked.cancel || !locked.send) problems.push('a locked recording has no Cancel or no send arrow');
    await click('.we-capture-bar__go--send');
    records = await recordsOf(2);
    if (records.length !== 2) problems.push(`the arrow did not send the locked recording (${records.length} records)`);
  }

  // ── Interrupted: read back from IndexedDB as a draft ──
  {
    await press(BUTTON);
    // The bytes reach the device at the keep interval (3 s); before that they are only in memory.
    const draftIn = (items) => items.find((i) => i.status === 'draft');
    const reread = await settled(
      () => evaluate(() => window.__captureReopen()),
      (items) => draftIn(items)?.durationMs > 2500,
    );
    const draft = draftIn(reread);
    if (!draft) problems.push(`a recording mid-way was not read back as a draft: ${JSON.stringify(reread)}`);
    else if (!(draft.durationMs > 2500)) problems.push(`the draft kept ${draft.durationMs} ms`);
    // Let go far left so this one is cancelled, not sent.
    const b = await measure(BUTTON);
    await pointTo(b.x + b.w / 2 - 160, b.y + b.h / 2);
    await release();
    await idle();
  }

  // ── Words go to the template ──
  await type('.we-capture-bar__field', 'A note in words');
  await screenshot('capture-bar-words', '.we-capture-bar');
  if (!(await evaluate(() => Boolean(document.querySelector('.we-capture-bar__go--send')))))
    problems.push('typing did not turn the button into the send arrow');
  await evaluate(() =>
    document
      .querySelector('.we-capture-bar__field')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
  );
  const said = await settled(
    () => evaluate(() => document.querySelector('.capture-said')?.textContent),
    (text) => text === 'A note in words',
  );
  if (said !== 'A note in words') problems.push(`Enter sent "${said}" to the template`);

  return problems;
}
