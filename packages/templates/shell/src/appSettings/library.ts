/**
 * Library & modules: the app around every space, apps, templates and modules.
 */
import type { RouteSchema } from '@we/schema-shared';

import { settingsPages } from '../Settings.schema.ts';
import { sharedArea } from './parts.ts';

export const libraryArea: Omit<RouteSchema, 'path'> = sharedArea([
  { page: settingsPages.apps },
  { page: settingsPages.modules },
]);
