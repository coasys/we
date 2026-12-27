/**
 * What each installed bundle wrote — `AgentSettings.installedBundles`, a list.
 *
 * One entry per bundle, keyed by its id, replaced whole by a later install of the same bundle. It
 * names every piece the install wrote under the ids they were written under, so the bundle can be
 * removed with everything it brought and a later version recognised as an update; it carries the
 * display policy, so how an app shows spaces is a property of the app in use rather than a setting;
 * and the record types it brings, so a space can be set up for it later.
 */
import type { OperationDefinition, WorkflowDefinition } from '@we/backend-shared';
import type {
  AuthorshipLevel,
  BundleBrand,
  BundleDisplay,
  BundleRecordType,
  SchemaNode,
  SpaceStarter,
} from '@we/schema-shared';

import type { SlotNeed } from '../wiring';
import type { BundlePieces } from './bundlePieces';
import type { BundleGrant } from './consent';

export interface InstalledBundle {
  id: string;
  version: string;
  name: string;
  icon: string;
  /** Where it came from. Only files today; the marketplace will carry an author. */
  from: 'file';
  /** ISO time of the install. */
  at: string;
  app?: string;
  /** Every space template, section and page it wrote, by id. */
  templates: string[];
  /** What it says about itself — what a new space started from it is offered with. */
  description?: string;
  /** Its space templates alone, by id, its main one first — what a space set up for it can open in. */
  spaceTemplates?: string[];
  /** The modules its templates use, which a space set up for it needs on. */
  modules?: string[];
  /** What a new space can start with from it, kept whole: the file is gone by the time one is made. */
  starters?: SpaceStarter[];
  /** The themes it wrote, by the ids they were written under, its default first. */
  themes?: string[];
  /** An install from before a bundle could bring several themes. Read with {@link installedThemes}. */
  theme?: string;
  /** Sections, by id — what setting up a space switches on. */
  views: string[];
  /** Kept whole: a space set up later needs the definitions, and the file is gone by then. */
  recordTypes: BundleRecordType[];
  /** What its templates name by IRI and do not bring, checked against a space as it is set up. */
  requiredRecordTypes?: Record<string, string>;
  /** Kept whole for the same reason. Absent on an install from before a bundle could bring them. */
  workflows?: WorkflowDefinition[];
  /** The slots its workflows count by, kept for the same reason. Absent when it declares none. */
  slots?: SlotNeed[];
  /** Its declared operations, kept whole as judged at install, registered under its id while it is here. */
  operations?: Record<string, OperationDefinition>;
  display?: { spaces: BundleDisplay['spaces']; template?: string };
  /** What the person agreed to when installing it — what a later version is compared against. */
  granted?: BundleGrant;
  /** The file it was installed from, as `bundleDigest` has it: the same file again changes nothing. */
  digest?: string;
  /**
   * Who made it, as far as the install could tell (`checkAuthorship`): the level, and the key for a
   * signed one. With `digest`, the install lock: a later version is the same author's only when it is
   * signed by this key, and what was agreed lifts its grants only when it is `signed`. Absent on an
   * install from before authorship was checked, which reads as unverified.
   */
  authorship?: InstalledAuthorship;
  /** Kept whole, like the record types: the app names itself with it while it is in use. */
  brand?: BundleBrand;
  /** Its sign-in screen, kept whole for the same reason. */
  bootScreen?: SchemaNode;
  /** Its space gate, kept whole for the same reason. */
  spaceGate?: SchemaNode;
  /** Its space panel, kept whole for the same reason. */
  spacePanel?: SchemaNode;
  /** Its create-space dialog, kept whole for the same reason. */
  createSpace?: SchemaNode;
}

/** What an install recorded about who made it. See {@link InstalledBundle.authorship}. */
export interface InstalledAuthorship {
  level: AuthorshipLevel;
  key?: string;
}

