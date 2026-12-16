/**
 * Steps more than one vertical takes through the screen: open a part of a space, choose what calls
 * look for, accept a suggestion in the inspector — and what the stub tier expects interpretation to find.
 */
import assert from 'node:assert/strict';

import { LinkQuery } from '@coasys/ad4m';
import { getEntityForDataset } from '@we/backend-ad4m';
import { until } from '@we/e2e/waits';

import { dismissNamePrompt } from '../steps/space.mjs';
import { leaveCall, startCall, stopTranscribing, typeIntoCall, unmute, untilHeard, watchCall } from './call.mjs';
import { openOnCanvas } from './canvas.mjs';
import { SLOW, STUB, world } from './context.mjs';
import { DNA, records, spacePerspective, valueOf } from './dna.mjs';
import { HEARD, LINES, roleOf, SCRIPT, V4_SCRIPT } from './stub-llm.mjs';

/**
 * Why the Feed steps are todos. The Feed reads each of the space's interpretation targets through the
 * module host's `findEntities`, which looks the class up in the global entity registry
 * (app-shell TemplateProvider.tsx:487, `getEntity`). A class a bundle declares in the space, such as
 * the starter's `Question`, is not there, so that read throws. The Feed reads every kind in one
 * `Promise.all` (module-system/feed feed.ts:244), so one such class fails the whole read, and the
 * Feed shows "Nothing said here yet".
 */
export const FEED_BUG =
  'product bug: the Feed fails to read when a target class is declared by a bundle (TemplateProvider.tsx:487, feed.ts:244)';

/** A space's id in the app's paths: its neighbourhood address without the scheme. */
export const spaceId = (sharedUrl) => sharedUrl.replace('neighbourhood://', '');

/**
 * Loads a path of a space (`''` for its Feed, `/dna`, `/workflows`, `/people`) and waits for its tree.
 * A page load: it ends any call the page is in, so a vertical in a call moves through the tree instead.
 */
export async function openSpacePath(page, sharedUrl, path = '') {
  const { app } = await world();
  await page.goto(`${app.url}/space/${spaceId(sharedUrl)}${path}`);
  await page.getByRole('tree', { name: 'This space' }).waitFor({ timeout: 120_000 });
  await dismissNamePrompt(page);
}

/**
 * One of the sidebar's three trees, as its `we-tree` host: 'Knowledge' (the space and what it holds),
 * 'This space' (the Feed, the calls and the views placed there; the default) and 'Social DNA' (each
 * bundle's Shapes, Flows and Views). The `role=tree` element is in the host's shadow root and its rows
 * are slotted children, so they are not DOM descendants of it: rows are found from the host.
 */
export const spaceTree = (page, tree = 'This space') =>
  page.locator('we-tree').filter({ has: page.getByRole('tree', { name: tree, exact: true }) });

/** A row of one of the sidebar's trees (the Space list unless `tree` names another). */
export const treeRow = (page, name, tree = 'This space') => spaceTree(page, tree).getByRole('treeitem', { name });

/**
 * Opens a row of a sidebar tree, as a person does: the tree starts with every row closed, and a row
 * stays open for that person once opened. Waits for the row, and presses its caret only if it is closed,
 * so a row left open by an earlier step is not closed again. `row` is a locator.
 */
export async function expandRow(row) {
  await row.first().waitFor({ timeout: 60_000 });
  if ((await row.first().getAttribute('aria-expanded')) !== 'true') await row.first().locator('[part="caret"]').click();
  await until(
    () => row.first().getAttribute('aria-expanded'),
    (open) => open === 'true',
    { timeout: 30_000, what: 'the row to open' },
  );
}

/** The Calls group, open: the calls are its rows. */
export const openCalls = (page) => expandRow(treeRow(page, /^Calls\b/));

/**
 * The Knowledge tree, open all the way down: the space's own row, then every card with something under it
 * (a record's children and its connections are rows of that record). A person opens the rows one by one;
 * this presses each closed one's caret until none is left.
 */
export async function openKnowledge(page) {
  const tree = spaceTree(page, 'Knowledge');
  await expandRow(tree.getByRole('treeitem'));
  for (let pressed = 0; pressed < 30; pressed++) {
    await page.waitForTimeout(500);
    const closed = tree.getByRole('treeitem', { expanded: false });
    if ((await closed.count()) === 0) return;
    await closed.first().locator('[part="caret"]').click();
  }
}

/**
 * The count a row of the Social DNA tree shows at its end ("This space 35", "Software team v1.0 4"):
 * how many shapes, flows and views it holds. A row with nothing to count shows no pill, which is 0.
 * Read from the row's accessible name: the digits are a `we-badge`'s shadow content, which
 * `textContent` does not reach. Waits for the row itself.
 */
