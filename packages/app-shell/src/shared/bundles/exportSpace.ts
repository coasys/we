/**
 * A space as an app someone else can install: its own template and sections, its look, its kinds of
 * record, its flows, and a starter that begins a space the same way.
 *
 * The inverse of `bundlePieces`, which puts an installed app's pieces under its id: here the space's
 * pieces are given short ids of the bundle's own (`space`, `theme`, `view-1`), which the installer
 * then puts under the new bundle's id. Pure, so what an export holds is decided here and tested
 * without a space; the bundle store gathers the facts from the space on screen.
 *
 * Nothing is exported that the installer would refuse: the result is read back with `readBundle`
 * before it is answered, and a problem stops the export with the reason instead of writing a file
 * nobody can install.
 *
 * What does not travel: the space's records (an app is a shape, not content), its members and their
 * roles, and rules of its own beyond the two presets — a starter names a preset or nothing.
 */
import type { WorkflowDefinition } from '@we/backend-shared';
import {
  type Bundle,
  BUNDLE_FORMAT,
  bundleFormatVersionFor,
  type BundleRecordType,
  type BundleTheme,
  readBundle,
  type SpaceStarter,
  type TemplateSchema,
} from '@we/schema-shared';

/** What the bundle store reads out of the space on screen. */
export interface SpaceFacts {
  name: string;
  description?: string;
  icon?: string;
  author?: { name?: string; did?: string };
  /** The space's own template, where it has one. A built-in one is named, not exported. */
  template?: TemplateSchema;
  /** Its own sections (`meta.role: 'view'`), as they are stored in the space. */
  sections: TemplateSchema[];
  /** Its look, where it has one of its own. `overrides` as stored: JSON text, or already parsed. */
  theme?: { name: string; icon?: string; overrides: string | Record<string, unknown> | null; css?: string | null };
  recordTypes: BundleRecordType[];
  workflows: WorkflowDefinition[];
  /** Its rules, where they are one of the presets; `null` for rules of its own, which do not travel. */
  policy: 'open' | 'community' | null;
  /** Module ids switched on in the space. */
  enabledModules?: string[];
  /** The version to stamp; the first export of a space is `1`. */
  version?: string;
}

export type SpaceExport = { bundle: Bundle; problems: []; notes: string[] } | { bundle: null; problems: string[] };

/** A bundle id from a name: lowercase letters, digits and single dashes. */
export function bundleIdOf(name: string): string {
  const id = name
    .normalize('NFKD')
    // The accents NFKD separates out, so "Café" is "cafe" rather than "caf-e".
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return id || 'space';
}

/**
 * A template with nothing kept of where it was read from, under a bundle-local id.
 *
 * Copied through JSON, not `structuredClone`: a template is JSON by definition, and the one on screen
 * reaches here as a reactive store, a proxy that a structured clone refuses to copy.
 */
function asPiece(schema: TemplateSchema, id: string): TemplateSchema & { id: string } {
  const {
    source: _source,
    _fromSpace: _space,
    _fromStranger: _stranger,
    ...rest
  } = JSON.parse(JSON.stringify(schema)) as TemplateSchema;
  return { ...rest, id };
}

/** A template's record views, named by the short ids its sections are exported under. */
function withRecordViews<T extends TemplateSchema>(piece: T, ids: ReadonlyMap<string | undefined, string>): T {
  if (!piece.meta?.recordViews) return piece;
  const recordViews = Object.fromEntries(
    Object.entries(piece.meta.recordViews).map(([type, view]) => [
      type,
      typeof view === 'string' ? (ids.get(view) ?? view) : view,
    ]),
  );
  return { ...piece, meta: { ...piece.meta, recordViews } };
}

function themeOf(theme: NonNullable<SpaceFacts['theme']>): BundleTheme | string {
  let overrides: Record<string, unknown> = {};
  if (typeof theme.overrides === 'string' && theme.overrides.trim()) {
    try {
      const parsed: unknown = JSON.parse(theme.overrides);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) overrides = parsed as Record<string, unknown>;
    } catch {
      return `The look “${theme.name}” could not be read.`;
    }
  } else if (theme.overrides && typeof theme.overrides === 'object') overrides = theme.overrides;
  return {
    id: 'theme',
    name: theme.name,
    ...(theme.icon ? { icon: theme.icon } : {}),
    overrides,
    ...(theme.css ? { css: theme.css } : {}),
  };
}

export function spaceToBundle(facts: SpaceFacts): SpaceExport {
  const notes: string[] = [];
  const name = facts.name.trim() || 'Untitled space';
  const sectionIds = new Map(facts.sections.map((section, i) => [section.id, `view-${i + 1}`]));
  const templates = [
    ...(facts.template ? [asPiece(facts.template, 'space')] : []),
    ...facts.sections.map((section, i) => asPiece(section, `view-${i + 1}`)),
  ].map((piece) => withRecordViews(piece, sectionIds));
  const theme = facts.theme ? themeOf(facts.theme) : undefined;
  if (typeof theme === 'string') return { bundle: null, problems: [theme] };
  if (!facts.template) notes.push('The space uses a built-in layout, so the app keeps whatever layout a space has.');
  if (facts.policy === null)
    notes.push('The space’s own rules do not travel: a space started from the app begins open.');

  const starter: SpaceStarter = {
    id: 'space',
    name,
    description: facts.description || `Start a space like ${name}.`,
    icon: facts.icon || 'squares-four',
    settings: {
      ...(theme ? { defaultThemeId: theme.id } : {}),
      ...(facts.enabledModules?.length ? { enabledModules: facts.enabledModules } : {}),
    },
    ...(facts.template ? { template: 'space' } : {}),
    ...(facts.policy ? { policy: facts.policy } : {}),
  };

  const draft: Omit<Bundle, 'formatVersion'> = {
    format: BUNDLE_FORMAT,
    id: bundleIdOf(name),
    version: facts.version || '1',
    name,
    description: facts.description || `The layout, look, kinds of record and flows of ${name}.`,
    icon: facts.icon || 'squares-four',
    ...(facts.author && (facts.author.name || facts.author.did) ? { author: facts.author } : {}),
    // Each space keeps the template it chose; this one's is offered beside them.
    display: { spaces: 'theirs' },
    ...(templates.length ? { templates } : {}),
    ...(theme ? { theme } : {}),
    ...(facts.recordTypes.length ? { recordTypes: facts.recordTypes } : {}),
    ...(facts.workflows.length ? { workflows: facts.workflows } : {}),
    starters: [starter],
  };
  const bundle = { ...draft, formatVersion: bundleFormatVersionFor(draft) } as Bundle;

  // Read back as the installer will read it: a file nobody can install is not written.
  const read = readBundle(JSON.parse(JSON.stringify(bundle)));
  if (!read.bundle) return { bundle: null, problems: read.problems.map((p) => `${p.path}: ${p.message}`) };
  return { bundle: read.bundle, problems: [], notes };
}
