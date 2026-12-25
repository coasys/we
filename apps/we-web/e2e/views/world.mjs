/**
 * The people and spaces every view of the suite is shot in: `world-v1`.
 *
 * A baseline picture is only as steady as what it shows, so the world is fixed, fictional, and made the
 * same way every time. {@link seedWorld} makes it on a fresh executor, once per run, through the same
 * screen a person uses (spaces, joining, calls) and, for the weight of a busy feed, through the executor's
 * own import of links signed in advance (`feed-scale/`), so a space of six hundred messages costs
 * seconds, not an hour of typing.
 *
 * ## People (all fictional)
 *
 * - **Alice** — administers every space below.
 * - **Bob** — a member of Studio.
 * - **Cleo** — has an account and shares no space with the others.
 * - **Dee** — a guest: no account, no session.
 *
 * ## Spaces
 *
 * - **Quiet** — just made from the starter.
 * - **Studio** — the software-team social DNA, forty messages from six fixed authors, and six ended
 *   calls with transcripts, the last of them interpreted into records.
 * - **Crowded** — six hundred messages from thirty authors.
 * - **Closed** — an invite link whose space was deleted.
 *
 * What the plan names for world-v1 and this file does not yet seed (`NOT_YET`): Studio's three channels,
 * eight interpreted records beyond the film's, twelve canvas cards and two flows, and Crowded's cards and
 * forty calls. A view that needs one of them says so in its state and the run reports it as not covered.
 *
 * ## What is fixed
 *
 * - The message authors are `did:key` agents rebuilt from a seed, so each message is signed by the same
 *   six (or thirty) people each run; their text and their times are fixed; the page's clock is fixed at
 *   {@link CLOCK}, so what is drawn relative to "now" is the same each time.
 * - A person's own writes (their name, the calls) carry the time of the run; the shots mask or
 *   normalise those (`masks.mjs`, `normalizeAria` in `@we/e2e/shots`).
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LinkQuery } from '@coasys/ad4m';
import { createAd4mBackendPorts } from '@we/backend-ad4m';
import { device, mintTenant, slug, until } from '@we/e2e';

import { DNA, installDnaThroughUi, spacePerspective } from '../coasys-spaces/dna.mjs';
import { leaveCall, startCall, typeIntoCall } from '../coasys-spaces/call.mjs';
import { callThatFinds, enableTargets } from '../coasys-spaces/steps.mjs';
import { makeAgent } from '../feed-scale/signer.mjs';
import { PROCESSOR_ID, messageLinks, messageShape, processorIds } from '../feed-scale/seed.mjs';
import { openWriter } from '../feed-scale/writer.mjs';
import { createSpace, dismissNamePrompt } from '../steps/space.mjs';
import { WORLD_VERSION } from './world-version.mjs';

export { WORLD_VERSION };

/** Opens a space's page on this world's own app (the spaces suite's `openSpacePath` starts a second world). */
async function openSpacePath(world, page, sharedUrl) {
  await page.goto(`${world.app.url}/space/${sharedUrl.replace('neighbourhood://', '')}`);
  await page.getByRole('tree', { name: 'This space' }).waitFor({ timeout: 120_000 });
  await dismissNamePrompt(page);
}

/** The page's clock in every shot: what is drawn relative to "now" is measured from here. */
export const CLOCK = '2026-01-15T10:00:00.000Z';

/** The fictional people, by the name a state's `as` uses. `dee` has no account. */
export const PEOPLE = ['alice', 'bob', 'cleo', 'dee'];

/** What the plan names for the world and this file does not seed yet. */
export const NOT_YET = [
  'Studio: three channels',
  'Studio: eight interpreted records beyond the call script’s own',
  'Studio: twelve canvas cards',
  'Studio: two flows',
  'Crowded: one hundred and twenty canvas cards',
  'Crowded: forty calls',
  'Closed: a space Bob has left',
];

