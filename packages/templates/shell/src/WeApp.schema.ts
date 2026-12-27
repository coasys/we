import type { TemplateSchema } from '@we/schema-shared';

import { PHONE_TAB_BAR, phoneTabBar } from './PhoneTabBar.schema';
import { RAIL_OPEN_WIDTH_PX, RAIL_WIDTH_PX } from './Sidebar.schema';

/**
 * WE's own app — the chrome around every space, as a template.
 *
 * The sidebar, placed as a host part: `host.sidebar` is WE's piece, drawn as it always was, and an
 * app of somebody's own can place it elsewhere, leave it out, open it up or replace it with nodes of
 * its own — the same keep / arrange / make it your own a module's parts offer. Every other piece of chrome — the editor's panels and bar, the
 * boot screen and its modals, module chrome, the safety prompts — the host draws whatever the app
 * says, since an app that left one out would break something it cannot see.
 *
 * Not the module rail (`host.rail`). It held the right edge with a button per module panel, the
 * design pickers and the panels toggle, and it was in the way more than it was used: the assistant,
 * opened from the top of the sidebar, opens a panel or changes a look when asked, and space settings
 * are behind the cog beside each space. The rail is still WE's part, for an app that wants it.
 *
 * Its frame is the collapsed sidebar's width on the left (`RAIL_WIDTH_PX`). Nothing holds the right edge, so a
 * panel docks against the window's edge there. On a phone the sidebar is a 56px bar across the top
 * while shut (`PHONE_BAR` in the sidebar), so its band moves there, and the phone's tabs hold a band
 * across the foot (`phoneTabBar`): Spaces, Messages, Activity and Search.
 *
 * `display: contents` at the root, as the shell's own chrome list has: every piece positions itself,
 * so the app's root must not be a box that anything is laid out in.
 *
 * Its theme is Dark: what somebody who has never chosen a theme wears while they are in this app.
 */
export const weApp: TemplateSchema = {
  schemaVersion: 2,
  type: 'Column',
  meta: {
    name: 'WE',
    description: 'WE’s own app: your spaces and the assistant on the left, panels on the right.',
    icon: 'app-window',
    role: 'app',
    themeId: 'dark',
    frame: { left: RAIL_WIDTH_PX, open: { left: RAIL_OPEN_WIDTH_PX }, narrow: { top: 56, bottom: PHONE_TAB_BAR } },
    offersActivity: true,
    offersMessages: true,
  },
  props: { styles: { display: 'contents' } },
  children: [{ type: '$part', props: { id: 'host.sidebar' } }, phoneTabBar],
};
