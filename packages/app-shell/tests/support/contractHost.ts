/**
 * Runs one host-contract vector against WE's real stores: every store composed by
 * `composeStores`, as the app composes them, on the in-memory backend, booted for real, with the
 * world the vector describes written into that backend first.
 *
 * The stores run on whatever a {@link ContractHostKit} supplies: an engine, a platform and the host
 * state. {@link neutralContractHost} is the test port and the test platform, with no framework and no
 * DOM; `contractHostSolid.ts` is the app's own (Solid, the browser platform, jsdom). The same file
 * passing on both says the contracts are the stores' behaviour, not Solid's or the browser's.
 *
 * Lives in app-shell, not in the conformance package, for the reason `recordNavigation.ts` does: it
 * needs the stores themselves. `@we/template-conformance` calls {@link runContractCase}, to record the
 * vectors and to check that they still say what WE does.
 *
 * What a vector says is only contract members and plain values. Everything that turns those into WE
 * — dataset ids, the Space record's link to its dataset, the router, the presence channel, a module
 * that declares settings — is done here, so none of it is in the file. The rules a second host needs
 * to run the same file are in `docs/spec/host-contracts/README.md`.
 *
 * The router is a stand-in, as in `recordNavigation.ts`: `navigate` writes the platform's history and
 * reports the location back through `setCurrentPath`, and Back reports it from `popstate`, which is
 * what the app's router does with both.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { getEntity, runOperation } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import type { ReactivityPort } from '@we/reactivity';
import { createTestReactivity } from '@we/reactivity/testing';
import { HOST_CONTRACTS, REACTIVE_ACCESSOR, statusName } from '@we/schema-shared';
import { vi } from 'vitest';

import { composeStores, type StoreCompositionDeps } from '../../src/shared/composeStores';
import { createCredential } from '../../src/shared/credential';
import { createFirstScreen, type FirstScreen } from '../../src/shared/firstScreen';
import { plainLiveTemplates } from '../../src/shared/liveTemplate';
import { createTestPlatform } from '../../src/shared/platform/testPlatform';
import type { PlatformAdapter } from '../../src/shared/platform/types';
import { DEFAULT_APP_ID } from '../../src/shared/registries/appTemplates';
import { moduleRegistry } from '../../src/shared/registries/moduleRegistry';
import { setTemplatePanels } from '../../src/shared/registries/templatePanels';
import {
  buildTemplateBag,
  CHROME_TIER,
  DATASET_NAMES,
  type OperationHost,
  SPACE_TIER,
} from '../../src/shared/registries/templateSurface';
import { provideSeed } from '../../src/shared/seedRegistry';
import { createSignalOrder } from '../../src/shared/signalOrder';

const SEED = { name: 'contract-vectors', modules: [] };
provideSeed(SEED as never);

/** A record the world holds, in the operations vectors' shape. */
export interface WorldRecord {
  entity: string;
  id: string;
  fields: Record<string, unknown>;
  relations?: Record<string, string[]>;
  /** Who wrote it, where that is not the viewing person: a space somebody else made, say. */
  author?: string;
}

/** A person's published profile: what they said about themselves. */
export interface WorldProfile {
  did: string;
  firstName?: string;
  lastName?: string;
  handle?: string;
  bio?: string;
}

export interface WorldSpace {
  /** The space's id: what its address names (`/space/<id>`), and what records name it by. */
  id: string;
  name: string;
  /** Shared with others, so it has people in it and presence. A personal space has neither. */
  shared?: boolean;
  /** Who is in it besides the viewing person. */
  members?: string[];
  /** The records it holds. Its Space record is the one describing the space itself. */
  records?: WorldRecord[];
  /**
   * The kinds of record the community defined for itself, each with its declaration as an entity
   * manifest. Held however the host keeps a space's own models; a vector names only the declaration.
   */
  models?: WorldModel[];
  /** The workflows the space runs, each with the records going through it. */
  workflows?: WorldWorkflow[];
}

/**
 * A workflow a space runs: its definition — its steps, each with what entering it requires, and the
 * moves allowed between them — and the records going through it. Each run starts at the first step,
 * then each ask is made, in order, as the person `as` names.
 */
export interface WorldWorkflow {
  definition: {
    name: string;
    entities: string[];
    states: { name: string; requires?: Record<string, unknown>[]; hint?: string }[];
    transitions: { from: string; to: string }[];
    hint?: string;
  };
  runs?: { record: string; asks?: { as: string; to: string }[] }[];
}

/** A kind of record a community defined: its name, how it is shown in a list, and its declaration. */
export interface WorldModel {
  name: string;
  icon?: string;
  description?: string;
  manifest: { version: string; entities: Record<string, unknown> };
}

/** Somebody else present in a space, as their own presence says. */
export interface WorldPeer {
  did: string;
  availability: 'available' | 'busy' | 'away';
  focus: { space: string; path: string };
  activities?: Record<string, unknown>[];
}

/**
 * A capability the host offers, by its declaration alone: the settings it declares, the panels it
 * asks a launcher for and the launchers it declares beside them. It runs wherever the person is.
 */
export interface WorldModule {
  id: string;
  name: string;
  settings?: Record<string, unknown>[];
  /** Panels, each by its name, with the title and icon its launcher shows. */
  panels?: { name: string; title: string; icon: string }[];
  /** Launchers that are not a panel's, each by its key. Pressing one does what its module does. */
  launchers?: { key: string; icon: string; label: string }[];
}

/** The app the host draws around its spaces: its own pages, by the id each opens at. */
export interface WorldApp {
  pages?: string[];
  /**
   * The app offers the space's assistant. Without it a host may draw an app that declines it (Coasys's
   * does), so a case about the assistant sets it.
   */
  offersAssistant?: boolean;
}

/** Everything a case's host starts with. */
export interface ContractWorld {
  /** The viewing person. */
  me: string;
  profiles?: WorldProfile[];
  spaces?: WorldSpace[];
  /** The viewing person's own records, which follow them into every space and nobody else sees. */
  own?: WorldRecord[];
  peers?: WorldPeer[];
  modules?: WorldModule[];
  /** The app in use, where it brings pages of its own. */
  app?: WorldApp;
  /**
   * How the person answers every prompt the host puts to them before something a template asked for
   * — joining a space. Without it no prompt is answered at all, so a case that raises one sets it.
   */
  prompts?: 'decline' | 'accept';
  /** The panels the template on screen declares, as its `meta.panels` does. */
  panels?: Record<string, unknown>[];
  /**
   * The host shows each space with the template the space names, wherever this person has chosen
   * none. Without it a host may draw every space its own way first — WE's app does — so a case about
   * a space's own default template needs a host that follows the space.
   */
  followSpaceTemplates?: boolean;
  /**
   * Who each DID speaks for, where a person writes from several devices: a device's DID to its
   * person's. The viewing person's other devices are the DIDs naming the same person as `me`.
   * Without it every DID is its own person.
   */
  persons?: Record<string, string>;
  /** The order the person keeps their spaces in, by space id, as their own settings hold it. */
  order?: string[];
  /**
   * A space everybody may join, by the id it is reached at, which the host offers and the person has
   * not joined unless one of `spaces` is it.
   */
  globalSpace?: string;
}

