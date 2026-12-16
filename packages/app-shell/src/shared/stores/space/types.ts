import type { StarterChoice } from '@shared/bundles/bundleStarter';
import type { SpaceSyncOptions } from '@shared/spaceSync';
import type { ViewSetting } from '@shared/viewResolution';
import type { FileData, Space } from '@we/entities';
import type { LivePage as Page, LiveQuery } from '@we/query';
import type { ViewDraws } from '@we/schema-shared';

/**
 * The shapes `SpaceStore` speaks in, beside the store interface itself (which is in `../SpaceStore.ts`,
 * where the generated context reads every `*Store` interface from).
 */

/**
 * One row of the person's list of spaces — what the sidebar, the home page and Settings' list of spaces
 * all draw, and what `shell.spaces` is. Every joined dataset the agent can act on, space or not, in the
 * person's own order (the space order kernel, `kernels/spaceOrder.ts`), with a row for joining the
 * deployment's global space first while it is configured and not joined.
 *
 * Built over datasets rather than over `mySpaces` because a dataset that is *not* yet a WE space
 * still belongs in the list: a community synced in from another app is a thing you have joined and
 * can act on (by initializing it). A space you cannot see is a space you cannot leave.
 *
 * Shared and personal differ by exactly one field on the same model, which is a badge (`kind`), not
 * a heading — it is one list. How to reach a space from outside is not on the row: that is
 * `SpaceStore.spaceInvites`, which only WE's own chrome reads.
 */
export interface SpaceRow {
  /**
   * The dataset id — stable whether or not a Space record exists, so it keys navigation and settings,
   * and what a page keeps the row by while its fields change, so a settings screen drawn over the
   * list is not drawn again on every write. A row to join has no dataset, and is known by `spaceId`.
   */
  id: string;
  /** The id the space is reached at: its shared id, or the dataset's own for a personal space. */
  spaceId: string;
  /**
   * The id of the space's own Space record — what an operation on the space names it by — or `''`
   * for a dataset with no record (yet), and for a row to join.
   */
  recordId: string;
  name: string;
  description: string;
  avatar: string;
  /**
   * `personal` or `shared` for a WE space; `foreign` for a joined dataset with no WE Space record —
   * the "initialize" state — and for one whose record has not been read yet (see `loading`);
   * `joinable` for the deployment's global space, which the agent has not joined.
   */
  kind: 'personal' | 'shared' | 'foreign' | 'joinable';
  /**
   * This row's Space record has not been read yet, so `kind` does not know yet.
   *
   * True only for the first seconds of a boot: the space on screen is read before the app appears,
   * and the others after its first screen has drawn (see `startBoot` in `composeStores.ts`). A row that is loading is
   * not a dataset from another app, so a page must not say it is one.
   */
  loading: boolean;
  /**
   * Whether this agent may change what everyone here sees, or `null` while this space's rules have
   * not been read this session. See `PolicyStore.canAdministerSpace`.
   */
  canAdminister: boolean | null;
  /** `'listed'` or `'hidden'` — whether this space appears on the global discovery globe. */
  discovery: string;
  /**
   * Where this space says it is, hydrated, or null.
   *
   * On the row rather than read from `currentSpace` because the settings page edits whichever space
   * was clicked. `loadSpaces` includes the relation for the same reason.
   */
  location: { latitude?: number; longitude?: number; city?: string; country?: string; countryCode?: string } | null;
  /** What the community set, so a picker can label the "follow the space" option with it. */
  defaultTemplateId: string;
  defaultThemeId: string;
}

/**
 * What WE's own settings page draws for one held space beyond the contract's row: its modules and
 * sections with both layers' answers, whether the interface seen there has sections at all, and this
 * agent's template and theme overrides. Keyed by the row's id (`spaceStore.spaceFeatures`), apart
 * from the row, which carries exactly what `shell.spaces` says it does.
 */
export interface SpaceFeatures {
  /**
   * This space's module settings. Precomputed per space, because a store read resolves a literal path:
   * a settings page drawn for one row of a list cannot ask for "that row's space's" settings, so the
   * answer is put where the row's id reaches it.
   */
  modules: ModuleSetting[];
  /** This space's sections, with both layers' answers — the community's and this agent's. */
  views: ViewSetting[];
  /**
   * Whether the interface this agent sees here has sections at all.
   *
   * False for a shell with a route table of its own and no `$views` marker — a showcase template,
   * say. The settings page reads it so it can explain rather than offer switches nothing reads.
   */
  usesViews: boolean;
  /** This agent's override: FOLLOW_SPACE, AGENT_DEFAULT, or a concrete id. Private to this agent. */
  templateOverride: string;
  themeOverride: string;
}

/**
 * How a space is reached from outside, and how sharing it is going — `SpaceStore.spaceInvites`, by
 * dataset id. Off the rows of `SpaceStore.spaces` so that no app drawing a list of spaces is handed
 * the link into every one of them.
 */
