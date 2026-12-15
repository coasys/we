import { Column, Row } from '@we/components/solid';
import { createSignal, For, onCleanup, Show } from 'solid-js';

import { useEditorHost } from '../host';
import type { TemplateVersionEntry } from '../hostTypes';

/**
 * The saved versions of the view being edited, with a way back to any of them.
 *
 * Every save of a view is logged, so this is the whole history of the view, for everyone who can
 * read it. Restoring one puts it in the working copy as a single undoable step and saves it, which
 * logs it as the newest version: the list only ever grows.
 *
 * The list is read when it is opened and after a restore, not kept live: it is a thing to look at
 * while deciding, and a save made meanwhile shows the next time it opens.
 */
export function ViewHistory() {
  const { session, identity } = useEditorHost();

  let rootRef: HTMLDivElement | undefined;
  const [open, setOpen] = createSignal(false);
  const [versions, setVersions] = createSignal<TemplateVersionEntry[] | null>(null);
  const [restoring, setRestoring] = createSignal<string | null>(null);

  const load = async () => setVersions(await session.viewVersions().catch(() => []));

  async function toggle() {
    if (open()) return setOpen(false);
    setVersions(null);
    setOpen(true);
    await load();
  }

  async function restore(version: TemplateVersionEntry) {
    setRestoring(version.id);
    try {
      await session.restoreVersion(version);
      await load();
    } finally {
      setRestoring(null);
    }
  }

  // Close on a press outside, as the share menu beside it does.
  const onDocumentMouseDown = (event: MouseEvent) => {
    if (!rootRef?.contains(event.target as Node)) setOpen(false);
  };
  document.addEventListener('mousedown', onDocumentMouseDown);
  onCleanup(() => document.removeEventListener('mousedown', onDocumentMouseDown));

  /** The name the profile store has for the author, else a short form of the DID. */
  function authorName(did: string): string {
    const profile = identity.agents().find((agent) => agent.did === did);
    const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || profile?.handle;
    if (name) return name;
    void identity.fetchAgent(did);
    return did.length > 18 ? `${did.slice(0, 12)}…${did.slice(-4)}` : did;
  }

  const button = () => (
    <we-button variant={open() ? 'soft' : 'ghost'} square onClick={() => void toggle()}>
      <we-icon name="clock-counter-clockwise" />
    </we-button>
  );

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      {/* No tooltip while the list is open: it would sit over the list's first row. */}
      <Show when={!open()} fallback={button()}>
        <we-tooltip content="History" placement="bottom">
          {button()}
        </we-tooltip>
      </Show>

      <Show when={open()}>
        <Column
          position="absolute"
          top="100%"
          left="0"
          mt="300"
          bg="surface-sunken"
          border="1px solid border"
          r="var(--we-theme-surface-radius, var(--we-radius-400))"
          shadow="md"
          overflow="hidden"
          minWidth="280px"
          maxHeight="320px"
          overflowY="auto"
        >
          <Show
            when={versions()}
            fallback={
              <Row px="300" py="300">
                <we-text color="text-muted">Loading…</we-text>
              </Row>
            }
          >
            {(list) => (
              <Show
                when={list().length}
                fallback={
                  <Row px="300" py="300">
                    <we-text color="text-muted">No saved versions yet.</we-text>
                  </Row>
                }
              >
                <For each={list()}>
                  {(version, index) => (
                    <Row ay="center" gap="300" px="300" py="200">
                      <Column gap="0" flex="1" minWidth="0">
                        <we-text color="text">Version {version.version}</we-text>
                        <we-text variant="footnote" color="text-muted">
                          {authorName(version.author)} ·{' '}
                          <we-timestamp value={new Date(version.at).toISOString()} relative />
                        </we-text>
                      </Column>
                      <Show
                        when={index() > 0}
                        fallback={
                          <we-text variant="footnote" color="text-muted">
                            Latest
                          </we-text>
                        }
                      >
                        <we-button
                          variant="soft"
                          size="sm"
                          disabled={restoring() !== null}
                          onClick={() => void restore(version)}
                        >
                          Restore
                        </we-button>
                      </Show>
                    </Row>
                  )}
                </For>
              </Show>
            )}
          </Show>
        </Column>
      </Show>
    </div>
  );
}
