import { moduleRegistry } from '@shared/registries/moduleRegistry';
import { viewRegistry } from '@shared/registries/viewRegistry';
import { membraneRefusal } from '@shared/userMessage';
import { type EditorHost, EditorHostProvider } from '@we/editor/runtime';
import { canvasImageCodec, compressImageToFileData, ImageBlock } from '@we/entities';
import type { TemplateSchema } from '@we/schema-shared';
import type { ParentProps } from 'solid-js';

import { useStore } from '../stores/useStore';
import { createOwnersPort } from './ownersPort';

/**
 * WE's implementation of the editor's host port.
 *
 * The editor used to call `useAiStore()` / `useStore('themeStore')` / … directly, which is what made it
 * unusable outside WE — and what made the dependency graph circular, since the shell also imports
 * the editor's components. This file is the whole of that coupling, in one place, pointing one way.
 *
 * A forwarding adapter: the port's member names mirror the stores', so most of this file is
 * `store`. The session is the exception — it is the editor's own (`@we/editor/session`), composed
 * with the stores, and handed over as it is.
 */
export function EditorHostAdapter(props: ParentProps) {
  const session = useStore('editorSession');
  const template = useStore('templateStore');
  const theme = useStore('themeStore');
  const sessionStore = useStore('sessionStore');
  const datasetStore = useStore('datasetStore');
  const profileStore = useStore('profileStore');
  const space = useStore('spaceStore');
  const policy = useStore('policyStore');
  const shell = useStore('shellStore');
  const edit = useStore('editTarget');

  /*
    The template port the editor edits through, answering with the edit target rather than the
    template on screen. Everything the editor does to "the current template" — the inspector, the
    overlay, the cards, the canvas — is done to whatever the session is editing, and the rest of the
    port is the template store's. A Proxy rather than a copy so the store's getters stay live.
  */
  const templatePort = new Proxy(template as unknown as EditorHost['template'], {
    get(target, key, receiver) {
      if (key === 'currentTemplate') return edit.template();
      if (key === 'updateTemplate') return edit.update;
      if (key === 'persistCurrentTemplate') return edit.persist;
      return Reflect.get(target, key, receiver) as unknown;
    },
  });

  /**
   * A section the agent may edit where the shell draws it: a stored copy, not a built-in or a
   * module's, and — when it is the space's — only for whoever runs the space, the rule copying one
   * follows. The saved template, not a working copy, since that is what a new draft starts from.
   */
  const editableSection = (id: string): TemplateSchema | null => {
    if (id in viewRegistry || id in moduleRegistry.views() || template.isBuiltInTemplateId(id)) return null;
    const stored = template.allTemplates().find((t) => t.id === id && t.meta?.role === 'view');
    if (!stored) return null;
    if (stored._fromSpace && !policy.canAdministerCurrentSpace()) return null;
    return stored;
  };

  const host: EditorHost = {
    // The theme studio's way back: Appearance in Settings, where it is opened from.
    appearance: { label: 'Appearance', open: () => shell.openView('settings', '/appearance') },
    targets: {
      view: () => {
        const now = edit.target();
        return now.kind === 'view' ? { id: now.id, name: now.name } : null;
      },
      canEditView: (id) => !!editableSection(id),
      enterView: (id) => {
        const saved = editableSection(id);
        if (!saved) return false;
        edit.enterView(id, saved);
        return true;
      },
      app: () => {
        const now = edit.target();
        return now.kind === 'app' ? { name: now.draft.meta?.name ?? 'The app' } : null;
      },
      enterApp: () => {
        if (edit.target().kind === 'app') return true;
        edit.enterApp(template.appTemplate());
        return true;
      },
      leave: () => edit.leave(),
    },

    // Who provides the regions of the page the template does not own — see `ownersPort.ts`.
    owners: createOwnersPort({ space, policy, shell, dataset: datasetStore, template }),

    // A getter, and `currentTemplate` read through the proxy each time — reading it eagerly here would
    // snapshot the template and the editor would render a stale copy after every edit.
    get template() {
      return templatePort;
    },

    // The theme catalogue and how a theme is worn. A theme being edited is the session's, which
    // hands its draft to the theme store to wear (`ThemeLibraryPort.preview`).
    theme: theme as unknown as EditorHost['theme'],

    // The editor's own session, which `composeStores` made for this composition — not the template
    // store's stub of it.
    session,

    identity: {
      me: () => sessionStore.me(),
      currentDataset: () => datasetStore.currentDataset()?.handle ?? null,
      spaces: () => space.spaces(),
      marketplaceJoined: () => datasetStore.marketplaceJoined(),
      spaceDefaultTemplateId: () => space.spaceDefaultTemplateId(),
      spaceDefaultThemeId: () => space.spaceDefaultThemeId(),
      agents: () => profileStore.profiles(),
      fetchAgent: (did) => profileStore.fetchProfile(did),
    },

    // The background picker's two host concerns. Supplying them here is what lets the editor browse
    // and upload images without naming a model class — a host with no image storage simply omits
    // this and the picker degrades to its URL tab.
    images: {
      list: async (limit = 60) => {
        const handle = datasetStore.currentDataset()?.handle;
        if (!handle) return [];
        const blocks = await ImageBlock.findAll(handle, { order: { createdAt: 'DESC' }, limit });
        return blocks.map((b) => ({ id: b.id, src: b.src, altText: b.altText }));
      },
      upload: async (file) => {
        try {
          const handle = datasetStore.currentDataset()?.handle;
          if (!handle) throw new Error('no dataset to upload into');
          // Standalone in the current dataset — no parent CollectionBlock, so it is reusable by
          // future browse pickers exactly like a post-authored ImageBlock.
          const fileData = await compressImageToFileData(canvasImageCodec, file, 'bg-image');
          const block = await ImageBlock.create(handle, { src: fileData });
          return block.src;
        } catch (error) {
          // The picker shows the error's words as they are, so they are a person's. The original
          // error goes to the console for diagnosis.
          console.warn('[editor] image upload failed', error);
          throw new Error(membraneRefusal(error)?.message ?? "Couldn't upload this image. Try again.");
        }
      },
    },
  };

  return <EditorHostProvider value={host}>{props.children}</EditorHostProvider>;
}