/**
 * A call of a contract action, or of a declared operation (`ops.<namespace>.<name>`) as a template
 * invokes one: the member and its arguments, as JSON.
 */
export interface ContractCall {
  action: string;
  args: unknown[];
}

/**
 * Somebody else acting, after the setup: a declared operation run as `as`, in the space `space` names,
 * straight against the backend — nothing of it passes through the host, which hears of it only as
 * it hears of anybody else's write.
 */
export interface ContractPeerCall extends ContractCall {
  as: string;
  space: string;
}

/**
 * What a case asks: where the host starts, anything done first, then one action — or, for a case
 * about what the host reads out of its world, no action at all.
 */
export interface ContractCaseInput extends Partial<ContractCall> {
  id: string;
  world: ContractWorld;
  /** The address the host opens on. */
  address: string;
  /** Addresses visited before it, oldest first, so Back has somewhere to go. */
  history?: string[];
  /** Actions taken before the state is first read, to reach the state the case starts from. */
  setup?: ContractCall[];
  /** The members whose values the case records, before and after. */
  observe: string[];
  /**
   * `held`: from the action on, the backend answers no read of records until the host has settled,
   * and the case records what the members whose own changes are `held` read meanwhile (`during`).
   */
  backend?: 'held';
  /**
   * Somebody else's write, after the setup. Only members whose peers' changes are `live` are read
   * before the action; the action is the visit that brings the rest up to date.
   */
  peer?: ContractPeerCall;
}

/** What a host produced for a case: what it read, or what an action changed. */
export type ContractOutcome =
  | { state: Record<string, unknown> }
  | {
      before: Record<string, unknown>;
      /** With a held backend: what the members the person's own change reaches at once read meanwhile. */
      during?: Record<string, unknown>;
      after: Record<string, unknown>;
      /** What a contract action answered, where it answered anything. */
      answer?: unknown;
      /** Per contract, the events the action caused, in the order the contract lists them. */
      events: Record<string, string[]>;
    };

/**
 * The record types a world names, as the file carries them: each property's type and the default a
 * record reads back with when it has no value. Enough to make the records a world lists, which is
 * all a case needs of them.
 */
export function worldEntities(names: readonly string[]): Record<string, { properties: Record<string, unknown> }> {
  return Object.fromEntries(
    names.map((name) => {
      const schema = CORE_MANIFEST.entities[name];
      if (!schema) throw new Error(`A world holds a "${name}", which WE's core manifest does not declare`);
      const properties = Object.fromEntries(
        Object.keys(schema.properties)
          .sort()
          .map((key) => {
            const { type, default: fallback } = schema.properties[key];
            return [key, { type, ...(fallback !== undefined ? { default: fallback } : {}) }];
          }),
      );
      return [name, { properties }];
    }),
  );
}

/** Every state member of every contract, with the contract and events naming it. */
const STATE_MEMBERS = HOST_CONTRACTS.flatMap((contract) =>
  contract.members.filter((member) => member.kind === 'state').map((member) => member.path),
);
// Each state member's read status is observable beside it (`recordTypes.declaredStatus`).
const STATE_SET = new Set([...STATE_MEMBERS, ...STATE_MEMBERS.map(statusName)]);
/** How fresh each state member says it is, where it says. */
const FRESHNESS = new Map(
  HOST_CONTRACTS.flatMap((contract) =>
    contract.members.flatMap((member) => (member.freshness ? [[member.path, member.freshness] as const] : [])),
  ),
);
/** A member that is told of somebody else's change with nobody here doing anything. */
const peersLive = (path: string) => FRESHNESS.get(path)?.peers === 'live';
/** A member that reads this person's own change before the backend has answered anything. */
const ownHeld = (path: string) => FRESHNESS.get(path)?.own === 'held';
const ACTION_SET = new Set(
  HOST_CONTRACTS.flatMap((p) => p.members.filter((m) => m.kind === 'action').map((m) => m.path)),
);

// ── Values as the file holds them ────────────────────────────────────────────

/** A stored image, whatever the host made of it, as the file shows it. */
const IMAGE = { $image: true };

/**
 * A value made plain: keys in code-point order, the backend's own write stamps left out (each backend
 * stamps its own), and a stored image shown as {@link IMAGE}, since its bytes are what this host's
 * encoder made of the picture.
 */
function plain(value: unknown): unknown {
  if (typeof value === 'string') return value.startsWith('data:image/') ? IMAGE : value;
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      if (key === 'createdAt' || key === 'updatedAt' || key.startsWith('__')) continue;
      const v = plain((value as Record<string, unknown>)[key]);
      if (v !== undefined) out[key] = v;
    }
    return out;
  }
  return value;
}

/**
 * A template or theme the host brought itself, as the file shows it. Which ones a host brings, what
 * it calls them and the ids it gives them are its own, so no world can name them for every host.
 */
const HOST = { $host: true };

/**
 * The ids the case's world made — its records' ids, and the ids its templates give themselves. A
 * template or theme with any other id is one the host brought.
 */
let worldMade = new Set<string>();

/** The kinds of record the case's world defined, whose displays a case reads beside a task's. */
let worldModels = new Set<string>();

/** The workflows the case's world wrote. Any other is one the host keeps under a name of its own. */
let worldWorkflows = new Set<string>();

function madeBy(world: ContractWorld): Set<string> {
  const made = new Set<string>();
  for (const record of [...(world.own ?? []), ...(world.spaces ?? []).flatMap((s) => s.records ?? [])]) {
    made.add(record.id);
    const at = record.fields.lastReadAt;
    if (typeof at === 'string') made.add(at);
    const schema = record.entity === 'Template' ? record.fields.schema : undefined;
    if (typeof schema === 'string') {
      const id = (JSON.parse(schema) as { id?: unknown }).id;
      if (typeof id === 'string') made.add(id);
    }
  }
  return made;
}