export interface SpaceInvite {
  /**
   * A link that gets someone else into this space, or `''` when there is nothing to share.
   *
   * Empty for a personal space: it has no global id, so no link could reach it. On the web this is
   * an ordinary URL someone can click; anywhere else it is the backend's own URI for it, because a
   * desktop build has no origin worth putting in front of a path and no address bar to paste one
   * into. Both are accepted by `joinSpace`, so whichever a recipient has, it works.
   */
  shareLink: string;
  /**
   * A guest invite link that bypasses auth UI entirely.
   *
   * Empty when the session has no server URL (a local backend — unreachable from outside) or when
   * the space has no shared id. The link encodes both the space and the host, so a guest clicking
   * it connects to the right node and joins the right space with no choices to make.
   */
  guestLink: string;
  /**
   * Where sharing this space stands while it is not yet shared: `'sharing'` while the backend
   * publishes it, `'failed'` when that did not work (see `shareError`, and `shareSpace` to try
   * again), `''` otherwise. A shared space reads `''` and has a `shareLink`.
   *
   * Creating a shared space makes the local space first and shares it after, so a space can be in
   * use while this says `'sharing'`.
   */
  sharing: '' | 'sharing' | 'failed';
  /** Why the last attempt to share this space failed, or `''`. */
  shareError: string;
}

/**
 * What sharing a space was asked for: the backend's sharing option, the server it syncs through when
 * that option uses one, and the listing to write after.
 */
export interface ShareTask {
  sharing?: string;
  server?: string;
  /** Set when the space is listed in global discovery — the images and place to list it with. */
  listing?: SpaceSyncOptions;
}

/** Something a new space can start with, as a template reads it — a starter without its records. */
export type StarterOption = Omit<StarterChoice, 'starter'>;

export interface ModuleSetting {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** The community's decision for this space — shared with every member. */
  enabled: boolean;
  /** This agent's decision, everywhere. */
  installed: boolean;
  /** This agent's decision, here. Private. Positively phrased so a switch binds to it directly. */
  visible: boolean;
  /** All of the above agreeing — whether it actually renders here for this agent. */
  active: boolean;
}

/** A state this space's work can be in, as a screen reads it — one `TaskState` record. */
export interface TaskStateView {
  id: string;
  name: string;
  /** What `TaskBlock.status` holds. */
  slug: string;
  /** See `TaskState.semantic` — five values, sized by the questions answerable from outside a space. */
  semantic: 'open' | 'active' | 'blocked' | 'done' | 'cancelled';
  color: string;
  /** The community's own icon, empty where it has not chosen one. */
  icon: string;
  retired: boolean;
  /** How many distinct people must agree before a task enters this state. 1 is a plain drop. */
  approvals: number;
  /** The involvement kind whose holders' agreement counts, or empty for any member's. */
  approverKind: string;
  /**
   * What must be there before a task enters this state — see `TaskState.evidence`. `via` is the
   * relation the task holds them through, empty for anywhere. Said in words by `requirementLabel`.
   */
  evidence: {
    entity: string;
    where?: Record<string, string | number | boolean>;
    via: string;
    min: number;
  }[];
}

// Space.avatar/coverImage are typed as string (resolved data URI on read) but accept FileData on write.
// This input type reflects the actual write-path contract.
export type SpaceInput = Omit<Partial<Space>, 'avatar' | 'coverImage'> & {
  avatar?: FileData | string;
  coverImage?: FileData | string;
};

/** One button in the module rail. See `SpaceStore.moduleLaunchers`. */
export type LauncherRow = {
  id: string;
  icon: string;
  label: string;
  active: boolean;
  busy: boolean;
  concealed: boolean;
  /** What a press would begin, that a press on the person's behalf asks about first. See `ModuleLauncher.starts`. */
  starts?: string;
};

/**
 * A model's live query, as this store follows one. It opens on a page of rows and hands every change
 * whole — the records themselves, so a change is applied from what arrived rather than by asking the
 * backend the same question again. `snapshot.initial` tells the rows it opened on from a change.
 */
export type LiveRows<T> = LiveQuery<Page<T>>;

/** A view a slot can take, as a switcher or the space's settings list it. */
export interface ViewSlotOption {
  id: string;
  name: string;
  icon: string;
  entity?: string;
  kind?: string;
  editable: boolean;
  fromSpace: boolean;
}

/** One view slot of the space template on screen, as a switcher or the space's settings list it. */
export interface ViewSlotRow {
  id: string;
  label: string;
  accepts: ViewDraws;
  /**
   * The views that fit, each with the entity and kind it draws where it names them, whether it can be
   * edited where it is drawn, and whether it is the space's own (which only whoever runs it may change).
   */
  options: ViewSlotOption[];
  /**
   * For a slot that takes any record: the views that draw one type of record (a work item's page), each
   * with its `entity`. Not choices for the slot, so not in `options`; the sidebar lists each under its shape.
   */
  recordOptions?: ViewSlotOption[];
  /** The community's choice for the slot, or '' for the template's own. */
  chosen: string;
}
