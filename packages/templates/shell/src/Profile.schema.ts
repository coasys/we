import type { TemplateSchema } from '@we/schema-shared';
import { profileEditor, profilePage } from '@we/template-kit';

import { weProfileBody } from './profile/weProfile.ts';

/**
 * The profile view an app's chrome opens: the account's, under the settings cog. The page is the
 * kit's, shared with any view of somebody else's profile; here it is bound to the person using the
 * app, and editable.
 */
export const profileTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: { name: 'Profile', description: 'Agent profile page', icon: 'user' },
  type: '$agent',
  props: { did: { $: 'me.did' }, as: 'person' },
  children: [profilePage({ as: 'person', editable: 'true' })],
};

/**
 * WE's own profile page, opened where no app bundle is in use: yours, or the person the address
 * names (`?did=`). Drawn by `profile/weProfile.ts`, so an app keeps `profileTemplate` as it is.
 */
export const weProfileTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: { name: 'Profile', description: 'Agent profile page', icon: 'user' },
  type: '$agent',
  props: { did: { $: 'navigation.params.did ? navigation.params.did : me.did' }, as: 'person' },
  children: [weProfileBody],
};

/** The form on its own, for Settings → Profile. */
export { profileEditor };