/** A switcher row's id is WE's key for the row; what it names is the template, by its own id. */
const SWITCHER_PREFIX = 'space::';
const switched = (id: unknown) =>
  typeof id === 'string' && id.startsWith(SWITCHER_PREFIX) ? id.slice(SWITCHER_PREFIX.length) : id;
const named = (id: unknown) => (typeof id === 'string' && worldMade.has(id) ? id : HOST);

/**
 * A moment the host stamped as an action ran — when a node was read — rather than one the world wrote.
 * Every run stamps its own, so the file says only that there is one.
 */
const STAMP = { $stamp: true };

/**
 * A workflow the host keeps under a name of its own choosing. Which name is the host's; that there is
 * one, and that a template passes it back, is the contract.
 */
const WORKFLOW = { $workflow: true };
const stamped = (at: unknown) => (typeof at === 'string' && !worldMade.has(at) ? STAMP : at);
/** A workflow's name as the file shows it: the world's as written, the host's own as {@link WORKFLOW}. */
const flowName = (name: unknown) => (typeof name === 'string' && worldWorkflows.has(name) ? name : WORKFLOW);
/** A workflow-keyed map with the host's own workflow under one key, as the file shows it. */
const byFlow = (value: unknown, each: (entry: unknown) => unknown): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries((value ?? {}) as Record<string, unknown>).map(([name, entry]) => [
      worldWorkflows.has(name) ? name : '$workflow',
      each(entry),
    ]),
  );
/** A move waiting on a record, as a run reports it: where to, who asked, and who voted otherwise. */
const PROPOSAL_KEYS = ['to', 'approvers', 'rejecters', 'abstainers', 'note'] as const;
/** A move waiting on a record, as a record's own view of it reads. */
const ASK_KEYS = ['to', 'approvers', 'rejecters', 'needs', 'note', 'mine'] as const;

const pick = (value: unknown, keys: readonly string[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  if (!value || typeof value !== 'object') return out;
  for (const key of keys) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) out[key] = v;
  }
  return out;
};

const PEER_KEYS = ['did', 'name', 'avatar', 'tone', 'activities', 'availability'] as const;
// `atLabel` is the moment in the host's own words and language, so it is not compared.
const CLOCK_KEYS = [
  'at',
  'atIso',
  'from',
  'to',
  'progress',
  'playing',
  'speed',
  'loop',
  'canPlay',
  'viewFrom',
  'viewFromIso',
  'viewTo',
  'viewToIso',
] as const;
const SPACE_KEYS = [
  'id',
  'name',
  'description',
  'avatar',
  'coverImage',
  'defaultTemplateId',
  'defaultThemeId',
  'enabledModules',
  'enabledViews',
  'moduleSettings',
  'root',
] as const;
const SPACE_ROW_KEYS = [
  'id',
  'spaceId',
  'recordId',
  'name',
  'description',
  'avatar',
  'kind',
  'loading',
  'canAdminister',
  'discovery',
  'location',
  'defaultTemplateId',
  'defaultThemeId',
] as const;
const PROFILE_KEYS = [
  'did',
  'name',
  'firstName',
  'lastName',
  'handle',
  'bio',
  'avatar',
  'coverImage',
  'location',
] as const;

/**
 * Each member's value as the contract's shape describes it: the fields the shape names and no
 * others. A store row carries more than the contract promises, and what it does not promise is not
 * compared — another host's row need not have it.
 */
