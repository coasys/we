/**
 * What a space made from Everyday starts with: the three ways of being on something, a few chores and a
 * room to change, and the words for somebody new. Nothing that claims to have happened.
 */
import type { SpaceStarter } from '@we/schema-shared';

const involvement = (slug: string, name: string, semantic: string, reflexive: boolean, icon: string, on: string[]) => ({
  entity: 'InvolvementType',
  fields: { name, slug, semantic, reflexive, icon, appliesTo: on },
});
const words = (kind: string, title: string, textContent: string) => ({
  entity: 'CollectionBlock',
  fields: { kind, mode: 'document', title, textContent },
});

export const everydayStarter: SpaceStarter = {
  id: 'everyday-starter',
  name: 'Everyday',
  description:
    'Jobs, a rota, shifts, decisions, things to borrow and rooms to book, for a group that runs something together.',
  icon: 'house-line',
  settings: { defaultTemplateId: 'everyday', defaultThemeId: 'everyday-noticeboard' },
  policy: 'community',
  records: [
    involvement('going', 'Going', 'committed', true, 'check-circle', ['EventBlock']),
    involvement('can-come', 'Can make it', 'interested', true, 'calendar-check', ['DateOption']),
    involvement('wants', 'Wants this', 'interested', true, 'caret-up', ['Idea']),
    involvement('bringing', 'Bringing', 'committed', true, 'cooking-pot', ['ThingToBring']),
    involvement('on-it', 'On it', 'responsible', false, 'user-check', ['Project', 'Shift', 'TaskBlock']),
    words('step', 'Come to something', 'Anything on the calendar is open to everybody here.'),
    words('step', 'Take a small job', 'Pick one yourself from the rota or the job board.'),
    words('step', 'Have your say', 'Anybody can put something forward, and anybody can object.'),
    words(
      'question',
      'How do we decide things?',
      'Somebody puts it forward, everybody answers, and it passes when nobody objects.',
    ),
    { entity: 'Chore', fields: { title: 'Open up', icon: 'key', weekdays: [1, 2, 3, 4, 5] } },
    { entity: 'Chore', fields: { title: 'Bins out', icon: 'trash', weekdays: [2] } },
    { entity: 'Room', fields: { title: 'Main room' } },
  ],
};
