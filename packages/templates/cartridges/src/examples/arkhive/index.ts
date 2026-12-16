/**
 * Arkhive: a tale told in zomes — voice, film, photographs and words, each with when and where it
 * happened — read as a map and a timeline, a daily hand, your own, and Mementer time.
 */
import { MEMENTER } from '@we/calendar';

import type { Cartridge } from '../../cartridge.ts';
import type { Example } from '../example.ts';
import { agents, records, runs, shapes, workflows } from './model.ts';
import { arkhiveParts } from './parts.ts';
import { arkhiveSpace } from './space.ts';
import { arkhiveTheme } from './theme.ts';
import { aboutView } from './views/about.ts';
import { cardView } from './views/card.ts';
import { gameView } from './views/game.ts';
import { mementerView } from './views/mementer.ts';
import { mineView } from './views/mine.ts';
import { recordView } from './views/record.ts';
import { roundView } from './views/round.ts';
import { spinView } from './views/spin.ts';
import { taleView } from './views/tale.ts';
import { tellerView } from './views/teller.ts';
import { todayView } from './views/today.ts';
import { yearsView } from './views/years.ts';
import { zomeView } from './views/zome.ts';

export const arkhiveCartridge: Cartridge = {
  id: 'arkhive',
  name: 'Arkhive',
  description:
    'A tale told in zomes: voice, film, photographs and words placed on a map and a timeline, a daily hand, answers, rounds, physical cards and Mementer time.',
  spaceTemplate: arkhiveSpace,
  // The four places first, in the order the frame names them; then the pages they open.
  views: [
    taleView,
    todayView,
    mineView,
    mementerView,
    yearsView,
    gameView,
    spinView,
    zomeView,
    cardView,
    recordView,
    roundView,
    tellerView,
    aboutView,
  ],
  theme: arkhiveTheme,
  shapes,
  workflows,
  modules: ['capture', 'globe', 'vis'],
  display: 'theirs',
  sample: {
    space: {
      name: 'The Regenaissance',
      description: 'A decade, gathered by the people who lived it.\n\nNothing is added after 2030.',
      // The space's own Mementer time, from the tale's first day.
      calendars: { mementer: { ...MEMENTER, epoch: '2020-01-01' } },
    },
    agents,
    records,
    runs,
    route: '/space/preview-arkhive/tale',
  },
};

export const arkhive: Example = {
  cartridge: arkhiveCartridge,
  labels: {
    archetype: ['archive', 'memory'],
    community: ['neighbourhood', 'friends', 'game players'],
    mood: ['playful', 'tactile', 'printed'],
    density: 'airy',
  },
  note: [
    'A shared memory kept as a game: everything somebody puts in is a zome — a voice recording, a short film, a photograph or a few words — with when and where it happened, drawn as a DIN-shaped card with a job in each corner (where it stands, what it holds, what it answers, who made it).',
    'One family, Archivo, does everything by weight and width; paper, ink and a single green for play, blue for now, sand for time that has passed. Controls are pills framed in 2px ink and cards are square.',
    'The tale is read in four places: a map and a zoomable timeline, today’s hand as a deck, your own, and the Mementer — a calendar of Games, Spins and Plays kept as data. Answers nest as stamps on the card they answer; a teller takes zomes into the tale through a workflow.',
  ].join(' '),
  credit:
    'Arkhive is a game and app by its author, rebuilt here with his permission to use its name and design. The tale, its players, places, pictures, sounds and film are generated stand-ins. Archivo (SIL OFL 1.1) is carried in the theme with its licence.',
  parts: arkhiveParts,
};
