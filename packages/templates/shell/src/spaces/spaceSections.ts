/**
 * The sections of a space's settings, one at a time, for an app that arranges them its own way.
 *
 * WE's hub (`SpaceHub.schema.ts`) and the tabbed panel (`SpaceSettingsPanel.schema.ts`) place the same
 * nodes in their own order. An app's space settings that wants a different arrangement (the calm
 * Coasys app's panel) takes them from here rather than writing them again, so a fix to a section
 * reaches every arrangement. Each reads the row `space` — one of `shell.spaces` — so it is placed
 * inside a `$each` over that list, as `spaceSettingsBody` does.
 */
export { dangerZone as spaceLeaveOrDelete } from './SpaceHub.schema.ts';
export { hero as spaceAbout } from './SpaceOverview.ts';
export { spaceMembersSection, spacePeopleSection, spaceRulesSection } from './SpacePeople.ts';
export { autoInterpretSection, callSettingsSection, shareSection } from './SpaceSettings.ts';