/** What each space holds, as seeded. */
export const SPACES = {
  quiet: { name: 'Quiet' },
  studio: { name: 'Studio', messages: 40, authors: 6, calls: 6 },
  crowded: { name: 'Crowded', messages: 600, authors: 30 },
  closed: { name: 'Closed' },
};

/** The first and last moment a seeded message can be at: the newest is a quarter hour before the clock. */
const NEWEST_MS = Date.parse(CLOCK) - 15 * 60_000;

const STUDIO_LINES = [
  'Morning all, the nightly run is green again.',
  'I merged the sync fix, it needs a second pair of eyes.',
  'Which of the two layouts do we want for the board?',
  'The wider one, the narrow one hides the labels.',
  'Agreed, I will update the mock.',
  'Standup in ten minutes, same call as yesterday.',
  'Can someone pick up the flaky upload test?',
  'On it, I think it is a timer that never gets cleared.',
  'Release notes are in the shared doc.',
  'Thanks, I added the migration note.',
  'The build is slow on my machine today.',
  'Try clearing the cache before the next one.',
  'That helped, down to four minutes.',
  'We should write that down somewhere.',
  'I will add it to the setup page.',
  'Design review is moved to Thursday.',
  'Does Thursday work for everyone?',
  'Works for me.',
  'Thursday is fine, afternoon if possible.',
  'Afternoon it is.',
  'The invite flow still shows the old copy.',
  'I will fix the copy and ship it with the next batch.',
  'Reminder: freeze starts on Friday.',
  'Noted, I will land the board change before then.',
  'Does the new search handle accents?',
  'It does, I tried it with a few names.',
  'Great, then we can close that ticket.',
  'Closed it, with a link to the test.',
  'Anyone free to pair on the call timeline?',
  'I can, after lunch.',
  'The transcript is cut off at the end of long calls.',
  'That is the page size, I will raise it.',
  'Thanks, the last lines show now.',
  'Planning for next week is in the board.',
  'I moved two cards to the done column.',
  'Please review the offline copy before Monday.',
  'Done, two small notes in the doc.',
  'Good catch on the second one.',
  'Have a good weekend, everyone.',
  'You too, see you Monday.',
];

const CROWD_OPENERS = [
  'Thanks',
  'Agreed',
  'Looks good',
  'Merged',
  'Shipped',
  'Reverted',
  'Blocked',
  'Reviewing',
  'Testing',
  'Planning',
];
const CROWD_TOPICS = [
  'the sync fix',
  'the board layout',
  'the release notes',
  'the call timeline',
  'the invite copy',
  'the nightly run',
  'the search change',
  'the offline mode',
  'the upload test',
  'the setup page',
  'the migration',
  'the transcript view',
];
const CROWD_ENDINGS = [
  'for today.',
  'before Friday.',
  'after the review.',
  'once the build is green.',
  'with a note in the doc.',
  'on my side.',
];

/** The text of crowded message `i`: three phrases, picked by index so each is findable and none repeats within a few hundred. */
function crowdText(i) {
  const a = CROWD_OPENERS[i % CROWD_OPENERS.length];
  const b = CROWD_TOPICS[Math.floor(i / CROWD_OPENERS.length) % CROWD_TOPICS.length];
  const c = CROWD_ENDINGS[Math.floor(i / (CROWD_OPENERS.length * CROWD_TOPICS.length)) % CROWD_ENDINGS.length];
  return `${a} ${b} ${c} (#${i + 1})`;
}

/** The `did:key` agents of a space: the same people each run, from a seed that names the space and the place. */
export function authorsOf(label, count) {
  return Array.from({ length: count }, (_, i) =>
    makeAgent(createHash('sha256').update(`we-views:${WORLD_VERSION}:${label}:author:${i}`).digest()),
  );
}

const ID_LETTERS = 'abcdefghijklmnopqrstuvwxyz';

/** An id of the form the model gives a new record, fixed by the space and the index. */
export function messageId(label, i) {
  const digest = createHash('sha256').update(`we-views:${WORLD_VERSION}:${label}:message:${i}`).digest();
  let id = 'ad4m://obj/';
  for (let k = 0; k < 24; k++) id += ID_LETTERS[digest[k] % 26];
  return id;
}