function projected(path: string, value: unknown): unknown {
  switch (path) {
    case 'presence.peers':
    case 'presence.online':
    case 'presence.onlineHere':
      return (value as Record<string, unknown>[]).map((peer) => ({
        ...pick(peer, PEER_KEYS),
        focus: { path: (peer.focus as { path?: string } | undefined)?.path ?? '' },
      }));
    case 'viewState.clocks':
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([name, view]) => [name, pick(view, CLOCK_KEYS)]),
      );
    case 'identity.readMarkers':
      return (value as Record<string, unknown>[]).map((row) => ({
        nodeId: row.nodeId,
        lastReadAt: stamped(row.lastReadAt),
      }));
    case 'navigation.viewNav':
      // A section's label and icon are the host's names for it; what the contract fixes is which
      // sections there are, in which order, and where each goes.
      return (value as Record<string, unknown>[]).map((row) => pick(row, ['id', 'segment', 'path']));
    case 'spaceSettings.currentSpace': {
      if (!value) return null;
      const space = pick(value, SPACE_KEYS);
      // What the host stored for an image is its own encoding of it; that one is set is the fact.
      for (const field of ['avatar', 'coverImage']) if (space[field]) space[field] = IMAGE;
      // The space's collection, by id, whether the read included it or not; none is left out.
      const root = typeof space.root === 'string' ? space.root : (space.root as { id?: string } | undefined)?.id;
      if (root) space.root = root;
      else delete space.root;
      return space;
    }
    case 'shell.spaces':
      /*
        Only the fields the row's shape names: a host's rows may carry more of its own. Except a way
        in — the contract says a row carries none, so any other field naming the space's address (an
        invite link, a guest link) is listed under `$links`, which a vector never holds.
      */
      return (value as Record<string, unknown>[]).map((row) => {
        const links = Object.keys(row).filter(
          (key) =>
            !(SPACE_ROW_KEYS as readonly string[]).includes(key) &&
            typeof row[key] === 'string' &&
            typeof row.spaceId === 'string' &&
            (row[key] as string).includes(row.spaceId),
        );
        const picked = pick(row, SPACE_ROW_KEYS);
        // What a host calls a space nobody has joined here, before its record is read, is its own.
        if (picked.kind === 'joinable') picked.name = HOST;
        return { ...picked, ...(links.length ? { $links: links } : {}) };
      });
    case 'identity.ownProfile':
      return value ? pick(value, PROFILE_KEYS) : null;
    case 'identity.mutedDids':
      // A set: which DIDs a muted person is listed under, not in what order the host found them.
      return [...(value as string[])].sort();
    case 'identity.profiles':
      return (value as Record<string, unknown>[])
        .map((profile) => pick(profile, PROFILE_KEYS))
        .sort((a, b) => (String(a.did) < String(b.did) ? -1 : 1));
    case 'spaceSettings.myModuleSettings':
      return (value as Record<string, unknown>[]).map((row) =>
        pick(row, ['group', 'key', 'type', 'value', 'source', 'set', 'locked', 'lockedBy']),
      );
    case 'appearance.switcherGroups':
      // A group's label is the host's words for it; its rows the world did not make are the host's own.
      return (value as { items: Record<string, unknown>[] }[]).map((group) => ({
        items: group.items
          .filter((item) => named(switched(item.id)) !== HOST)
          .map((item) => ({ ...pick(item, ['name', 'icon', 'editable', 'renders']), id: switched(item.id) })),
      }));
    case 'appearance.currentSwitcherId':
      return named(switched(value));
    case 'appearance.currentThemeId':
      return named(value);
    case 'appearance.templateOverrideOptions':
    case 'appearance.themeOverrideOptions':
      // The first two options are the host's: following the space and following one's own default.
      return (value as Record<string, unknown>[])
        .filter((option) => named(option.value) !== HOST)
        .map((option) => pick(option, ['label', 'value']));
    case 'appearance.builtInThemes':
    case 'appearance.installedThemes':
    case 'appearance.spaceThemes':
      return (value as Record<string, unknown>[])
        .filter((theme) => named(theme.id) !== HOST)
        .map((theme) => pick(theme, ['id', 'name']));
    case 'vocabulary.taskFlow':
      return typeof value === 'string' && value ? WORKFLOW : null;
    /*
      A workflow's label, and a step's, are the host's words for its name; when something happened is
      the backend's stamp. What the contract fixes is which workflows there are, where each record
      stands, what is waiting on it and who asked.
    */
    case 'workflows.list':
      return (value as Record<string, unknown>[]).map((row) => ({
        ...pick(row, ['editable', 'records', 'running', 'archived', 'entities', 'moves']),
        name: flowName(row.name),
        steps: (row.steps as Record<string, unknown>[]).map((step) => pick(step, ['name', 'final'])),
      }));
    case 'workflows.runs':
      return byFlow(value, (items) =>
        (items as Record<string, unknown>[]).map((item) => ({
          ...pick(item, ['record', 'state', 'stalled']),
          waiting: (item.waiting as Record<string, unknown>[]).map((ask) => pick(ask, PROPOSAL_KEYS)),
        })),
      );
    case 'workflows.byRecord':
      return Object.fromEntries(
        Object.entries(value as Record<string, Record<string, unknown>[]>).map(([record, chips]) => [
          record,
          chips
            .map((chip) => ({
              ...pick(chip, ['state', 'waiting', 'stalled']),
              workflow: flowName(chip.workflow),
              next: (chip.next as Record<string, unknown>[]).map((to) => to.name),
              asks: (chip.asks as Record<string, unknown>[]).map((ask) => pick(ask, ASK_KEYS)),
            }))
            .sort((a, b) => (JSON.stringify(a.workflow) < JSON.stringify(b.workflow) ? -1 : 1)),
        ]),
      );
    case 'workflows.details':
      return byFlow(value, (detail) => {
        const d = detail as Record<string, unknown>;
        return {
          ...pick(d, ['editable', 'archived', 'entities', 'rule', 'recordsStatus']),
          definition: pick(d.definition, ['states', 'transitions', 'entities']),
          steps: (d.steps as Record<string, unknown>[]).map((step) =>
            pick(step, ['name', 'final', 'approvals', 'approverKind']),
          ),
          transitions: (d.transitions as Record<string, unknown>[]).map((move) => pick(move, ['from', 'to'])),
          records: (d.records as Record<string, unknown>[]).map((row) => ({
            ...pick(row, ['record', 'state', 'stalled']),
            walk: (row.walk as Record<string, unknown>[]).map((step) => pick(step, ['name', 'at'])),
            next: (row.next as Record<string, unknown>[]).map((to) => to.name),
            waiting: (row.waiting as Record<string, unknown>[]).map((ask) => pick(ask, ASK_KEYS)),
          })),
        };
      });
    case 'workflows.moves':
      return byFlow(value, (records) =>
        Object.fromEntries(
          Object.entries(records as Record<string, Record<string, unknown>[]>).map(([record, moves]) => [
            record,
            moves.map((move) => pick(move, ['from', 'to', 'approvers', 'evidence', 'note'])),
          ]),
        ),
      );
    case 'recordTypes.displays':
      /*
        How the built-in kinds are drawn is the record catalog's to pin, in its own vectors. A case
        reads the kinds its world defined, and a task's, whose status draws from the community's
        states: which properties play which part, and what each field offers.
      */
      return Object.fromEntries(
        Object.entries(value as Record<string, Record<string, unknown>>)
          .filter(([name]) => name === 'TaskBlock' || worldModels.has(name))
          .map(([name, display]) => [
            name,
            {
              ...pick(display, ['entity', 'title', 'summary', 'media']),
              fields: (display.fields as Record<string, unknown>[]).map((field) =>
                pick(field, ['name', 'role', 'options', 'vocabulary']),
              ),
            },
          ]),
      );
    case 'recordTypes.kinds':
      return (value as Record<string, unknown>[]).map((row) => pick(row, ['value', 'group']));
    case 'recordTypes.creatable':
      return (value as Record<string, unknown>[]).map((row) => pick(row, ['value', 'group', 'via']));
    case 'recordTypes.declared':
      return (value as Record<string, unknown>[]).map((row) => pick(row, ['name', 'source', 'plumbing']));
    case 'recordTypes.spaceDefined':
      // A model's id is the backend's to mint; a case that needs one reads it (see `decodeArg`).
      return (value as Record<string, unknown>[]).map((row) =>
        pick(row, ['name', 'icon', 'description', 'version', 'problems']),
      );
    case 'spaceSettings.policy':
      // Each rule in the host's words is the host's; the rules themselves are the contract.
      return pick(value, ['loaded', 'preset', 'format', 'permissions', 'frozen', 'me', 'roles']);
    case 'appearance.brand':
      /*
        Which app is in use, and so what it is called and how it draws itself, is the deployment's: no
        world names one. What the contract fixes is what a brand holds, each field and its kind.
      */
      return Object.fromEntries(
        ['about', 'aboutPage', 'active', 'mark', 'name', 'wordmark', 'words'].map((key) => [
          key,
          typeof (value as Record<string, unknown>)[key],
        ]),
      );
    case 'viewState.panelInstances':
      // An instance's id is the host's to mint; a case that needs one reads it (see `decodeArg`).
      return (value as Record<string, unknown>[]).map((instance) => pick(instance, ['panel', 'inputs', 'title']));
    default:
      return value;
  }
}

/**
 * An argument as the store takes it. Two kinds are not plain JSON: a file (`{ $file }`), which
 * becomes a File, and a value read from the host's own state (`{ $read: [member, ...path] }`), for an
 * argument only the host can know — the id it gave a panel instance it opened.
 */
