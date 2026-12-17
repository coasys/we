import { type BackendConnector, type BackendInitResult, directKey, MESSAGE_LETTERS } from '@we/app-shell/shared';
import { moduleRegistry } from '@we/app-shell/solid';
import {
  createInMemoryBackendPorts,
  createInMemoryLetterNetwork,
  type InMemoryWorkflowPort,
  type SeededPeer,
} from '@we/backend-inmemory';
import type { ConversationReply, ConversationRequest, LanguageModelPort } from '@we/backend-shared';
import { getEntity } from '@we/entities';
import { applyFixture, datasetIdFor, type Fixture, type FixtureId, FIXTURES, pathFor } from '@we/template-fixtures';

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
 * Otherwise the fixture's route, or a `?route=` in its place, exactly as before.
 */
export function startRoute(fixture: Fixture): string {
  const requested = new URLSearchParams(window.location.search).get('route');
  if (!(window as unknown as Record<string, unknown>).__externalTemplateId) return requested ?? pathFor(fixture);
  const path = requested ?? '/';
  if (path.startsWith('/space/')) return path;
  return `/space/${datasetIdFor(fixture)}${path === '/' ? '' : path}`;
}

/** Somebody this agent shares no space with, who writes first: what a request looks like. */
const STRANGER = { did: 'did:preview:stranger', firstName: 'Marta', lastName: 'Quill', handle: 'marta', bio: '' };

/**
 * Letters waiting when the app opens, so Messages has something in it: a conversation with the
 * fixture's first person, who shares the space, and a request from somebody who shares none. Handed in
 * as each of them sent it; they have no backend of their own here.
 */
function seedLetters(letters: ReturnType<typeof createInMemoryLetterNetwork>, me: string, friend?: string): void {
  const say = (from: string, key: string, text: string, minutesAgo: number) => {
    const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
    letters.deliver(from, me, {
      kind: MESSAGE_LETTERS.line,
      at,
      body: { conversation: { key: directKey(me, from), members: [me, from], title: '' }, key, text, sentAt: at },
    });
  };
  if (friend) {
    say(friend, 'seed-1', 'Are you coming to the work day on Saturday?', 90);
    say(friend, 'seed-2', 'We could use another pair of hands on the beds.', 88);
  }
  say(STRANGER.did, 'seed-3', 'Hi! I saw your post about the seed swap. Is it open to anyone?', 30);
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
      agent: { id: 'did:preview:me', unlocked: true },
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
      ],
      profiles: [
        // The agent this host signs in as. Nameless, it met the first-run "what should we call you?"
        // prompt, which sat over every render this host exists to take.
        { did: 'did:preview:me', firstName: 'Preview', lastName: 'User', handle: 'preview', bio: '' },
        ...fixture.agents.map((agent) => ({
          did: agent.did,
          firstName: agent.firstName,
          lastName: agent.lastName ?? '',
          handle: agent.handle,
          bio: agent.bio ?? '',
          ...(agent.avatar ? { avatar: agent.avatar } : {}),
        })),
        STRANGER,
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

    seedLetters(letters, 'did:preview:me', fixture.agents[0]?.did);

    presence.push(
      ...(fixture.presence ?? []).map((peer) => ({
        did: peer.did,
        availability: 'available' as const,
        // `online` filters on the dataset uri and `onlineHere` further on the path — a peer with
        // neither is present in the abstract and visible nowhere.
        focus: { datasetUri: `inmemory://${datasetId}`, ...(peer.path ? { path: peer.path } : {}) },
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
    return { client: {}, ports: languageModel ? { ...ports, languageModel } : ports };
  },
};
