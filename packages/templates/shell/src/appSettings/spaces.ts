/**
 * Spaces & data: every space you are in, backups and record upgrades.
 */
import type { RouteSchema } from '@we/schema-shared';

import { settingsPages } from '../Settings.schema.ts';
import { sharedArea } from './parts.ts';

export const spacesArea: Omit<RouteSchema, 'path'> = sharedArea([{ page: settingsPages.spaces }]);