function decodeArg(host: Host, value: unknown): unknown {
  if (value && typeof value === 'object' && '$read' in value) {
    const [member, ...path] = (value as { $read: [string, ...(string | number)[]] }).$read;
    return path.reduce<unknown>(
      (at, key) => (at as Record<string | number, unknown> | undefined)?.[key],
      host.untrack(() => read(host.bag, member, host.chromeBag)),
    );
  }
  if (value && typeof value === 'object' && '$file' in value) {
    const { name, type, base64 } = (value as { $file: { name: string; type: string; base64: string } }).$file;
    return new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type });
  }
  return value;
}

// ── The host ─────────────────────────────────────────────────────────────────

type Stores = Record<string, Record<string, unknown>>;

/**
 * The composed stores, the bag a space template renders against over them, and the engine they run
 * on. Every contract member is read and called through the bag, under the name a template writes, so
 * a vector pins what a template sees — a member the bag left out, or put under another name, fails
 * as surely as one that behaves wrongly.
 */
export interface Host {
  stores: Stores;
  bag: Stores;
  /**
   * The bag the host's own chrome renders against, which a case's declared operations are called
   * through: what a case shows is what the operation does, and who may call it is the operation's
   * own grant, not a contract's. A space's settings page renames the space, and a space template
   * cannot.
   */
  chromeBag: Stores;
  untrack: ReactivityPort['untrack'];
}

function read(bag: Stores, path: string, chrome?: Stores): unknown {
  const [namespace, member] = path.split('.');
  /*
    A member a space template is not granted — the person's list of spaces, `spaces` — is read as the
    app's own chrome reads it: what the contract fixes is the value, and who may read it is its group.
  */
  const value = bag[namespace]?.[member] ?? chrome?.[namespace]?.[member];
  if (value === undefined) throw new Error(`${path} is not a member this host provides`);
  return typeof value === 'function' ? (value as () => unknown)() : value;
}

const snapshot = (host: Host, path: string): string =>
  JSON.stringify(
    plain(
      projected(
        path,
        host.untrack(() => read(host.bag, path, host.chromeBag)),
      ),
    ),
  );

/*
  The `crypto.subtle` calls not answered yet. Node answers them from its thread pool, which the fake
  clock does not drive, and the operations call `digest` for the ids they make: on a busy machine an
  answer can come after any number of fake milliseconds. Counted here so `tick` can wait for them.
*/
const subtleCalls = new Set<Promise<unknown>>();
const subtle = globalThis.crypto.subtle as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
for (const name of ['digest', 'sign', 'verify', 'generateKey', 'importKey', 'exportKey']) {
  const original = subtle[name].bind(globalThis.crypto.subtle);
  subtle[name] = (...args) => {
    const call = original(...args);
    subtleCalls.add(call);
    call.then(
      () => subtleCalls.delete(call),
      () => subtleCalls.delete(call),
    );
    return call;
  };
}

/** Let `ms` pass. On the fake clock, first wait for the `crypto.subtle` calls still out. */
const tick = async (ms: number): Promise<unknown> => {
  if (!vi.isFakeTimers()) return new Promise((resolve) => setTimeout(resolve, ms));
  while (subtleCalls.size) await Promise.allSettled([...subtleCalls]);
  return vi.advanceTimersByTimeAsync(ms);
};

/**
 * Wait until nothing any contract reads has changed for a while: the host has finished answering.
 * A store's write lands on its own time — a backend round trip, a live query pushing — so there is
 * no promise to wait on that means "done", only the state staying where it is. A case runs on
 * Vitest's fake clock (`runContractCase`), so the quiet window is clock time, not real waiting.
 */
async function settle(host: Host, quietMs = 400, ceilingMs = 8000): Promise<void> {
  let last = STATE_MEMBERS.map((path) => snapshot(host, path)).join('\n');
  let quietSince = Date.now();
  const started = Date.now();
  while (Date.now() - quietSince < quietMs) {
    if (Date.now() - started > ceilingMs) return;
    await tick(25);
    const now = STATE_MEMBERS.map((path) => snapshot(host, path)).join('\n');
    if (now !== last) {
      last = now;
      quietSince = Date.now();
    }
  }
}

/**
 * What a host runs the stores on for one case: everything `composeStores` takes but the backend,
 * on a platform already holding the case's history, and how to put the environment back after.
 */
export interface ContractHostEnvironment extends Omit<StoreCompositionDeps, 'backend'> {
  firstScreen: FirstScreen;
  close(): void;
}

/** A way of hosting the stores: Solid in a browser, or no framework and no DOM. */
export interface ContractHostKit {
  /** The environment for a case whose history is `entries`, the last being where it opens. */
  open(entries: readonly string[]): ContractHostEnvironment;
}

/** The deployment's platform answers the stores read beyond the port. */
export const asAdapter = <T extends object>(platform: T): PlatformAdapter =>
  ({ ...platform, isDesktop: false, isDevelopment: true }) as unknown as PlatformAdapter;

/**
 * The stores on the test port and the test platform: no framework, no DOM, no window. Toasts are
 * dropped — no contract member reads them.
 *
 * Time does not pass in a case, so a playing clock is read before it has moved: the app's clocks
 * play on the platform's frames, and nothing here runs the test platform's.
 */
export const neutralContractHost: ContractHostKit = {
  open(entries) {
    const reactivity = createTestReactivity();
    const [first, ...rest] = entries;
    const platform = createTestPlatform({ url: first });
    for (const entry of rest) platform.history.push(entry);
    const ignore = () => {};
    return {
      reactivity,
      platform: asAdapter(platform),
      toasts: { info: ignore, success: ignore, warning: ignore, error: ignore },
      firstScreen: createFirstScreen({ signal: reactivity.signal }),
      credential: createCredential(reactivity),
      liveTemplates: plainLiveTemplates(reactivity),
      layoutHost: { chromeCovered: () => false },
      spaceHost: { signalOrder: createSignalOrder(reactivity) },
      close: () => {},
    };
  },
};

/**
 * Who the backend says is writing: the viewing person, except while a case's peer acts. The
 * in-memory backend stamps each write's author from it.
 */
let actingAs: string | undefined;

/**
 * The app's pages as the host keeps them: each a template in the person's library that the app's
 * bundle brought, which is how WE finds an app's page by its id.
 */
function appPages(world: ContractWorld): WorldRecord[] {
  return (world.app?.pages ?? []).map((id) => ({
    entity: 'Template',
    id: `urn:example:page-${id}`,
    fields: {
      name: id,
      schema: JSON.stringify({
        schemaVersion: 1,
        id,
        type: 'Column',
        meta: { name: id, description: 'A page of the app', icon: 'file', role: 'page' },
        source: { bundle: 'app', version: '1', piece: 'page' },
        children: [],
      }),
    },
  }));
}