/**
 * The messages of a seeded space, oldest first: `count` messages ending {@link NEWEST_MS} and spread over
 * `spanMs`, each by one of `authors` in turn (a prime stride, so no author speaks twice in a row).
 */
export function seededMessages({ label, count, spanMs, authors, text }) {
  const step = spanMs / count;
  return Array.from({ length: count }, (_, i) => ({
    i,
    id: messageId(label, i),
    text: text(i),
    atMs: Math.floor(NEWEST_MS - (count - 1 - i) * step),
    author: authors[(i * 7) % authors.length],
  }));
}

/** The ids of the auto-processors registered in a perspective. */
export async function watchesIn(perspective) {
  return processorIds(await perspective.get(new LinkQuery({ predicate: PROCESSOR_ID })));
}

/**
 * Writes `messages` into the perspective as their authors signed them: a links file in a temporary
 * folder, then `runtime.importData` as the executor's admin credential (the call is operator-only).
 * Resolves with how many links the executor stored; throws when it stored fewer than the file holds.
 */
export async function importMessages({ executor, perspective, shape, messages }) {
  const dir = mkdtempSync(join(tmpdir(), 'we-views-seed-'));
  const file = join(dir, 'links.json');
  let writer = null;
  try {
    const rows = messages.flatMap((m) => messageLinks(m, shape));
    writeFileSync(file, JSON.stringify({ links: rows }));
    writer = await openWriter(executor.url, executor.adminCredential);
    const result = await writer.importPerspective(perspective.uuid, file);
    if (result?.imported !== rows.length) {
      throw new Error(
        `runtime.importData stored ${result?.imported ?? 'none'} of ${rows.length} links (skipped ${result?.skipped ?? 'none'})`,
      );
    }
    return result.imported;
  } finally {
    writer?.close();
    try {
      unlinkSync(file);
      rmdirSync(dir);
    } catch {
      // The folder is the seed's own, in the system's temporary folder; a leftover is harmless.
    }
  }
}

/**
 * A fresh account on its own device, signed in with its app open and its name given: the seeding's hand.
 * `close()` closes the device and the account's client.
 */
async function makePerson(world, display) {
  const account = await mintTenant(world.executor, slug(display));
  const dev = await device(world.browser, world.executor, account, { name: display, size: 'desktop' });
  const page = await dev.tab('seed');
  await page.goto(world.app.url);
  await page.getByRole('textbox', { name: 'Name...', exact: true }).waitFor({ timeout: 120_000 });
  await dismissNamePrompt(page, display);
  await page.getByRole('textbox', { name: 'Name...', exact: true }).waitFor({ state: 'hidden', timeout: 30_000 });
  await page.addLocatorHandler(page.getByRole('textbox', { name: 'Name...', exact: true }), () =>
    dismissNamePrompt(page, display),
  );
  return {
    name: display,
    account,
    client: account.client,
    did: account.did,
    page,
    device: dev,
    ports: createAd4mBackendPorts(account.client, { selfId: () => account.did }),
  };
}

/** Bob's side of an invite: opens the link, presses Join, and waits for the space's tree. */
async function joinSpace(who, app, sharedUrl) {
  await who.page.goto(`${app.url}/space/${sharedUrl.replace('neighbourhood://', '')}`);
  await who.page
    .getByRole('button', { name: /^Join( Space)?$/ })
    .first()
    .click({ timeout: 120_000 });
  await who.page.getByRole('tree', { name: 'This space' }).waitFor({ timeout: 120_000 });
  return spacePerspective(who.client, sharedUrl);
}

/**
 * The one line every seeded message is a copy of, as the app writes it: made in a space of its own (a
 * probe), read back as `messageShape`, and the probe deleted. Seeded spaces then hold nothing typed at the
 * time of the run.
 */
