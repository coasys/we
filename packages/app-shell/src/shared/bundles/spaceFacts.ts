/**
 * The space on screen as `spaceToBundle` reads it, gathered from the stores that hold each part. Kept
 * apart from the exporter, which stays pure, and from the bundle store, which would otherwise need
 * every store a space touches.
 *
 * Only what is the space's own is gathered: a template or section stored in the space (a built-in
 * one is any space's already), a theme kept in the space, and record types the space adopted whose
 * shape reads back whole. Flows are read as the workflow store has them; one something else writes
 * (the task states) is left out, since installing it would compete with the app that keeps it.
 */
import type { TemplateSchema } from '@we/schema-shared';

import type { DatasetStore } from '../stores/DatasetStore';
import type { PolicyStore } from '../stores/PolicyStore';
import type { SessionStore } from '../stores/SessionStore';
import type { ShapeStore } from '../stores/ShapeStore';
import type { SpaceStore } from '../stores/SpaceStore';
import type { TemplateStore } from '../stores/TemplateStore';
import type { ThemeStore } from '../stores/ThemeStore';
import type { WorkflowStore } from '../stores/WorkflowStore';
import type { SpaceFacts } from './exportSpace';

export interface SpaceFactStores {
  sessionStore: Pick<SessionStore, 'me'>;
  datasetStore: Pick<DatasetStore, 'currentDataset'>;
  spaceStore: Pick<SpaceStore, 'currentSpace' | 'spaceDefaultThemeId'>;
  templateStore: Pick<TemplateStore, 'allTemplates' | 'storedAt' | 'currentTemplate'>;
  themeStore: Pick<ThemeStore, 'spaceThemes'>;
  shapeStore: Pick<ShapeStore, 'spaceDefined'>;
  workflowStore: Pick<WorkflowStore, 'list' | 'details'>;
  policyStore: Pick<PolicyStore, 'policy'>;
}

/** The space on screen, or `null` when there is none. Read once, untracked by the caller. */
export function spaceFactsOf(stores: SpaceFactStores): SpaceFacts | null {
  const space = stores.spaceStore.currentSpace();
  const here = stores.datasetStore.currentDataset()?.handle;
  if (!space || !here) return null;
  const inSpace = (template: TemplateSchema) => stores.templateStore.storedAt(template)?.dataset === here;

  const current = stores.templateStore.currentTemplate;
  const template = current && inSpace(current) ? current : undefined;
  const sections = stores.templateStore
    .allTemplates()
    .filter((t) => t.meta?.role === 'view' && inSpace(t) && t.id !== template?.id);

  const themeId = stores.spaceStore.spaceDefaultThemeId();
  const theme = themeId ? stores.themeStore.spaceThemes().find((t) => t.id === themeId) : undefined;

  const recordTypes = stores.shapeStore
    .spaceDefined()
    .filter((shape) => shape.manifest && !shape.problems.length && shape.editable)
    .map((shape) => ({
      name: shape.name,
      ...(shape.icon ? { icon: shape.icon } : {}),
      ...(shape.description ? { description: shape.description } : {}),
      manifest: shape.manifest!,
    }));

  const details = stores.workflowStore.details();
  const workflows = stores.workflowStore
    .list()
    .filter((flow) => flow.editable && !flow.archived && details[flow.name])
    .map((flow) => details[flow.name].definition);

  const modules = (space as { enabledModules?: unknown }).enabledModules;
  const me = stores.sessionStore.me();
  return {
    name: space.name,
    description: space.description || undefined,
    ...(me?.did ? { author: { did: me.did } } : {}),
    template,
    sections,
    ...(theme ? { theme: { name: theme.name, icon: theme.icon, overrides: theme.overrides, css: theme.css } } : {}),
    recordTypes,
    workflows,
    policy: stores.policyStore.policy().preset,
    ...(Array.isArray(modules) ? { enabledModules: modules.filter((m): m is string => typeof m === 'string') } : {}),
  };
}
