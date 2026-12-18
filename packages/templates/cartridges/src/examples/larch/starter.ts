/**
 * What a house made from Larch House starts with: how it decides, which comes with the example's own
 * workflow, and two chores to change. Flats, proposals and money are the house's own.
 */
import type { SpaceStarter } from '@we/schema-shared';

export const larchStarter: SpaceStarter = {
  id: 'larch-starter',
  name: 'Larch House',
  description: 'A house drawn from its flats, a way to decide together, chores that come round, and a shared fund.',
  icon: 'buildings',
  settings: { defaultTemplateId: 'larch', defaultThemeId: 'larch-lights-on' },
  policy: 'community',
  records: [
    { entity: 'Chore', fields: { title: 'Bins out', icon: 'trash', weekdays: [4] } },
    { entity: 'Chore', fields: { title: 'Sweep the stairs', icon: 'broom', weekdays: [6] } },
  ],
};
