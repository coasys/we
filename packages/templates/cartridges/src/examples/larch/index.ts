/**
 * Larch House: a housing co-op of twelve flats, where the front of the building shows how everybody
 * answered. Decisions go through a real workflow; chores and thanks are the Everyday kit's.
 */
import type { Cartridge } from '../../cartridge.ts';
import type { Example } from '../example.ts';
import { partsFrom } from '../slackwater/part.ts';
import { blocks } from './blocks.ts';
import { agents, houseDecision, records, runs, shapes } from './model.ts';
import { larchSpace } from './space.ts';
import { larchStarter } from './starter.ts';
import { lightsOn } from './theme.ts';
import { views } from './views.ts';

export const larchCartridge: Cartridge = {
  id: 'larch',
  name: 'Larch House',
  description: 'A housing co-op that decides together: the house as a chart of who agrees, chores, and a repairs fund.',
  spaceTemplate: larchSpace,
  views,
  theme: lightsOn,
  shapes,
  workflows: [houseDecision],
  modules: [],
  display: 'theirs',
  starters: [larchStarter],
  sample: {
    space: { name: '40 Larch Road', description: 'Twelve flats, one front door' },
    agents,
    records,
    runs,
    route: '/space/preview-larch/house',
  },
};

export const larch: Example = {
  cartridge: larchCartridge,
  labels: {
    archetype: ['decision making', 'governance', 'dashboard', 'rota'],
    community: ['co-op', 'housing', 'residents’ association', 'shared house', 'collective'],
    mood: ['warm', 'characterful', 'calm'],
    density: 'balanced',
  },
  note: [
    'For a group small enough to know each other that has to agree on things. Start here when people ask how to decide together: the decision goes through a workflow, so it is talked over, then put to everybody, then settled by their votes, and no button can skip a step.',
    'The idea is to draw the people who decide as what they share. Here that is a building with a window for each flat, lit by its resident’s answer. Who has not been asked yet is as plain as who objects, which a count never shows. A crew could be seats in a boat and a choir could be places on a stage: keep one mark for each person in a place they would recognise, and the same four states.',
    'Four marks carry the whole design: lit for yes, half lit for standing aside, red for an objection and dark for no answer. They are the house, its key and every small strip. Yellow and red are used for nothing else.',
    'An objection always comes with its reason, shown beside the question, because the rest of the house has to answer it. The numbered book is where a decision goes to be found again.',
  ].join('\n\n'),
  credit: 'Designed for WE. The faces are open-licence (SIL OFL): Besley and Hanken Grotesk.',
  parts: blocks.map(partsFrom('larch', records)),
};
