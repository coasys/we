import type { SchemaProp } from '@we/schema-shared';

/**
 * Open the app's Library on one of its shelves (`views`, `templates`, `themes`, `kits`…), from
 * anywhere: inside a space, a dialog, or a settings panel.
 *
 * The Library is a page of the shell (`marketplace`), not a route of the space on screen, so it is
 * opened the way the rail's Library button opens it. `~/examples` from inside a space resolves
 * against the space's own routes, finds nothing there, and leaves the person where they were.
 */
export function openLibrary(shelf?: string): SchemaProp[] {
  const path = shelf ? `/examples?show=${shelf}` : '/examples';
  return [{ $invoke: 'weApp.apps.deactivateApp' }, { $invoke: 'shell.openView', args: ['marketplace', path] }];
}
