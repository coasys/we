/**
 * The dialog a new space is made in: the app's own where the app in use brings one
 * (`templateStore.appCreateSpace`, accepted at what the app is drawn with), else WE's. Drawn through
 * `drawAppOrWe`, which switches bags between the two. Mounted while `shellStore.createSpaceOpen`
 * (`core:createSpace`).
 */
import type { SchemaNode } from '@we/schema-shared';
import { createSpaceDialog } from '@we/template-shell';
import { createMemo } from 'solid-js';

import { useStore } from '../stores/useStore';
import { drawAppOrWe } from './appOrWe';

/** What a space is made in when the app brings no dialog of its own. */
export const WE_CREATE_SPACE: SchemaNode = createSpaceDialog;

export function CreateSpaceDialog() {
  const templateStore = useStore('templateStore');
  const body = createMemo(() => drawAppOrWe(templateStore.appCreateSpace(), WE_CREATE_SPACE));
  return <>{body()}</>;
}

export default CreateSpaceDialog;