/** Write the world into a fresh in-memory backend. */
export async function backendFor(world: ContractWorld) {
  const spaces = world.spaces ?? [];
  const ports = createInMemoryBackendPorts(
    { selfId: () => actingAs ?? world.me },
    {
      agent: { id: world.me, unlocked: true },
      datasets: [
        // The viewing person's own dataset, which the host keeps their own records in.
        { id: 'own', name: 'we-root' },
        ...spaces.map((space) => ({
          id: space.id,
          name: space.name,
          ...(space.shared ? { sharedUri: `inmemory://${space.id}` } : {}),
        })),
      ],
      profiles: (world.profiles ?? []).map((p) => ({
        did: p.did,
        firstName: p.firstName ?? '',
        lastName: p.lastName ?? '',
        handle: p.handle ?? '',
        bio: p.bio ?? '',
      })),
      presence: (world.peers ?? []).map((peer) => ({
        did: peer.did,
        availability: peer.availability,
        focus: { datasetUri: `inmemory://${peer.focus.space}`, path: peer.focus.path },
        activities: (peer.activities ?? []) as never,
      })),
    },
  );
  const members = new Map(spaces.map((space) => [space.id, space.members ?? []]));
  ports.lifecycle.members = (id: string) => Promise.resolve(members.get(id) ?? []);

  const write = async (datasetId: string, records: readonly WorldRecord[], space?: WorldSpace) => {
    const handle = (await ports.lifecycle.get(datasetId))!.handle;
    await ports.schemas.installSpace(handle, []);
    for (const record of records) {
      // A Space record is linked to the space it describes the way this host links them: by the
      // dataset's id, and for a shared space by its shared id too.
      const link =
        record.entity === 'Space' && space ? { uuid: space.id, ...(space.shared ? { url: space.id } : {}) } : {};
      actingAs = record.author;
      try {
        await getEntity(record.entity).create(
          handle,
          { ...record.fields, ...link } as never,
          { id: record.id } as never,
        );
      } finally {
        actingAs = undefined;
      }
    }
    for (const record of records) {
      for (const [relation, ids] of Object.entries(record.relations ?? {})) {
        await (
          getEntity(record.entity) as unknown as {
            setRelation(h: unknown, id: string, r: string, ids: string[]): Promise<void>;
          }
        ).setRelation(handle, record.id, relation, ids);
      }
    }
  };
  // The person's order of their spaces is kept in their own settings, which the host reads it from.
  const order: WorldRecord[] = world.order
    ? [
        {
          entity: 'AgentSettings',
          id: 'urn:example:settings',
          fields: { currentTemplateId: 'default', datasetOrder: world.order },
        },
      ]
    : [];
  await write('own', [...(world.own ?? []), ...appPages(world), ...order]);
  for (const space of spaces) await write(space.id, space.records ?? [], space);
  if (world.persons) {
    const persons = world.persons;
    const personOf = (did: string) => persons[did] ?? did;
    const myPerson = personOf(world.me);
    const myDevices = Object.keys(persons).filter((did) => persons[did] === myPerson);
    ports.persons = { personOf: (did) => Promise.resolve(did ? personOf(did) : null) };
    ports.identity = {
      ...ports.identity,
      status: () => Promise.resolve({ did: myPerson }),
      devices: () =>
        Promise.resolve(
          myDevices.map((author, at) => ({
            keyId: `k${at}`,
            sign: author,
            author,
            thisDevice: author === world.me,
            addedSeq: at,
            unlinkedSeq: null,
            revokedSeq: null,
          })),
        ),
    } as never;
  }
  // A space's workflows and the records going through them, each ask made by whoever the world says.
  for (const space of spaces) {
    if (!space.workflows?.length) continue;
    const handle = (await ports.lifecycle.get(space.id))!.handle;
    for (const { definition, runs } of space.workflows) {
      await ports.workflows!.install(handle, definition as never);
      for (const run of runs ?? []) {
        await ports.workflows!.start(handle, definition.name, run.record);
        for (const ask of run.asks ?? []) {
          actingAs = ask.as;
          try {
            await ports.workflows!.move(handle, definition.name, run.record, ask.to);
          } finally {
            actingAs = undefined;
          }
        }
      }
    }
  }
  // A space's own models, kept the way this backend keeps them.
  for (const space of spaces) {
    if (!space.models?.length) continue;
    const handle = (await ports.lifecycle.get(space.id))!.handle;
    for (const model of space.models) {
      await ports.schemas.shapes!.save(handle, {
        name: model.name,
        description: model.description ?? '',
        icon: model.icon ?? '',
        shapeId: '',
        version: 1,
        forkedFrom: '',
        manifest: model.manifest as never,
      });
    }
  }
  return ports;
}

