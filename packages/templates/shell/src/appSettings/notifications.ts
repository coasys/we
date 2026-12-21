/**
 * Notifications: what you hear about, across every space.
 */
import type { RouteSchema } from '@we/schema-shared';

import { settingsPages } from '../Settings.schema.ts';
import { sharedArea } from './parts.ts';

export const notificationsArea: Omit<RouteSchema, 'path'> = sharedArea([{ page: settingsPages.notifications }]);
