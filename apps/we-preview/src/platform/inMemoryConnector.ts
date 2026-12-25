import { type BackendConnector, type BackendInitResult } from '@we/app-shell/shared';
import { moduleRegistry } from '@we/app-shell/solid';
import {
  createInMemoryBackendPorts,
  createInMemoryLetterNetwork,
  type InMemoryWorkflowPort,
  type SeededPeer,
} from '@we/backend-inmemory';
import type { ConversationReply, ConversationRequest, LanguageModelPort } from '@we/backend-shared';
import { type DatasetProxy, getEntity, Space } from '@we/entities';
import { applyFixture, datasetIdFor, type Fixture, type FixtureId, FIXTURES, pathFor } from '@we/template-fixtures';

import { coreFixture } from './coreFixture';
import { larchFixture } from './larchFixture';
import { pilotFixture } from './pilotFixture';
import { answerAs, seedSampleMessages, STRANGERS } from './sampleMessages';
import { stagedInterpretation } from './stagedInterpretation';

/** The agent this host signs in as. */
const ME = 'did:preview:me';

/**
 * The whole difference between this host and we-web.
 *
 * we-web's connector runs AD4M's connect choreography — an auth UI, a token, a hosted node — and
 * returns a client. This returns the in-memory bundle and nothing else, which is what makes the app
 * boot in a headless browser with no executor, no agent setup and no network.
 *
 * The agent starts **unlocked**. A locked one is the honest default for the port (and what the boot
 * suite exercises), but here it would put a password prompt in front of every screenshot. The lock
 * flow is a shell surface like any other; a fixture that wants to photograph it can ask for one.
 *
 * `runtime`, `transcription` and `interop` are absent, exactly as `createInMemoryBackendPorts`
 * leaves them. They are feature-detected member by member, so the settings surfaces that would use
 * them render their capability-gated empty states — see the README for what that means for anyone
 * pointing this at shell design work rather than at templates.
 */

/** Which fixture to load, from `?fixture=`. Defaults to the first — the host must show *something*. */
/** A fixture loaded from a URL (`?fixtureUrl=`), which wins over a bundled id. Set by the entry. */
let externalFixture: Fixture | undefined;
export function useExternalFixture(fixture: Fixture): void {
  externalFixture = fixture;
}

/**
 * An example's sample for `?fixture=<id>`, where the id is an example's rather than a bundled
 * fixture's: fetched from the dev server, which builds it (see `exampleFixtures` in vite.config.ts).
 * Larch House is enriched to what the space panel's designs show — see `larchFixture.ts` — and
 * Coasys (new)'s October pilot to what the Coasys redesign's do — see `pilotFixture.ts`.
 */
export async function loadExampleFixture(): Promise<void> {
  const id = new URLSearchParams(window.location.search).get('fixture');
  if (!id || id in FIXTURES || externalFixture) return;
  const response = await fetch(`/__example-fixture/${encodeURIComponent(id)}.json`);
  if (!response.ok) return;
  const base = (await response.json()) as Fixture;
  externalFixture =
    id === 'larch'
      ? larchFixture(base, ME)
      : id === 'coasys-next'
        ? pilotFixture(base, ME)
        : id === 'coasys-core'
          ? coreFixture(base, ME)
          : base;
}

export function requestedFixture(): Fixture {
  if (externalFixture) return externalFixture;
  const id = new URLSearchParams(window.location.search).get('fixture') as FixtureId | null;
  if (id && id in FIXTURES) return FIXTURES[id];
  if (id) console.warn(`[we-preview] no fixture '${id}' — have ${Object.keys(FIXTURES).join(', ')}`);
  return Object.values(FIXTURES)[0];
}

/**
 * Where the host lands.
 *
 * For a template `we-render` injected: the `?route=` asked for, else `/`, inside the fixture's space
 * — a template's routes hang off `/space/<id>`, and a path without that prefix leaves the space and
 * finds none of them. A fixture's own route is no use here; it names a page of the fixture's
 * template. A path that already names a space is taken as it is.
 *
 * Otherwise a `?route=` as it is, or the fixture's own route. That one names a page of the fixture's
 * template too, so it opens inside the fixture's space: `/board?id=…` at the root is no page of the
 * app's, and the kanban fixture landed on "Page not found".
 */
