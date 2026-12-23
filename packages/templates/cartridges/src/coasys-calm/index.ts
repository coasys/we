/**
 * Coasys Calm: mockups of a calmer Coasys, as a cartridge. See `README.md`.
 *
 * Two cartridges share everything but the look: `coasysCalm` wears the light theme, `coasysCalmDark`
 * the dark one, so `fixture coasys-calm` and `fixture coasys-calm-dark` give each look's fixture
 * without a change to anything in WE.
 */
import type { Cartridge } from '../cartridge.ts';
import { conversationShapes, conversationTopicWorkflow, deliveryWorkflow } from '../coasys/conversation.ts';
import { calmSpace } from './screens.ts';
import { coasysGlowDark, coasysGlowLight } from './themes.ts';

const make = (id: string, mode: 'light' | 'dark'): Cartridge => ({
  id,
  name: 'Coasys Calm',
  description: 'Mockups of a calmer Coasys: one graph, with everything on top of it.',
  spaceTemplate: calmSpace(`${id}-space`, mode),
  views: [],
  theme: mode === 'light' ? coasysGlowLight : coasysGlowDark,
  themes: [mode === 'light' ? coasysGlowDark : coasysGlowLight],
  shapes: conversationShapes,
  workflows: [conversationTopicWorkflow, deliveryWorkflow],
  modules: ['graph', 'call', 'transcribe'],
  display: 'ours',
  sample: {
    space: { name: 'October pilot', description: 'Planning the October pilot with the Riverside team' },
    agents: [
      { did: 'did:agent:calm-ana', firstName: 'Ana', handle: 'ana' },
      { did: 'did:agent:calm-josh', firstName: 'Josh', handle: 'josh' },
      { did: 'did:agent:calm-nico', firstName: 'Nico', handle: 'nico' },
    ],
    records: [],
    route: '/mock/holarchy',
  },
});

export const coasysCalm: Cartridge = make('coasys-calm', 'light');
export const coasysCalmDark: Cartridge = make('coasys-calm-dark', 'dark');