export async function rowCount(page, label) {
  const aria = await treeRow(page, new RegExp(`^${label}\\b`), 'Social DNA')
    .first()
    .ariaSnapshot({ timeout: 30_000 });
  const name = aria.match(/treeitem "([^"]*)"/)?.[1] ?? '';
  const n = name.match(/\s(\d+)$/)?.[1];
  return n === undefined ? 0 : Number(n);
}

/**
 * Space settings → Features → "What new calls look for": switches each named model on, waits for
 * each to be in the space's stored list before the next, and closes the panel. Only someone who administers the space can; it applies to
 * calls started after.
 */
export async function enableTargets(page, names, perspective) {
  const Space = getEntityForDataset('Space', perspective);
  // A list of model names, read as the value it is stored as.
  const stored = async () => (await Space.findAll(perspective))[0]?.extractionTargets ?? [];
  const has = (name) => (targets) => Array.isArray(targets) && targets.includes(name);
  await openSpaceSettings(page, 'Features');
  await page.getByText('What new calls look for').waitFor({ timeout: 30_000 });
  for (const name of names) {
    const toggle = page.getByRole('switch', { name, exact: true });
    await toggle.waitFor({ timeout: 60_000 });
    // Pressed where it is drawn, the `we-switch` itself: its input is visually hidden (a clipped 1px
    // box), so a click aimed at the input lands on whatever is at that pixel. Forced, it landed on the
    // dock frame and pressed nothing; unforced, a click that something else would take says so.
    const drawn = page.locator('we-switch').filter({ has: toggle });
    if (!(await toggle.isChecked())) await drawn.click();
    // Each switch writes the whole list. The store publishes the merged list before that write
    // (`setInterpretationTarget` in the space store's extraction part), and this waits until the
    // stored row has caught up: the check below reads storage, which shows a class only once its
    // write has landed.
    await until(stored, has(name), { timeout: 30_000, what: `${name} in the space's interpretation targets` });
  }
  const all = await stored();
  for (const name of names) assert.ok(has(name)(all), `${name} is still an interpretation target`);
  // Closed again: the panel lies over the space's own controls (Page, Canvas) on a narrow window.
  await closeSpaceSettings(page);
}

/**
 * Opens the Space settings panel at a tab. The gear toggles the panel, and Escape does not close it,
 * so the gear is pressed only when the panel is not already open.
 */
export async function openSpaceSettings(page, tab) {
  const about = page.getByRole('tab', { name: 'About', exact: true });
  if (!(await about.isVisible())) await page.getByRole('button', { name: 'Space settings' }).first().click();
  await about.waitFor({ timeout: 30_000 });
  await page.getByRole('tab', { name: tab, exact: true }).click();
}

/** Closes the Space settings panel, if it is open, with the gear that opened it. */
export async function closeSpaceSettings(page) {
  const about = page.getByRole('tab', { name: 'About', exact: true });
  if (!(await about.isVisible())) return;
  await page.getByRole('button', { name: 'Space settings' }).first().click();
  await about.waitFor({ state: 'hidden', timeout: 30_000 });
}

/**
 * The records a script makes, by the package's class and title field. The film (`SCRIPT`) when no
 * script is given. V4 passes {@link V4_SCRIPT}, whose one question is not in the film.
 */
export function expectedRecords(script = SCRIPT) {
  return script.flatMap((entry) => {
    const cls = classForRole(entry.role);
    const title = cls && entry.fields[cls.titleField];
    return cls && title ? [{ cls: cls.name, title, entry }] : [];
  });
}

/** The package's class that plays a role, by the stub's own mapping, so both check the same classes. */
const classForRole = (role) => DNA.classes.find((c) => roleOf(c.name) === role);

/** Why each script entry makes no record of the package: no class plays its role, or no title. */
function uncoveredRoles() {
  return SCRIPT.flatMap((entry) => {
    const cls = classForRole(entry.role);
    if (!cls) return [`${entry.role}: no class of the package plays that role`];
    if (!entry.fields[cls.titleField]) {
      return [`${entry.role}: the script fills no "${cls.titleField}", ${cls.name}'s title field`];
    }
    return [];
  });
}

/**
 * Opens a pending record from the canvas into the inspector, presses its "Accept", and checks the
 * suggestion is no longer staged — on the screen and in the data.
 */
