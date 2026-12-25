/**
 * Where the theme studio is drawn: over the whole window, while the editing session has it open.
 *
 * Over the rail and every panel, because the studio is the theme editor full screen — and below the
 * top layer, where the host's own prompts open, so a question it asks (naming a fork) stays in
 * front of it. The editor's code arrives only once the studio opens: this mount is all that loads
 * with the app.
 */
import { Column } from '@we/components/solid';
import { lazy, Show } from 'solid-js';

import { useStore } from '../stores/useStore';

const ThemeStudio = lazy(() => import('@we/editor').then((m) => ({ default: m.ThemeStudio })));

export default function ThemeStudioMount() {
  const session = useStore('editorSession');
  return (
    <Show when={session.themeStudioOpen()}>
      <Column position="fixed" top="0" left="0" width="100vw" height="100vh" zIndex="modal" bg="chrome">
        <ThemeStudio />
      </Column>
    </Show>
  );
}
