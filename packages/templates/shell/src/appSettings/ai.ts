/**
 * AI & connections: models and connected apps.
 */
import type { RouteSchema } from '@we/schema-shared';

import { settingsPages } from '../Settings.schema.ts';
import { sharedArea } from './parts.ts';

export const aiArea: Omit<RouteSchema, 'path'> = sharedArea([
  { page: settingsPages.ai, when: 'weApp.ai.canManageAi' },
  { page: settingsPages.connections, when: 'weApp.runtime.canManageApps' },
]);