export function startRoute(fixture: Fixture): string {
  const requested = new URLSearchParams(window.location.search).get('route');
  if (!(window as unknown as Record<string, unknown>).__externalTemplateId) {
    if (requested) return requested;
    const own = pathFor(fixture);
    return own === '/' || own.startsWith('/space/') ? own : `/space/${datasetIdFor(fixture)}${own}`;
  }
  const path = requested ?? '/';
  if (path.startsWith('/space/')) return path;
  return `/space/${datasetIdFor(fixture)}${path === '/' ? '' : path}`;
}

type PageModel = (request: Omit<ConversationRequest, 'onText' | 'signal'>) => Promise<ConversationReply>;

/**
 * A language model the page supplies: `window.__weConverse`, a function taking a request and answering
 * with a reply. Absent unless a script put one there before the app loaded, so this host has no model,
 * as it always has.
 *
 * It is how the assistant is tried out with nothing behind it: a script in the browser driving this
 * page hands each turn to whatever it likes, and what the assistant builds is on screen to look at.
 */
function pageModel(): LanguageModelPort | undefined {
  const converse = (window as unknown as { __weConverse?: PageModel }).__weConverse;
  if (!converse) return undefined;
  const ask: PageModel = (request) => converse(JSON.parse(JSON.stringify(request)) as ConversationRequest);
  return {
    available: () => Promise.resolve(true),
    prompt: async (system, input) => (await ask({ system, turns: [{ role: 'user', text: input }] })).text,
    converse: async ({ onText, signal: _signal, ...request }) => {
      const reply = await ask(request);
      if (reply.text) onText?.(reply.text);
      return reply;
    },
    status: () => Promise.resolve({ state: 'ready', name: 'Page model', model: 'page', detail: '' }),
  };
}

/**
 * The records of the spaces the person holds beside the fixture's own: each its own `Space`, and
 * in every space that holds others, a `Space` record for each — which is what "inside" is. A record
 * is matched to its space by address, as a joiner's is, so each carries the space's shared address.
 */
async function writeOtherSpaces(
  ports: ReturnType<typeof createInMemoryBackendPorts>,
  fixture: Fixture,
  mainId: string,
): Promise<void> {
  const others = fixture.otherSpaces ?? [];
  if (!others.length) return;
  const named = new Map<string, { name: string; description: string }>([
    [mainId, { name: fixture.space.name, description: fixture.space.description }],
    ...others.map((o): [string, { name: string; description: string }] => [
      o.id,
      { name: o.name, description: o.description ?? '' },
    ]),
  ]);
  const recordOf = (id: string) => ({
    uuid: id,
    url: id,
    name: named.get(id)!.name,
    description: named.get(id)!.description,
    discovery: 'hidden',
  });
  const main = (await ports.lifecycle.get(mainId))!.handle;
  /** A record's id is its dataset's and its space's: two datasets' records of one space are two records. */
  const make = (dataset: string, handle: DatasetProxy, id: string) =>
    Space.create(handle, recordOf(id), { id: `${dataset}-holds-${id}` });
  for (const held of fixture.space.holds ?? []) await make(mainId, main, held);
  for (const other of others) {
    const handle = (await ports.lifecycle.get(other.id))!.handle;
    // The Space model lives in a dataset once WE's SDNA is installed in it, as it is for a space made in the app.
    await ports.schemas.installSpace(handle, moduleRegistry.moduleSchemas(ports.schemas));
    await make(other.id, handle, other.id);
    for (const held of other.holds ?? []) await make(other.id, handle, held);
  }
}