/** Compose every store on `ports`, as the app does, inside a root of the environment's engine. */
export function compose(
  env: ContractHostEnvironment,
  ports: ReturnType<typeof createInMemoryBackendPorts>,
  prompts?: ContractWorld['prompts'],
): { host: Host; dispose: () => void } {
  const { reactivity, platform } = env;
  let stores!: Stores;
  let bag!: Stores;
  let chromeBag!: Stores;
  let stopListening = () => {};
  const disposeRoot = reactivity.root(() => {
    const backend = { initialize: () => Promise.resolve({ client: {}, ports }) } as never;
    const registry = composeStores({ ...env, backend });
    const { routeStore } = registry;
    const report = () => routeStore.setCurrentPath(platform.location().pathname, platform.location().search);
    routeStore.setNavigateFunction((to, options) => {
      if (to === -1) return platform.history.back();
      if (typeof to === 'number') throw new Error(`The vector host goes back one entry at a time, not ${to}`);
      if (options?.replace) platform.history.replace(to);
      else platform.history.push(to);
      report();
    });
    stopListening = platform.listen('popstate', report);
    report();
    stores = registry as unknown as Stores;
    /*
      Declared operations, run as the app's template host runs them (`TemplateProvider`'s operation
      host): as the person signed in, in the dataset the call names the way `record.create` names one
      (`weApp.spaces.rootDataset`) or else the space on screen, through the composition's one runner,
      so they are drawn before they land as every caller's are.
    */
    const ops: OperationHost = {
      run: (name, params, options) => {
        const invoker = registry.sessionStore.me()?.did;
        const member = DATASET_NAMES.get(options?.dataset ?? '');
        const accessor = member ? (registry.datasetStore as unknown as Record<string, unknown>)[member] : undefined;
        const named =
          typeof accessor === 'function' ? (accessor as () => { handle?: unknown } | null)()?.handle : undefined;
        if (options?.dataset && !named)
          throw new Error(`${name}: "${options.dataset}" names no dataset this host holds`);
        const dataset = named ?? registry.datasetStore.currentDataset()?.handle;
        if (!invoker || !dataset) throw new Error(`${name} has nobody signed in, or no space to run in`);
        const recordUndo = registry.historyStore.recorder(options?.history, { dataset }, name);
        return registry.operations.invoke(name, params, { dataset, ...(recordUndo ? { recordUndo } : {}) });
      },
    };
    const withOps = { ...registry, ops } as unknown as Stores;
    /*
      No gesture gate: a case's action stands for the press that would have called it. The host's
      prompt before a join is answered as the world says the person answers it; a case raising one
      without saying how fails, rather than taking an answer nobody gave.
    */
    const answer = (): Promise<boolean> =>
      prompts
        ? Promise.resolve(prompts === 'accept')
        : Promise.reject(new Error('the host asked the person, and the world says nothing of how they answer'));
    /*
      Both bags record and read undo as the template on screen: a case's operation is called through
      the chrome bag (below), and what it remembers is read through the space bag.
    */
    const owner = () => `template:${registry.templateStore.currentSwitcherId()}`;
    bag = buildTemplateBag(withOps, { grants: SPACE_TIER, onJoin: answer, owner }) as Stores;
    chromeBag = buildTemplateBag(withOps, { grants: CHROME_TIER, owner }) as Stores;
  });
  return {
    host: { stores, bag, chromeBag, untrack: reactivity.untrack },
    dispose: () => {
      stopListening();
      disposeRoot();
    },
  };
}

/**
 * The actions whose answer is part of their contract, so a case records it. Others may answer
 * something of the host's own — an instance id it minted, a picture as it encoded it — which a
 * template reads back through the contract's state instead.
 */
const ANSWERING = new Set(['workflows.move', 'workflows.reject', 'workflows.abstain', 'session.submitSignIn']);

/** A declared operation, named as a template invokes it. */
const isOperation = (action: string) => /^ops\.[^.]+\.[^.]+$/.test(action);

async function call(host: Host, { action, args }: ContractCall): Promise<unknown> {
  if (!ACTION_SET.has(action) && !isOperation(action))
    throw new Error(`${action} is neither an action of any contract nor a declared operation`);
  /*
    A contract action a space template is not granted — this person's own profile, which only the
    app's own chrome may change — is called as that chrome calls it. What the contract fixes is what
    the action does; who may call it is its group's to say.
  */
  const at = (bag: Stores) =>
    action.split('.').reduce<unknown>((into, key) => (into as Record<string, unknown> | undefined)?.[key], bag);
  const fn = isOperation(action) ? at(host.chromeBag) : (at(host.bag) ?? at(host.chromeBag));
  if (typeof fn !== 'function') throw new Error(`${action} is not an action this host provides`);
  return await (fn as (...a: unknown[]) => unknown)(...args.map((arg) => decodeArg(host, arg)));
}

/** Somebody else's write: the operation run as them, in their space's dataset, past the host. */
async function peerActs(ports: Awaited<ReturnType<typeof backendFor>>, peer: ContractPeerCall): Promise<void> {
  if (!isOperation(peer.action)) throw new Error(`A peer acts by a declared operation, not ${peer.action}`);
  const dataset = (await ports.lifecycle.get(peer.space))?.handle;
  if (!dataset) throw new Error(`A peer acts in "${peer.space}", which the world does not hold`);
  actingAs = peer.as;
  try {
    await runOperation(peer.action.slice('ops.'.length), (peer.args[0] ?? {}) as Record<string, unknown>, {
      dataset,
      invoker: peer.as,
    });
  } finally {
    actingAs = undefined;
  }
}

/**
 * Wait for the peers the world puts in the space on screen to have said they are there. A peer's
 * presence arrives on its own heartbeat, after the host starts listening, so without this a case
 * would read the roster at whatever moment the first beat happened to land.
 */
async function peersArrived(host: Host, input: ContractCaseInput): Promise<void> {
  const here = (read(host.bag, 'navigation.spacePath') as string).split('/')[2];
  const expected = (input.world.peers ?? []).filter((peer) => peer.focus.space === here).map((peer) => peer.did);
  const started = Date.now();
  while (Date.now() - started < 4000) {
    const seen = (host.untrack(() => read(host.bag, 'presence.peers')) as { did: string }[]).map((peer) => peer.did);
    if (expected.every((did) => seen.includes(did))) return;
    await tick(50);
  }
  throw new Error(`${input.id}: the world's peers never arrived`);
}

/** Run one case: build its world, open the host where it says, act, and report what changed. */
export async function runContractCase(input: ContractCaseInput, kit: ContractHostKit): Promise<ContractOutcome> {
  // The stores' timers (coalescing, quiet windows, heartbeats) and every wait here run on a fake
  // clock that `tick` moves on: a case takes the time its work takes, not the time its timers name.
  // Only these: with Vitest's whole default set, the cases that decode a picture never finish it.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  try {
    return await runCase(input, kit);
  } finally {
    vi.useRealTimers();
  }
}

