/**
 * Everyday: the blocks most communities need before anything else. Jobs, a rota, shifts to fill,
 * decisions, things to borrow, rooms, ideas to vote on, a programme, a course and a front door, as thirty-one parts
 * that work alone and eight pages made of them.
 */
import type { Cartridge } from '../../cartridge.ts';
import type { Example } from '../example.ts';
import { blocks } from './blocks/index.ts';
import { agents, records, shapes } from './model.ts';
import { toPart } from './part.ts';
import { everydaySpace } from './space.ts';
import { everydayStarter } from './starter.ts';
import { lantern, ledger, noticeboard } from './themes.ts';
import { views } from './views.ts';

export const everydayCartridge: Cartridge = {
  id: 'everyday',
  name: 'Everyday',
  description:
    'A hub for a group that runs something together: jobs, a rota, decisions, things to borrow, rooms and a programme.',
  spaceTemplate: everydaySpace,
  views,
  theme: noticeboard,
  themes: [ledger, lantern],
  shapes,
  modules: [],
  display: 'theirs',
  starters: [everydayStarter],
  sample: {
    space: { name: 'The Old Dairy', description: 'A hall that belongs to whoever turns up' },
    agents,
    records,
    route: '/space/preview-everyday/today',
  },
};

export const everyday: Example = {
  cartridge: everydayCartridge,
  labels: {
    archetype: ['dashboard', 'tracker', 'rota', 'landing page', 'course'],
    community: ['co-op', 'village hall', 'studio', 'volunteer group', 'club', 'class'],
    mood: ['friendly', 'clear', 'bold'],
    density: 'balanced',
  },
  note: [
    'The everyday blocks: start here for anything a group does together, and take the ones it needs. Each reads its own records and offers its own way to add one, so it works alone on any page and in any theme.',
    'The design has few rules, kept everywhere. Lists hang from one strong rule with hairlines between rows, and only things that can be answered get a card. One band of the accent on a page, for the one thing that matters most. Colour says something: red is late or short, yellow is today, green is done. Figures are set large in the display face, and everything else stays quiet.',
    'A record with no picture gets a patch: two tones and a curve worked out from its id, the same wherever it is drawn. Laid together they make the quilt on the welcome page.',
    'Three looks come with it: Noticeboard (cool white, cobalt, marigold), Ledger (celadon stock, oxblood, hairlines, a serif) and Lantern (aubergine, apricot and mint, big soft corners).',
  ].join('\n\n'),
  credit:
    'Designed for WE. The faces are open-licence (SIL OFL): Bricolage Grotesque, Instrument Sans, Young Serif and Figtree.',
  parts: blocks.map(toPart),
};
