/**
 * The body of WE's settings dock: Settings as a panel beside the space, in the space hub's format.
 *
 * Drawn through `ShellViewBody`, as the Settings page is in the overlay, so the panel has a router
 * of its own and every page's links move inside it. Where that router stands is the shell store's
 * (`appSettingsPaths`), so the panel reopens where it was left.
 *
 * Only where no app of its own is in use: an app keeps the Settings page it places (see
 * `provideSettingsPanel`), and its rail's gear never opens this.
 */
import { chromeBag, hostStores } from '@shared/registries/templateBag';
import { CHROME_TIER } from '@shared/registries/templateSurface';
import { appSettingsPanel } from '@we/template-shell';
import { Show } from 'solid-js';

import { ShellViewBody } from '../layouts/ShellViewBody';
import type { ShellViewEntry } from '../layouts/shellViews';
import { useStore } from '../stores/useStore';

// To its edges: no gutter kept for a scrollbar, which showed as a strip of the dock's ground.
const VIEW: ShellViewEntry = { schema: appSettingsPanel, bleed: true };

export function AppSettingsPanel() {
  const shell = useStore('shellStore');
  // Both are lent before any dock is drawn, and never replaced.
  const host = hostStores();
  const bag = chromeBag();
  return (
    <Show when={host && bag ? { host, bag } : null}>
      {(both) => (
        <ShellViewBody
          stores={both().host}
          chromeStores={both().bag}
          grants={CHROME_TIER}
          view={VIEW}
          paths={shell.appSettingsPaths}
        />
      )}
    </Show>
  );
}

export default AppSettingsPanel;