async function runCase(input: ContractCaseInput, kit: ContractHostKit): Promise<ContractOutcome> {
  for (const path of input.observe) {
    if (!STATE_SET.has(path)) throw new Error(`${input.id}: ${path} is not a state member of any contract`);
  }
  worldMade = madeBy(input.world);
  worldModels = new Set((input.world.spaces ?? []).flatMap((space) => (space.models ?? []).map((m) => m.name)));
  worldWorkflows = new Set([
    ...(input.world.spaces ?? []).flatMap((space) => (space.workflows ?? []).map((w) => w.definition.name)),
    // A workflow the case itself saves is the world's too, by the name the case gave it.
    ...[...(input.setup ?? []), ...(input.action ? [{ action: input.action, args: input.args ?? [] }] : [])]
      .filter((step) => step.action === 'workflows.save')
      .map((step) => (step.args[0] as { name?: string } | undefined)?.name ?? ''),
  ]);
  // WE's own app, which draws no space its own way: every space then opens with the template it names.
  provideSeed({
    ...SEED,
    // WE's own app offers the assistant too, where the build's first app (Coasys's) declines it.
    ...(input.world.followSpaceTemplates || input.world.app?.offersAssistant
      ? { host: { ui: { app: DEFAULT_APP_ID } } }
      : {}),
    ...(input.world.globalSpace ? { globalSpaceUrl: `inmemory://${input.world.globalSpace}` } : {}),
  } as never);
  setTemplatePanels(input.world.panels as never, input.world.panels ? `vectors:${input.id}` : '');
  const env = kit.open([...(input.history ?? []), input.address]);
  // On the case's engine, so a panel opened from a launcher is told of as any state is.
  const registered = (input.world.modules ?? []).map((module) => {
    moduleRegistry.register(
      {
        manifest: { id: module.id, name: module.name, scope: 'agent' },
        contributes: {
          ...(module.settings ? { settings: module.settings } : {}),
          ...(module.panels ? { panels: module.panels.map((panel) => ({ ...panel, node: { type: 'span' } })) } : {}),
          ...(module.launchers
            ? { launchers: module.launchers.map((launcher) => ({ ...launcher, action: launcher.key })) }
            : {}),
        },
      } as never,
      { backend: 'inmemory', framework: 'solid' },
      { signal: env.reactivity.signal } as never,
    );
    return module.id;
  });

  const ports = await backendFor(input.world);
  let release: (() => void) | undefined;
  const { host, dispose } = compose(env, ports, input.world.prompts);
  try {
    const session = host.stores.sessionStore as { bootState: () => string };
    const started = Date.now();
    while (session.bootState() !== 'ready') {
      if (Date.now() - started > 8000) throw new Error(`${input.id}: the host never finished booting`);
      await tick(20);
    }
    env.firstScreen.answered();
    env.firstScreen.drawn();
    await settle(host);
    await peersArrived(host, input);
    await settle(host);
    for (const step of input.setup ?? []) {
      await call(host, step);
      await settle(host);
    }
    if (input.peer) {
      await peerActs(ports, input.peer);
      await settle(host);
    }

    const observed = (keep: (path: string) => boolean = () => true) =>
      Object.fromEntries(input.observe.filter(keep).map((path) => [path, JSON.parse(snapshot(host, path)) as unknown]));
    // After somebody else's write, a member that is not told of it may read it already or not yet.
    const before = observed(input.peer ? peersLive : undefined);
    if (!input.action) return { state: before };

    /*
      Which members told their readers they changed. Each member is watched the way a template
      reads it, through the reactive graph: a value that moved without anybody being told is a value
      no template redraws for, so it is not an event, however different it reads afterwards.
    */
    const changed = new Set<string>();
    const stopWatching = env.reactivity.root(() => {
      for (const path of STATE_MEMBERS) {
        let last = snapshot(host, path);
        env.reactivity.effect(() => {
          const now = JSON.stringify(plain(projected(path, read(host.bag, path, host.chromeBag))));
          if (now !== last) changed.add(path);
          last = now;
        });
      }
    });
    let during: Record<string, unknown> | undefined;
    let answered: unknown;
    try {
      const action = { action: input.action, args: input.args ?? [] };
      if (input.backend === 'held') {
        /*
          Nothing the backend holds is read from here until the host has done what it can without
          it: what the members read then is what the host drew from what it already held.
        */
        release = ports.holdReads();
        const acting = call(host, action);
        acting.catch(() => undefined);
        await settle(host);
        during = observed(ownHeld);
        release();
        release = undefined;
        answered = await acting;
      } else {
        /*
          An action that waits on a timer (a zoom before the address changes) never answers on the
          fake clock unless the clock runs while it is out, so let it, up to a few seconds.
        */
        const acting = call(host, action);
        let done = false;
        const finished = acting.then(
          () => (done = true),
          () => (done = true),
        );
        await Promise.race([finished, tick(0)]);
        for (let waited = 0; !done && waited < 5000; waited += 25) await tick(25);
        answered = await acting;
      }
      await settle(host);
    } finally {
      stopWatching();
    }
    const after = observed();

    const events: Record<string, string[]> = {};
    for (const contract of HOST_CONTRACTS) {
      const fired = contract.events.filter(
        (event) =>
          event.changes.some((path) => changed.has(path)) &&
          // After somebody else's write, an event only members not told of it make may come or not.
          (!input.peer || event.changes.some((path) => peersLive(path) || !FRESHNESS.has(path))),
      );
      if (fired.length) events[contract.id] = fired.map((event) => event.name);
    }
    // What an action answered, where its contract says what it answers.
    const answer = answered !== undefined && ANSWERING.has(input.action) ? plain(answered) : undefined;
    return { before, ...(during ? { during } : {}), after, ...(answer !== undefined ? { answer } : {}), events };
  } finally {
    release?.();
    dispose();
    for (const id of registered) moduleRegistry.unregister(id);
    setTemplatePanels(undefined);
    provideSeed(SEED as never);
    env.close();
    await tick(50);
  }
}

/**
 * Every state member a space template can read, as it reads it, once a host over `world` has booted
 * at `address` and settled: by the name the template writes (`navigation.viewNav`,
 * `spaceStore.firstScreenOpen`), each as plain JSON. What a template can learn there and nothing else — for
 * a test asking whether something outside the space on screen shows through.
 */
export async function spaceTierReads(world: ContractWorld, address: string): Promise<Record<string, string>> {
  worldMade = madeBy(world);
  provideSeed({ ...SEED } as never);
  const env = neutralContractHost.open([address]);
  const ports = await backendFor(world);
  const { host, dispose } = compose(env, ports, world.prompts);
  try {
    const session = host.stores.sessionStore as { bootState: () => string };
    const started = Date.now();
    while (session.bootState() !== 'ready') {
      if (Date.now() - started > 8000) throw new Error('the host never finished booting');
      await tick(20);
    }
    env.firstScreen.answered();
    env.firstScreen.drawn();
    await settle(host);
    await tick(300);
    await settle(host);
    const out: Record<string, string> = {};
    host.untrack(() => {
      for (const [namespace, members] of Object.entries(host.bag)) {
        if (!members || typeof members !== 'object') continue;
        for (const [member, value] of Object.entries(members)) {
          if (typeof value !== 'function' || !(value as { [REACTIVE_ACCESSOR]?: boolean })[REACTIVE_ACCESSOR]) continue;
          try {
            // A record's write stamp is the backend's, and differs between any two runs.
            out[`${namespace}.${member}`] =
              JSON.stringify(plain((value as () => unknown)()), (key, v: unknown) =>
                key === 'timestamp' ? undefined : v,
              ) ?? 'undefined';
          } catch (error) {
            out[`${namespace}.${member}`] = `threw ${(error as Error).message}`;
          }
        }
      }
    });
    return out;
  } finally {
    dispose();
    env.close();
  }
}
