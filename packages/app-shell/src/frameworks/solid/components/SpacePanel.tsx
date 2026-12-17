/**
 * The body of the space-settings dock: the app's own panel where the app in use brings one
 * (`templateStore.appSpacePanel`, accepted at what the app is drawn with), else WE's. Drawn through
 * `drawAppOrWe`, which switches bags between the two.
 */
import type { SchemaNode } from '@we/schema-shared';
import { spaceHubPanel } from '@we/template-shell';
import { createMemo } from 'solid-js';

import { useStore } from '../stores/useStore';
import { drawAppOrWe } from './appOrWe';

/** What a space's settings open in when the app brings no panel of its own. */
export const WE_SPACE_PANEL: SchemaNode = spaceHubPanel;

export function SpacePanel() {
  const templateStore = useStore('templateStore');
  const body = createMemo(() => drawAppOrWe(templateStore.appSpacePanel(), WE_SPACE_PANEL));
  return <>{body()}</>;
}

export default SpacePanel;