export const inMemoryConnector: BackendConnector = {
  async initialize(ctx): Promise<BackendInitResult> {
    let fixture = requestedFixture();

    const externalTemplateId = (window as unknown as Record<string, unknown>).__externalTemplateId as
      string | undefined;
    if (externalTemplateId) {
      fixture = { ...fixture, templateId: externalTemplateId };
    }

    const datasetId = datasetIdFor(fixture);

    // Filled after the fixture is applied, and read later — when the presence store opens a scope
    // on this dataset, which happens well after boot. The array identity is what matters, so the
    // beat picks up peers that did not exist when the ports were built.
    const presence: SeededPeer[] = [];

    const letters = createInMemoryLetterNetwork();
    const ports = createInMemoryBackendPorts(ctx, {
      agent: { id: ME, unlocked: true },
      // So Activity says when a decision was put to somebody, rather than a moment in 1970.
      clock: Date.now,
      letters,
      // Seeded with a `sharedUri` rather than created and published, so the id is knowable before
      // boot — the shoot script navigates straight to `/space/<id>/...` on first load, and an
      // in-memory backend re-mints everything on every load.
      // Its people as the space's members, so a member list shows them rather than only this agent.
      datasets: [
        {
          id: datasetId,
          name: fixture.space.name,
          sharedUri: `inmemory://${datasetId}`,
          members: fixture.agents.map((agent) => agent.did),
        },
        // The other spaces the person holds, for what is drawn across spaces: see `writeOtherSpaces`.
        ...(fixture.otherSpaces ?? []).map((other) => ({
          id: other.id,
          name: other.name,
          sharedUri: `inmemory://${other.id}`,
          members: fixture.agents.map((agent) => agent.did),
        })),
      ],
      profiles: [
        // The agent this host signs in as. Nameless, it met the first-run "what should we call you?"
        // prompt, which sat over every render this host exists to take.
        { did: ME, firstName: 'Preview', lastName: 'User', handle: 'preview', bio: '' },
        ...fixture.agents.map((agent) => ({
          did: agent.did,
          firstName: agent.firstName,
          lastName: agent.lastName ?? '',
          handle: agent.handle,
          bio: agent.bio ?? '',
          ...(agent.avatar ? { avatar: agent.avatar } : {}),
        })),
        ...STRANGERS,
      ],
      presence,
    });

    const dataset = await ports.lifecycle.get(datasetId);
    if (!dataset) throw new Error(`[we-preview] seeded dataset '${datasetId}' is missing`);

    // The modules' own kinds of record (a poll, a vote) in the space before the fixture writes any:
    // the app installs them as a space is entered, which is after this.
    for (const id of fixture.modules ?? []) {
      const entities = moduleRegistry.get(id)?.definition.contributes?.entities;
      if (entities && (entities.scope ?? 'space') === 'space')
        ports.schemas.declareInDataset(dataset.handle, entities.manifest, { moduleId: id });
    }

    const applied = await applyFixture(
      {
        getEntity,
        dataset: dataset.handle,
        datasetId,
        sharedId: dataset.sharedId,
        // So a fixture's own shapes exist before their records are written; the app adopts them
        // again from the `Shape` records on entry, as it would any space's.
        declareShape: (manifest, moduleId) =>
          ports.schemas.declareInDataset(dataset.handle, manifest as never, { moduleId }),
        ...(ports.workflows
          ? {
              workflows: {
                install: (definition) => ports.workflows!.install(dataset.handle, definition as never),
                start: (workflow, record, opts) => ports.workflows!.start(dataset.handle, workflow, record, opts),
                vote: (did, workflow, record, to, value) =>
                  (ports.workflows as InMemoryWorkflowPort).as(did, (port) =>
                    value === 'accept'
                      ? port.move(dataset.handle, workflow, record, to)
                      : port.vote(dataset.handle, workflow, record, to, value),
                  ),
              },
            }
          : {}),
      },
      fixture,
    );

    await writeOtherSpaces(ports, fixture, datasetId);

    // Conversations waiting in Messages, and people who answer what is written to them: see
    // `sampleMessages.ts`. Somebody else each: an example may count the person viewing among its people.
    const people = fixture.agents.map((agent) => agent.did).filter((did) => did !== ME);
    seedSampleMessages(letters, ME, people);
    answerAs(
      letters,
      ME,
      people,
      STRANGERS.map((s) => s.did),
    );

    presence.push(
      ...(fixture.presence ?? []).map((peer) => ({
        did: peer.did,
        availability: 'available' as const,
        // `online` filters on the dataset uri and `onlineHere` further on the path — a peer with
        // neither is present in the abstract and visible nowhere.
        focus: { datasetUri: `inmemory://${datasetId}`, ...(peer.path ? { path: peer.path } : {}) },
        ...(peer.activities ? { activities: peer.activities } : {}),
      })),
    );

    // How the shoot script knows where to go without loading the page twice. Everything here is
    // derived from the fixture, so it is also knowable ahead of time — this is a convenience and a
    // cross-check, not the source of truth.
    // The full catalogue, so `shoot` with no `--fixture` can enumerate rather than be told twice.
    (window as unknown as Record<string, unknown>).__weFixtures = FIXTURES;
    (window as unknown as Record<string, unknown>).__wePreview = {
      fixture: fixture.id,
      templateId: fixture.templateId,
      datasetId,
      path: startRoute(fixture),
      nodes: applied.nodes,
    };

    const languageModel = pageModel();
    // What the fixture says a pass left for somebody to review, where it says anything.
    const interpretation = stagedInterpretation(fixture, getEntity);
    return {
      client: {},
      ports: { ...ports, ...(languageModel ? { languageModel } : {}), ...(interpretation ? { interpretation } : {}) },
    };
  },
};
