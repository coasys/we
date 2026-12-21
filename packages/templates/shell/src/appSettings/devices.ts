/**
 * Devices: where you are signed in, and this device.
 */
import type { RouteSchema } from '@we/schema-shared';

import { settingsPages } from '../Settings.schema.ts';
import { sharedArea } from './parts.ts';

export const devicesArea: Omit<RouteSchema, 'path'> = sharedArea([{ page: settingsPages.devices }]);
