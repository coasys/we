/**
 * Account: your profile, signing in and recovery, and your plan.
 */
import type { RouteSchema } from '@we/schema-shared';

import { changeHostAction, logOutAction } from '../AccountSettingsPages.ts';
import { settingsPages } from '../Settings.schema.ts';
import { panelCard } from '../spaces/panelParts.ts';
import { sharedArea } from './parts.ts';

export const accountArea: Omit<RouteSchema, 'path'> = sharedArea([
  { page: settingsPages.profile },
  { page: settingsPages.security },
  { page: settingsPages.plan },
  // What the foot of Settings' nav holds: moving to another host, and logging out.
  { page: { sections: [panelCard({ children: [changeHostAction, logOutAction] })] } },
]);