export async function acceptInInspector(who, perspective, record, { open } = {}) {
  const { page, ports } = who;
  const staged = async () => (await ports.interpretation.proposals(perspective)).map((p) => p.id);
  assert.ok((await staged()).includes(record.id), `"${record.title}" is pending before it is accepted`);
  // The class, when the caller knows it. Two cards can share a title — the stub writes a Task and an
  // ActionItem from the same line — and `.first()` would open whichever the canvas listed first.
  await openOnCanvas(page, record.title, {
    ...(record.type ? { type: record.type } : {}),
    ...(open === undefined ? {} : { open }),
  });
  const pending = page.getByText('Interpretation proposed this — pending acceptance.');
  await pending.waitFor({ timeout: 60_000 });
  // The inspector's own "Accept": the Interpretation panel, earlier in the page, has one per suggestion.
  // The innermost element that holds the note and the inspector's "Reject — removes it" is the
  // inspector's prompt; descendants come after their ancestors, so it is the last match.
  const prompt = page
    .locator('*')
    .filter({ has: pending })
    .filter({ has: page.getByRole('button', { name: 'Reject — removes it' }) })
    .last();
  await prompt.getByRole('button', { name: 'Accept', exact: true }).click();
  await until(staged, (ids) => !ids.includes(record.id), { timeout: 60_000, what: `"${record.title}" accepted` });
  await until(
    () => pending.count(),
    (n) => n === 0,
    { timeout: 30_000, what: 'the pending note to go' },
  );
}

/**
 * Opens the inspector's Flows section, where a record's flows are offered. It starts folded, and
 * its fold button says whether it is open (`expanded`, schema-kit foldingSection.ts).
 */
export async function openInspectorWorkflows(page) {
  const name = 'Show or hide flows';
  // Wait for the inspector to draw the button first: a count before it is drawn finds nothing to open.
  const fold = page.getByRole('button', { name }).first();
  await fold.waitFor({ timeout: 30_000 });
  if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
  await page.getByRole('button', { name, expanded: true }).first().waitFor({ timeout: 30_000 });
}

/** The space gate's join button: "Join" or "Join Space", by the gate's variant (SpaceGate.ts). */
export const joinButton = (page) => page.getByRole('button', { name: /^Join( Space)?$/ }).first();

/**
 * Bob's side of an invite: he opens the link Alice's Space settings show, and presses Join. Resolves
 * with his copy of the space's perspective.
 */
export async function joinByInvite(who, sharedUrl) {
  const { app } = await world();
  await who.page.goto(`${app.url}/space/${spaceId(sharedUrl)}`);
  await joinButton(who.page).click({ timeout: 120_000 });
  const perspective = await spacePerspective(who.client, sharedUrl);
  await who.page.getByRole('tree', { name: 'This space' }).waitFor({ timeout: 120_000 });
  return perspective;
}

/**
 * Setup shared by the verticals after V2: a call in which the film's lines are said, the records
 * interpretation makes of them, and the call left. Resolves with the call's id and the records by class.
 *
 * The stub tier waits for every record the script makes. The real tier unmutes (a call joins
 * silent), waits until every line has landed, stops transcribing (the fake microphone loops its
 * recording), and then waits for a titled record of each class in `needs` — the classes the
 * vertical goes on to use — or, with none named, for any record of the package.
 *
 * `spoken`, when set, is that call's own lines instead of the film: what to say (`lines`), the
 * words that mean they landed (`heard`), and the script the stub answers from (`script`). V4 passes
 * its question. The film is the default, and V2, V5 and V6 keep it.
 */
export async function callThatFinds(who, perspective, needs = [], spoken) {
  const lines = spoken?.lines ?? Object.values(LINES);
  const heard = spoken?.heard ?? HEARD;
  const script = spoken?.script ?? SCRIPT;
  const callId = await startCall(who.page);
  // A watch runs after three new lines, or after two minutes when fewer arrive. The stub tier
  // allows a call those same two minutes, so one or two lines would time out as the pass starts.
  const pacing = lines.length < 3 ? { batchMin: 1 } : undefined;
  if (STUB) {
    await watchCall(who, perspective, callId, pacing);
    await typeIntoCall(who, perspective, callId, lines);
  } else {
    const { speech } = await world();
    // A real speech server transcribes the film off the microphone. Say `spoken` by typing it, and
    // register the watch the app registers only once a spoken line arrives.
    if (spoken && !speech) {
      await watchCall(who, perspective, callId, pacing);
      await typeIntoCall(who, perspective, callId, lines);
    } else {
      // Stubbed transcription writes the film, one line per utterance. Pin replaces those lines for
      // this call; clearing it afterwards leaves the film's place where the next call expects it.
      if (spoken) speech.pinTranscript(lines);
      try {
        await unmute(who.page);
        await untilHeard(perspective, callId, heard, SLOW);
        await stopTranscribing(who.page);
      } finally {
        if (spoken) speech.pinTranscript(null);
      }
    }
  }
  const found = new Map();
  await untilInterpreted(perspective, callId, found, STUB ? expectedRecords(script) : null, needs);
  await leaveCall(who.page);
  return { callId, found };
}

