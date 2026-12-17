/**
 * The body of the space-settings dock: the app's own panel where the app in use brings one, else WE's.
 *
 * The dock is chrome and drawn with the chrome bag. An app's panel is the app's work, so it is drawn
 * with the app's bag instead (`templateStore.appSpacePanel`, accepted at what the app is drawn with)
 * — the reason this is a component, as `AppSignInScreen` is: it switches bags inside one tree. WE's
 * panels an app places in it are host parts, and go back to the chrome bag through `HostPartBody`.
 */
import { resolveParts } from '@shared/registries/moduleParts';
import { appBag, chromeBag } from '@shared/registries/templateBag';
import { chromeComponentRegistry } from '@solid/registries/componentRegistry';
import type { SchemaNode } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { spaceSettingsPanel } from '@we/template-shell';
import { createMemo } from 'solid-js';

import { useStore } from '../stores/useStore';

/** What a space's settings open in when the app brings no panel of its own. */
export const WE_SPACE_PANEL: SchemaNode = spaceSettingsPanel;

export function SpacePanel() {
  const templateStore = useStore('templateStore');
  const body = createMemo(() => {
    const own = templateStore.appSpacePanel();
    const bag = own ? appBag() : chromeBag();
    if (!bag) return null;
    const expanded = resolveParts(own ?? WE_SPACE_PANEL);
    const node = Array.isArray(expanded)
      ? { type: 'Column', props: { width: '100%', height: '100%' }, children: expanded }
      : expanded;
    return RenderSchema({ node, stores: bag, registry: chromeComponentRegistry });
  });
  return <>{body()}</>;
}

export default SpacePanel;