async function learnShape(world, alice, log) {
  const name = 'Shape probe';
  const url = await createSpace(alice.page, alice.account, name);
  const perspective = await spacePerspective(alice.client, url);
  await openSpacePath(world, alice.page, url);
  const send = alice.page.getByRole('button', { name: 'Send to the space' });
  await send.waitFor({ timeout: 60_000 });
  await alice.page.locator('[contenteditable="true"]').last().click();
  await alice.page.keyboard.type('the line every seeded message copies');
  await send.click();
  await alice.page.getByText('the line every seeded message copies').first().waitFor({ timeout: 60_000 });
  const { links, text, placed } = await until(
    async () => {
      const all = await perspective.get(new LinkQuery({}));
      const found = all.find((l) => l.data.predicate === 'we://text' && l.data.target.includes('every%20seeded'));
      const parent =
        found && all.find((l) => l.data.predicate === 'ad4m://has_child' && l.data.target === found.data.source);
      return { links: all, text: found, placed: parent };
    },
    (stored) => stored.placed,
    { what: 'the typed line and its place in a collection to be stored' },
  );
  const shape = messageShape(links, text.data.source, placed.data.source);

  log(
    `one message is ${shape.links} links, in the collection ${shape.root} of a space whose url is ${url} and id ${perspective.uuid}`,
  );
  for (const id of await watchesIn(perspective)) await perspective.removeAutoProcessor(id);
  // The probe goes: the page leaves it first, so nothing writes to it as it is deleted.
  await alice.page.goto(world.app.url);
  await alice.account.client.perspective.remove(perspective.uuid);
  return shape;
}

/**
 * The collection a space's messages are placed in: the target of the space's `we://root` link. It is made
 * with the space, so each space has its own, and a message placed in another space's is not in this one's Feed.
 */
export async function spaceRoot(perspective) {
  const root = await until(
    async () => (await perspective.get(new LinkQuery({ predicate: 'we://root' }))).at(0)?.data.target,
    (found) => Boolean(found),
    { what: 'the space to have its root collection' },
  );
  return root;
}

/** An ended call with a few typed lines, started and left through the screen. */
async function plainCall(alice, perspective, lines) {
  const callId = await startCall(alice.page);
  await typeIntoCall(alice, perspective, callId, lines);
  await leaveCall(alice.page);
  return callId;
}

const CALL_LINES = [
  ['Let us go through the board.', 'Two cards are blocked on review.', 'I will take the review today.'],
  ['The nightly run failed once last night.', 'It was the upload test again.', 'I will look at the timer.'],
  ['Release is planned for Friday.', 'The notes are in the doc.', 'Freeze starts Thursday evening.'],
  ['Design review: the wider layout wins.', 'The labels stay visible.', 'Mock to be updated by Wednesday.'],
  ['Planning for next week.', 'Two people are out on Tuesday.', 'We keep the scope small.'],
];

/**
 * Makes the world on `world` (what the suite's `world()` resolves with: the executor, the served app and
 * the browser). Resolves with the people and spaces for the runner, and what was seeded and how long each
 * part took.
 *
 * `log(text)` is told each part as it starts. `only` limits it to the named spaces (`quiet`, `studio`,
 * `crowded`, `closed`); the people are always made.
 */
