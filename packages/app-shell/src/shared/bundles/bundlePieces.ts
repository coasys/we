/**
 * The pieces a bundle lands as — the same whether a deployment builds it in or a person installs it.
 *
 * Every id is put under the bundle's (`field-guide--species`), so a second install lands on the same
 * records and nothing a bundle brings can take the id of a built-in or of somebody's own template;
 * every template is stamped with where it came from; and every reference a bundle makes to its own
 * pieces is rewritten to match — a template's `meta.themeId`, and the template the display policy
 * names, the views a template draws its records with (`meta.recordViews`), the themes a template lists, the page a brand's About opens, and the template and theme a
 * space starter sets. One function for both routes, so a seed bundle and an installed one cannot
 * drift apart in what they put where.
 */
import type { OperationDefinition, WorkflowDefinition } from '@we/backend-shared';
import {
  type Bundle,
  type BundleBrand,
  type BundleDisplay,
  bundlePieceId,
  type BundleRecordType,
  type BundleTheme,
  bundleThemes,
  type ExampleScreen,
  type SchemaNode,
  type SpaceStarter,
  type TemplateSchema,
} from '@we/schema-shared';

import { type SlotNeed, slotNeedsOf } from '../wiring';
import { servedAssets } from './assets';
import { requiredRecordTypesOf } from './requiredRecordTypes';

export interface BundlePieces {
  bundleId: string;
  version: string;
  name: string;
  /** What the bundle says about itself — the line the Social DNA list shows. */
  description: string;
  icon: string;
  app?: TemplateSchema & { id: string };
  /** Space templates — whole interfaces a space renders with. */
  spaceTemplates: Array<TemplateSchema & { id: string }>;
  /** Sections, which a space switches on. */
  views: Array<TemplateSchema & { id: string }>;
  /** Pages of the app's own, each opened above everything by its id here. */
  pages: Array<TemplateSchema & { id: string }>;
  /** The themes it offers, its default first, each under the bundle's id. */
  themes: BundleTheme[];
  recordTypes: BundleRecordType[];
  /** Every record type its templates list (`meta.requires.recordTypes`), name to IRI: its own, WE's and the space's. */
  requiredRecordTypes: Record<string, string>;
  /** The workflows its records move through, installed when a space is set up for it. */
  workflows: WorkflowDefinition[];
  /** The slots its workflows count by (`needsRoles`, `needsParts`), which each space wires to its own roles. */
  slots: SlotNeed[];
  /** Its declared operations, by bare name — registered under its id while it is here. */
  operations: Record<string, OperationDefinition>;
  /** The policy, with the template it names already put under the bundle's id. */
  display?: { spaces: BundleDisplay['spaces']; template?: string };
  brand?: BundleBrand;
  bootScreen?: SchemaNode;
  /** The app before a session, under the bundle's id; drawn only by the base host. */
  base?: TemplateSchema & { id: string };
  /** What stands at a space's address while the space cannot be drawn, while its app is in use. */
  spaceGate?: SchemaNode;
  /** The panel a space's settings open in, while its app is in use. */
  spacePanel?: SchemaNode;
  /** The dialog a new space is made in, while its app is in use. */
  createSpace?: SchemaNode;
  /** What a space made in its app starts with, with the template and theme it sets under the bundle's id. */
  starters: SpaceStarter[];
  /** Its pictures (`Bundle.screens`), each `src` a URL to draw: where the deployment serves it, or its bytes. */
  screens?: ExampleScreen[];
}

export function bundlePieces(bundle: Bundle): BundlePieces {
  const id = (piece: string) => bundlePieceId(bundle.id, piece);
  const themes = bundleThemes(bundle);
  const own = new Set(themes.map((theme) => theme.id));
  // A theme named by its id in the bundle means the bundle's theme; any other is left as written,
  // since it may be a built-in the app expects to be there.
  const themeRef = (themeId: string) => (own.has(themeId) ? id(themeId) : themeId);
  const ownTemplates = new Set((bundle.templates ?? []).map((t) => t.id));

  const land = (template: TemplateSchema & { id: string }): TemplateSchema & { id: string } => {
    const copy = JSON.parse(JSON.stringify(template)) as TemplateSchema & { id: string };
    copy.id = id(template.id);
    copy.source = { bundle: bundle.id, version: bundle.version, piece: template.id };
    if (copy.meta.themeId) copy.meta.themeId = themeRef(copy.meta.themeId);
    if (copy.meta.themeIds) copy.meta.themeIds = copy.meta.themeIds.map(themeRef);
    // A record's view is named by id, or written out in place; only a name of the bundle's own moves.
    if (copy.meta.recordViews) {
      copy.meta.recordViews = Object.fromEntries(
        Object.entries(copy.meta.recordViews).map(([type, view]) => [
          type,
          typeof view === 'string' && ownTemplates.has(view) ? id(view) : view,
        ]),
      );
    }
    return copy;
  };

  // A starter's template and theme, named by their ids in the bundle, land on the bundle's pieces.
  const landStarter = (starter: SpaceStarter): SpaceStarter => {
    const settings = { ...starter.settings };
    const template = settings.defaultTemplateId;
    if (typeof template === 'string' && ownTemplates.has(template)) settings.defaultTemplateId = id(template);
    if (typeof settings.defaultThemeId === 'string') settings.defaultThemeId = themeRef(settings.defaultThemeId);
    // The template a starter forks into the space, named the same way: forked from the landed piece.
    const fork = starter.template && ownTemplates.has(starter.template) ? { template: id(starter.template) } : {};
    return { ...starter, ...(starter.settings ? { settings } : {}), ...fork };
  };

  const templates = (bundle.templates ?? []).map(land);
  return {
    bundleId: bundle.id,
    version: bundle.version,
    name: bundle.name,
    description: bundle.description,
    icon: bundle.icon || 'app-window',
    ...(bundle.app ? { app: land(bundle.app) } : {}),
    spaceTemplates: templates.filter((t) => t.meta.role !== 'view'),
    views: templates.filter((t) => t.meta.role === 'view'),
    pages: (bundle.pages ?? []).map(land),
    themes: themes.map((theme) => ({ ...theme, id: id(theme.id) })),
    recordTypes: bundle.recordTypes ?? [],
    requiredRecordTypes: requiredRecordTypesOf([
      bundle.app,
      ...(bundle.templates ?? []),
      ...(bundle.pages ?? []),
      bundle.base,
    ]),
    workflows: bundle.workflows ?? [],
    slots: slotNeedsOf(bundle),
    operations: bundle.operations ?? {},
    ...(bundle.display
      ? {
          display: {
            spaces: bundle.display.spaces,
            ...(bundle.display.template ? { template: id(bundle.display.template) } : {}),
          },
        }
      : {}),
    ...(bundle.brand
      ? {
          brand: {
            ...bundle.brand,
            ...(bundle.brand.aboutPage ? { aboutPage: id(bundle.brand.aboutPage) } : {}),
          },
        }
      : {}),
    ...(bundle.bootScreen ? { bootScreen: bundle.bootScreen } : {}),
    ...(bundle.base ? { base: land(bundle.base) } : {}),
    ...(bundle.spaceGate ? { spaceGate: bundle.spaceGate } : {}),
    ...(bundle.spacePanel ? { spacePanel: bundle.spacePanel } : {}),
    ...(bundle.createSpace ? { createSpace: bundle.createSpace } : {}),
    starters: (bundle.starters ?? []).map(landStarter),
    screens: servedAssets(bundle.screens ?? [], bundle.assets),
  };
}
