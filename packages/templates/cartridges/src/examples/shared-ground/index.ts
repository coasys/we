/**
 * Shared Ground: a declaration site. One long page of principles, each over a living drawing, an
 * index in the rail that follows the reader, a sign-on form asked one question at a time, and the
 * people who have signed.
 */
import type { Cartridge } from '../../cartridge.ts';
import type { Example } from '../example.ts';
import { aboutView } from './about.ts';
import { agents, records, signatureShape } from './content.ts';
import { declarationView } from './page.ts';
import { parts } from './parts.ts';
import { sharedGroundSpace } from './space.ts';
import { grove, paper } from './theme.ts';

export const sharedGroundCartridge: Cartridge = {
  id: 'shared-ground',
  name: 'Shared Ground',
  description: 'A declaration to sign: principles over living drawings, a sign-on form and its signatories.',
  spaceTemplate: sharedGroundSpace,
  views: [declarationView, aboutView],
  theme: paper,
  themes: [grove],
  shapes: [signatureShape],
  modules: [],
  display: 'theirs',
  sample: {
    space: { name: 'Shared Ground', description: 'A declaration for a shared web of spaces' },
    agents,
    records,
    route: '/space/preview-shared-ground/declaration',
  },
};

export const sharedGround: Example = {
  cartridge: sharedGroundCartridge,
  labels: {
    archetype: ['declaration', 'manifesto', 'landing page'],
    community: ['movement', 'coalition', 'open-source project'],
    mood: ['calm', 'editorial', 'alive'],
    density: 'airy',
  },
  note: [
    'A page to read slowly and then sign: an introduction, five principles, the declaration itself, and a form that asks one question at a time. Use it for a manifesto, a charter or a pledge a community wants people to put their name to.',
    'Each principle is a whole screen with a living drawing behind it (`we-field`), so the principles read as chapters rather than a list. The rail down the left follows the reader: every section says when it reaches the reading line (`onInView`), the index lights the one being read and inks the rule under every one already read, and the small drawing in the rail turns to the chapter’s pattern. When the reader reaches the declaration the whole page floods to its inverse, the theme’s green.',
    'The type does most of the work: one light sans at display sizes, small mono capitals for every label, hairline rules and nothing else. Every word is a record (`CollectionBlock`s of kind `principle`, `declaration` and so on), so a community rewrites it without touching the layout, and a sixth principle gets a sixth drawing.',
  ].join('\n\n'),
  credit:
    'Studied from the Living Web declaration site by Julian Fleck (livingweb.apps.julianfleck.net), who were glad for the design to be learned from. The words here are our own.',
  parts,
};