/**
 * Waits for what interpretation makes of a call: with `want`, every scripted record; without, a titled
 * record of each class in `needs`, or, with no `needs`, any record of the package. Matched on class,
 * not title: a real model's titles are its own. When it times out, the error says why a pass did not
 * run or found nothing — the call's watch as the executor stores it, the turns its scope query reads,
 * and what the model was asked — since the executor logs none of that at its default level.
 */
export async function untilInterpreted(perspective, callId, found, want, needs = []) {
  if (want && want.length === 0) {
    // Nothing to wait for would pass on the first read, and assert nothing.
    throw new Error(
      `The stub's script makes no record of the package's classes (${DNA.classes.map((c) => c.name).join(', ')}): ${uncoveredRoles().join('; ')}`,
    );
  }
  // A class the vertical goes on to use must be in the package, or the wait could only time out.
  const missing = needs.filter((cls) => !DNA.classes.some((c) => c.name === cls));
  if (missing.length) {
    throw new Error(`The package has no class ${missing.join(', ')}, which this vertical needs`);
  }
  // A package may cover only some of the script's roles; say which ones this run does not check.
  const uncovered = uncoveredRoles();
  if (uncovered.length) console.log(`[coasys-spaces] not checked with this package: ${uncovered.join('; ')}`);
  const what = want
    ? 'the scripted records'
    : needs.length
      ? `an interpreted ${needs.join(' and ')}`
      : 'an interpreted record of the package';
  try {
    await until(
      async () => {
        for (const cls of DNA.classes) found.set(cls.name, await records(perspective, cls));
        if (want) return want.every(({ cls, title }) => (found.get(cls) ?? []).some((r) => r.title === title));
        if (needs.length) return needs.every((cls) => (found.get(cls) ?? []).some((r) => r.title));
        return [...found.values()].flat().length;
      },
      Boolean,
      { timeout: SLOW, interval: 2_000, what },
    );
  } catch (error) {
    const facts = await interpretationFacts(perspective, callId).catch((e) => ({ unreadable: e.message }));
    error.message += `\n${JSON.stringify(facts, null, 2)}`;
    // "Last: false" says nothing of which record a pass did not make (we#611): name the scripted ones
    // that are absent, and the titles that are there for each class.
    if (want) {
      const absent = want.filter(({ cls, title }) => !(found.get(cls) ?? []).some((r) => r.title === title));
      const present = Object.fromEntries([...found].map(([cls, rows]) => [cls, rows.map((r) => r.title)]));
      error.message += `\nScripted records absent: ${JSON.stringify(absent)}\nRecords found, by class: ${JSON.stringify(present)}`;
    }
    throw error;
  }
}

/** What the executor holds of a call's watch, and what it would read: see {@link untilInterpreted}. */
async function interpretationFacts(perspective, callId) {
  const { stub } = await world();
  // The watch id the app gives a call's watch (DatasetStore `watchIdFor`).
  const node = `ad4m://autoprocessor/we-call-${callId.replace(/[^a-zA-Z0-9]+/g, '-')}`;
  const config = (await perspective.get(new LinkQuery({ source: node }))).map((l) => [
    l.data.predicate,
    String(valueOf(l.data.target)).slice(0, 2_000),
  ]);
  const scope = config.find(([p]) => p === 'ad4m://source_scope_query')?.[1];
  const turns = scope ? await perspective.querySparql(scope).catch((e) => `query failed: ${e.message}`) : null;
  const lines = await Promise.all(
    (await perspective.get(new LinkQuery({ source: callId }))).map(async (l) => ({
      predicate: l.data.predicate,
      target: l.data.target,
      author: l.author,
      out: (await perspective.get(new LinkQuery({ source: l.data.target }))).map((m) => [
        m.data.predicate,
        String(valueOf(m.data.target)).slice(0, 120),
      ]),
    })),
  );
  return {
    watch: node,
    config,
    turns,
    callLinks: lines,
    asked: stub?.calls.map((c) => ({ kind: c.kind, records: c.records.length })) ?? 'real tier',
  };
}

/** The record the script makes for a class, as found; in the real tier, the first of that class with a title. */
export function recordOf(found, className) {
  const list = found.get(className) ?? [];
  if (!STUB) return list.find((r) => r.title);
  const titles = [...expectedRecords(), ...expectedRecords(V4_SCRIPT)]
    .filter((r) => r.cls === className)
    .map((r) => r.title);
  return list.find((r) => titles.includes(r.title));
}

export { openOnCanvas };