export async function seedWorld(world, { log = () => {}, only = null } = {}) {
  const want = (name) => !only || only.includes(name);
  const timings = {};
  const timed = async (name, fn) => {
    log(`seeding ${name}`);
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      timings[name] = Math.round(performance.now() - t0);
    }
  };
  const opened = [];
  const spaces = {};
  const seeded = { version: WORLD_VERSION, notYet: NOT_YET };
  try {
    const alice = await timed('people', async () => {
      const made = await makePerson(world, 'Alice');
      opened.push(made);
      return made;
    });
    const bob = await timed('bob', async () => {
      const made = await makePerson(world, 'Bob');
      opened.push(made);
      return made;
    });
    const cleo = await timed('cleo', async () => {
      const made = await makePerson(world, 'Cleo');
      opened.push(made);
      return made;
    });
    const shape = want('studio') || want('crowded') ? await timed('shape', () => learnShape(world, alice, log)) : null;

    if (want('quiet')) {
      spaces.quiet = await timed('quiet', async () => ({
        ...SPACES.quiet,
        url: await createSpace(alice.page, alice.account, SPACES.quiet.name),
      }));
    }

    if (want('studio')) {
      spaces.studio = await timed('studio', async () => {
        const url = await createSpace(alice.page, alice.account, SPACES.studio.name, 'mesh');
        const perspective = await spacePerspective(alice.client, url);
        await openSpacePath(world, alice.page, url);
        for (const id of await watchesIn(perspective)) await perspective.removeAutoProcessor(id);
        const messages = seededMessages({
          label: 'studio',
          count: SPACES.studio.messages,
          spanMs: 3 * 24 * 3_600_000,
          authors: authorsOf('studio', SPACES.studio.authors),
          text: (i) => STUDIO_LINES[i % STUDIO_LINES.length],
        });
        await importMessages({
          executor: world.executor,
          perspective,
          shape: { ...shape, root: await spaceRoot(perspective) },
          messages,
        });
        // Bob joins through the invite, as a member.
        await joinSpace(bob, world.app, url);
        // Five plain calls, then the social DNA, and the call it is interpreted in.
        for (const lines of CALL_LINES) await plainCall(alice, perspective, lines);
        await installDnaThroughUi(alice, SPACES.studio.name, perspective);
        await enableTargets(
          alice.page,
          DNA.classes.map((c) => c.name),
          perspective,
        );
        const { callId } = await callThatFinds(alice, perspective);
        for (const id of await watchesIn(perspective)) await perspective.removeAutoProcessor(id);
        return {
          ...SPACES.studio,
          url,
          firstMessage: messages[0],
          lastMessage: messages.at(-1),
          interpretedCall: callId,
        };
      });
    }

    if (want('crowded')) {
      spaces.crowded = await timed('crowded', async () => {
        const url = await createSpace(alice.page, alice.account, SPACES.crowded.name);
        const perspective = await spacePerspective(alice.client, url);
        await openSpacePath(world, alice.page, url);
        for (const id of await watchesIn(perspective)) await perspective.removeAutoProcessor(id);
        const messages = seededMessages({
          label: 'crowded',
          count: SPACES.crowded.messages,
          spanMs: 30 * 24 * 3_600_000,
          authors: authorsOf('crowded', SPACES.crowded.authors),
          text: crowdText,
        });
        await importMessages({
          executor: world.executor,
          perspective,
          shape: { ...shape, root: await spaceRoot(perspective) },
          messages,
        });
        return { ...SPACES.crowded, url, firstMessage: messages[0], lastMessage: messages.at(-1) };
      });
    }

    if (want('closed')) {
      spaces.closed = await timed('closed', async () => {
        const url = await createSpace(alice.page, alice.account, SPACES.closed.name);
        const perspective = await spacePerspective(alice.client, url);
        await alice.page.goto(world.app.url);
        await alice.account.client.perspective.remove(perspective.uuid);
        return { ...SPACES.closed, url };
      });
    }

    const people = {
      alice: { name: 'Alice', account: alice.account, did: alice.did },
      bob: { name: 'Bob', account: bob.account, did: bob.did },
      cleo: { name: 'Cleo', account: cleo.account, did: cleo.did },
      dee: { name: 'Dee', account: null, did: null },
    };
    return {
      ...seeded,
      people,
      spaces,
      timings,
      /** Closes the accounts' clients, which the shots' devices do not hold. */
      async close() {
        for (const who of opened) {
          await Promise.resolve()
            .then(() => who.account.client.close?.())
            .catch(() => {});
        }
      },
    };
  } finally {
    // The seeding's own devices go; the accounts stay on the executor for the shots, each with a fresh device.
    for (const who of opened) await who.device.close().catch(() => {});
  }
}
