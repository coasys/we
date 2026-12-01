/**
 * A template saved elsewhere reaching this agent as it is saved. Part of `TemplateStore` — see
 * `../TemplateStore.ts`.
 *
 * Before this, a space's templates were read once, when the space opened, so an edit made by
 * another member, on another of this agent's devices, or by an agent asked to edit it, reached
 * nobody until they reloaded. Two watches now follow the templates: the open space's and this
 * agent's own library (which also holds its app). Each reads only the cheap fields; a change is
 * re-read through the same loaders a visit uses, so the trust gate and the id a template is known
 * by are decided in one place.
 *
 * What a change to the template ON SCREEN does is decided by `remoteUpdateFor`: this agent's own
 * change from elsewhere applies, a change to a template being edited here applies and says so, and
 * somebody else's is offered rather than imposed — unless this agent follows others' changes.
 */
import { Template } from '@we/entities';
import { sameTemplateContent, type TemplateSchema } from '@we/schema-shared';

import { followLive } from '../../followLive';
import { selfDids } from '../../personProfile';
import { remoteUpdateFor, TEMPLATE_WATCH_FIELDS, templateChanges } from '../../templateSync';
import type { TemplateStore } from '../TemplateStore';
import type { TemplateContext } from './context';
import type { TemplateLibrary } from './library';
import type { TemplateScreen } from './screen';

export interface TemplateSyncDeps extends TemplateContext {
  library: Pick<
    TemplateLibrary,
    | 'allTemplates'
    | 'savedTemplateMap'
    | 'spaceTemplateMap'
    | 'ownSaves'
    | 'writingElsewhere'
    | 'loadSavedTemplates'
    | 'refreshSpaceTemplatesInPlace'
  >;
  screen: Pick<TemplateScreen, 'safe' | 'onScreen' | 'updateTemplate'>;
}

export function createTemplateSync(deps: TemplateSyncDeps) {
  const { reactivity, toasts, library, screen } = deps;
  const { memo, effect } = reactivity;
  const session = deps.sessionStore;
  const datasetStore = deps.datasetStore;
  const { allTemplates, savedTemplateMap, spaceTemplateMap, ownSaves, writingElsewhere } = library;
  const { safe, onScreen, updateTemplate } = screen;

  const followTemplateUpdates = memo(() => datasetStore.agentSettings()?.followTemplateUpdates === true);

  async function setFollowTemplateUpdates(on: boolean) {
    await datasetStore.updateAgentSettings({ followTemplateUpdates: on });
  }

  /**
   * What the editor tells this store, injected the way the space store's lends are, since the editor is
   * built on this store and not the other way round: whether a template is being edited here, and
   * what to do once a change saved elsewhere has been put into it.
   */
  let editing: { isEditing(template: TemplateSchema): boolean; replaced(template: TemplateSchema): void } = {
    isEditing: () => false,
    replaced: () => {},
  };
  function provideEditingProbe(probe: typeof editing): void {
    editing = probe;
  }

  /**
   * Follow one dataset's templates for as long as the calling effect lives, calling `onChange` with
   * the records added, changed or removed.
   */
  function watchTemplates(handle: unknown, onChange: (records: string[]) => void): void {
    let stamps: Map<string, string> | undefined;
    // Called with the rows it opened on, then with each change.
    followLive(reactivity, Template.query(handle, { properties: [...TEMPLATE_WATCH_FIELDS] }), {
      store: 'TemplateStore',
      what: 'templates',
      apply: (rows) => {
        const { next, changed, removed } = templateChanges(stamps, rows, ownSaves);
        stamps = next;
        if (changed.length || removed.length) onChange([...changed, ...removed]);
      },
    });
  }

  /**
   * One refresh at a time per scope, given every record that changed since the last one began. A
   * change arriving during a refresh is caught by the next, not dropped.
   */
  function serialised(run: (records: Set<string>) => Promise<void>): (records: string[]) => void {
    let running = false;
    let waiting = new Set<string>();
    const go = (records: string[]): void => {
      records.forEach((id) => waiting.add(id));
      if (running) return;
      running = true;
      const batch = waiting;
      waiting = new Set();
      void run(batch).finally(() => {
        running = false;
        if (waiting.size) go([]);
      });
    };
    return go;
  }

  /** The notice offering a change somebody else made, while it is up. One at a time. */
  let offered: unknown = null;

  /** After a scope was read again: decide what a change to the template on screen does. */
  function followChange(fromSpace: boolean, records: Set<string>): void {
    if (safe.on) return; // safe mode draws WE's own templates, whatever the chosen ones say
    const current = onScreen();
    if (!!current._fromSpace !== fromSpace) return;
    /*
      Only when its own record is among those that changed. Comparing content alone is not enough:
      a template stored before node ids were permanent is given them as it goes on screen and not in
      storage, so it never compares equal — and a change to another template would offer this one.
    */
    const record = current.id ? (fromSpace ? spaceTemplateMap : savedTemplateMap).get(current.id) : undefined;
    if (!record || !records.has(record.id)) return;
    if (writingElsewhere.has(record.id)) return;
    const fresh = allTemplates().find((t) => t.id === current.id && !!t._fromSpace === fromSpace);
    if (!fresh || sameTemplateContent(fresh, current)) return;

    const decision = remoteUpdateFor({
      author: (fresh as { author?: string }).author,
      me: session.me()?.dids ?? session.me()?.did,
      editing: editing.isEditing(current),
      followOthers: followTemplateUpdates(),
    });
    if (offered) toasts.remove?.(offered);
    offered = null;

    if (decision === 'offer') {
      offered = toasts.info('This template was updated by someone in this space.', 0, {
        label: 'Update now',
        run: () => {
          offered = null;
          const latest = allTemplates().find((t) => t.id === current.id && !!t._fromSpace === fromSpace);
          if (latest && onScreen().id === latest.id) updateTemplate(latest);
        },
      });
      return;
    }
    // Diffed in, not replaced: what did not change keeps its components and everything they hold.
    updateTemplate(fresh);
    if (decision === 'apply-editing') {
      editing.replaced(fresh);
      // Saved by any of my devices: mine, from another one.
      const author = (fresh as { author?: string }).author;
      const mine = !!author && selfDids(session.me()?.dids ?? session.me()?.did).has(author);
      toasts.info(
        mine
          ? 'You changed this template on another device, and that change is now here too. Undo starts again from this point.'
          : 'Someone else changed this template while you were editing it, and their change is now here too. Undo starts again from this point.',
        8000,
      );
    }
  }

  const syncLibrary = serialised(async (records) => {
    // Which library templates are installed lives in the agent's settings, read once at boot.
    await datasetStore.refreshAgentSettings();
    await library.loadSavedTemplates();
    followChange(false, records);
  });

  effect(() => {
    const root = datasetStore.rootDataset();
    if (!root) return;
    watchTemplates(root.handle, syncLibrary);
  });

  effect(() => {
    const dataset = datasetStore.currentDataset();
    if (!dataset) return;
    const syncSpace = serialised(async (records) => {
      await library.refreshSpaceTemplatesInPlace(dataset);
      if (datasetStore.currentDataset()?.id === dataset.id) followChange(true, records);
    });
    watchTemplates(dataset.handle, syncSpace);
  });

  const members = {
    followTemplateUpdates,
    setFollowTemplateUpdates,
    provideEditingProbe,
  } satisfies Partial<TemplateStore>;

  return { members };
}
