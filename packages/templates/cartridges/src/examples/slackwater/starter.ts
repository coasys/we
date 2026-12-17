/**
 * What a space made from Slackwater starts with: the two ways of being in it, and words about the
 * crossing to change. The dates, the acts and the tide table are its own to write in.
 */
import type { SpaceStarter } from '@we/schema-shared';

const words = (kind: string, title: string, textContent: string) => ({
  entity: 'CollectionBlock',
  fields: { kind, mode: 'document', title, textContent },
});

export const slackwaterStarter: SpaceStarter = {
  id: 'slackwater-starter',
  name: 'Slackwater',
  description: 'A line-up, a programme by stage, shifts to fill, and a tide to plan around.',
  icon: 'waves',
  settings: { defaultTemplateId: 'slackwater', defaultThemeId: 'slackwater-high-water' },
  policy: 'community',
  records: [
    {
      entity: 'InvolvementType',
      fields: {
        name: 'Going',
        slug: 'going',
        semantic: 'committed',
        reflexive: true,
        icon: 'check-circle',
        appliesTo: ['EventBlock'],
      },
    },
    {
      entity: 'InvolvementType',
      fields: {
        name: 'On it',
        slug: 'on-it',
        semantic: 'responsible',
        reflexive: false,
        icon: 'user-check',
        appliesTo: ['Shift'],
      },
    },
    words('step', 'Come to the shore', 'Say where to park and who will meet people.'),
    words('step', 'Cross while it is dry', 'Say how far it is and how long it takes.'),
    words('step', 'Stay until it dries again', 'Say what happens if somebody has to leave.'),
    words('question', 'What if I miss the crossing?', 'Wait for the next one.'),
  ],
};
