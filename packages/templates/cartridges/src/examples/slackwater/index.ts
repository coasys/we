/**
 * Slackwater: a festival on an island whose causeway is under the sea for most of the day. The tide
 * runs through every page, and everything else is the Everyday kit's.
 */
import type { Cartridge } from '../../cartridge.ts';
import type { Example } from '../example.ts';
import { blocks } from './blocks.ts';
import { agents, records, shapes } from './model.ts';
import { partsFrom } from './part.ts';
import { slackwaterSpace } from './space.ts';
import { slackwaterStarter } from './starter.ts';
import { highWater } from './theme.ts';
import { views } from './views.ts';

export const slackwaterCartridge: Cartridge = {
  id: 'slackwater',
  name: 'Slackwater',
  description: 'A music festival on a tidal island: the line-up, the programme, the crew, and when you can walk over.',
  spaceTemplate: slackwaterSpace,
  views,
  theme: highWater,
  shapes,
  modules: [],
  display: 'theirs',
  starters: [slackwaterStarter],
  sample: {
    space: {
      name: 'Slackwater',
      description:
        'The causeway to Holm is dry for two hours either side of low water. The rest of the time, nobody arrives and nobody leaves. That is when we play.',
    },
    agents,
    records,
    route: '/space/preview-slackwater/front',
  },
};

export const slackwater: Example = {
  cartridge: slackwaterCartridge,
  labels: {
    archetype: ['festival', 'event', 'schedule', 'landing page'],
    community: ['festival', 'gathering', 'conference', 'camp', 'music night'],
    mood: ['loud', 'bright', 'playful'],
    density: 'airy',
  },
  note: [
    'A festival’s pages: a front page like a poster, the programme by day and stage, the crew’s shifts and how to get there. Start here for anything that happens over a few days in one place.',
    'It is built around the one fact that rules the place, the tide, and that fact is data. A tide table is a list of high and low waters, and the curve, the gold hours when the road is dry, and even the width of each letter in the name are worked out from it. Gold always means you can walk, blue always means you cannot, and neither colour is used for anything else that could be read that way. A gathering with no sea should find its own ruling fact, the sun, the trains or the bread oven, and leave the tide out: every part here works without it.',
    'The display face does the shouting by changing width, not by adding more faces: short names are set wide and long ones narrow, so every act fills about the same line whatever it is called. Corners are square, nothing has a shadow, and there is one red, for the thing to press.',
    'On a phone the programme stops being a chart and becomes a running order, with the water down the side and the crossings written in among the sets.',
  ].join('\n\n'),
  credit: 'Designed for WE. The faces are open-licence (SIL OFL): Anybody and Hanken Grotesk.',
  parts: blocks.map(partsFrom('slackwater', records)),
};