/** The themes an install wrote, whichever field it recorded them in. */
export function installedThemes(entry: Pick<InstalledBundle, 'themes' | 'theme'>): string[] {
  return entry.themes ?? (entry.theme ? [entry.theme] : []);
}

/** The installed bundles, from the stored value: none when it is absent or not a list. */
export function readInstalledBundles(stored: unknown): InstalledBundle[] {
  if (!Array.isArray(stored)) return [];
  // Written by the installer, so an entry with an id is an InstalledBundle.
  return stored.filter(
    (entry: unknown) => !!entry && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string',
  ) as InstalledBundle[];
}

/** The list with this bundle's entry put in, replacing any for the same bundle. */
export function withInstalled(list: readonly InstalledBundle[], entry: InstalledBundle): InstalledBundle[] {
  return [...list.filter((existing) => existing.id !== entry.id), entry];
}

export function withoutInstalled(list: readonly InstalledBundle[], id: string): InstalledBundle[] {
  return list.filter((existing) => existing.id !== id);
}

/** Its space templates by id, the one its display policy names first: the one a space opens in. */
export function mainFirst(pieces: Pick<BundlePieces, 'spaceTemplates' | 'display'>): string[] {
  const ids = pieces.spaceTemplates.map((template) => template.id);
  const main = pieces.display?.template;
  return main && ids.includes(main) ? [main, ...ids.filter((id) => id !== main)] : ids;
}

/** The entry an install of these pieces writes. */
export function installedEntry(
  pieces: BundlePieces,
  meta: {
    name: string;
    icon: string;
    description?: string;
    at: string;
    modules?: string[];
    granted?: BundleGrant;
    digest?: string;
    authorship?: InstalledAuthorship;
  },
): InstalledBundle {
  return {
    id: pieces.bundleId,
    version: pieces.version,
    name: meta.name,
    icon: meta.icon,
    from: 'file',
    at: meta.at,
    ...(pieces.app ? { app: pieces.app.id } : {}),
    templates: [...pieces.spaceTemplates, ...pieces.views, ...pieces.pages].map((template) => template.id),
    ...(pieces.themes.length ? { themes: pieces.themes.map((theme) => theme.id) } : {}),
    ...(meta.description ? { description: meta.description } : {}),
    ...(pieces.spaceTemplates.length ? { spaceTemplates: mainFirst(pieces) } : {}),
    ...(meta.modules?.length ? { modules: meta.modules } : {}),
    ...(pieces.starters.length ? { starters: pieces.starters } : {}),
    views: pieces.views.map((view) => view.id),
    recordTypes: pieces.recordTypes,
    ...(Object.keys(pieces.requiredRecordTypes).length ? { requiredRecordTypes: pieces.requiredRecordTypes } : {}),
    ...(pieces.workflows.length ? { workflows: pieces.workflows } : {}),
    ...(pieces.slots.length ? { slots: pieces.slots } : {}),
    ...(Object.keys(pieces.operations).length ? { operations: pieces.operations } : {}),
    ...(pieces.display ? { display: pieces.display } : {}),
    ...(meta.granted ? { granted: meta.granted } : {}),
    ...(meta.digest ? { digest: meta.digest } : {}),
    ...(meta.authorship ? { authorship: meta.authorship } : {}),
    ...(pieces.brand ? { brand: pieces.brand } : {}),
    ...(pieces.bootScreen ? { bootScreen: pieces.bootScreen } : {}),
    ...(pieces.spaceGate ? { spaceGate: pieces.spaceGate } : {}),
    ...(pieces.spacePanel ? { spacePanel: pieces.spacePanel } : {}),
    ...(pieces.createSpace ? { createSpace: pieces.createSpace } : {}),
  };
}

/** An installed bundle as the display rule reads it — see `display.ts`. */
export function displaySourceOf(entry: InstalledBundle): {
  app?: { id: string };
  display?: InstalledBundle['display'];
} {
  return { ...(entry.app ? { app: { id: entry.app } } : {}), ...(entry.display ? { display: entry.display } : {}) };
}
