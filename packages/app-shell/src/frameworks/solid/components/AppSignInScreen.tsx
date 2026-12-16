/**
 * An installed app's own sign-in screen, drawn with the pre-sign-in bag.
 *
 * The boot-screen slot is drawn with the chrome bag, which is right for WE's screen and for a seed's,
 * and wrong for an app somebody installed. So when the app in use brings its own screen, the slot
 * holds this, and this draws the screen (`templateStore.appBootScreen`, accepted at the pre-sign-in
 * tier) with the bag lent for it. WE's sign-in form the screen places goes back to chrome through
 * `HostPartBody`, as any host part does.
 */
import { resolveParts } from '@shared/registries/moduleParts';
import { signInBag } from '@shared/registries/templateBag';
import { chromeComponentRegistry } from '@solid/registries/componentRegistry';
import { RenderSchema } from '@we/schema-solid';
import { createMemo } from 'solid-js';

import { useStore } from '../stores/useStore';

export function AppSignInScreen() {
  const templateStore = useStore('templateStore');
  const body = createMemo(() => {
    const screen = templateStore.appBootScreen();
    const bag = signInBag();
    if (!screen || !bag) return null;
    const expanded = resolveParts(screen);
    const node = Array.isArray(expanded)
      ? { type: 'Column', props: { styles: { display: 'contents' } }, children: expanded }
      : expanded;
    return RenderSchema({ node, stores: bag, registry: chromeComponentRegistry });
  });
  return <>{body()}</>;
}

export default AppSignInScreen;
