/**
 * Advanced: hosting, camera and microphone, the network, developer.
 */
import type { RouteSchema } from '@we/schema-shared';

import { settingsPages } from '../Settings.schema.ts';
import { sharedArea } from './parts.ts';

export const advancedArea: Omit<RouteSchema, 'path'> = sharedArea([
  { page: settingsPages.hosting, when: 'weApp.runtime.canManageHosting' },
  { page: settingsPages.camera, when: 'modules.call' },
  { page: settingsPages.network },
  { page: settingsPages.developer, when: 'weApp.session.devFeatures' },
]);
