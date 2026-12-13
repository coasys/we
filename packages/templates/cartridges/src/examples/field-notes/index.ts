/**
 * Field Notes: a community journal laid out like a printed one.
 */
import type { Cartridge } from '../../cartridge.ts';
import type { Example } from '../example.ts';
import { agents, records, shapes } from './model.ts';
import { fieldNotesParts } from './parts.ts';
import { fieldNotesSpace } from './space.ts';
import { fieldNotesTheme } from './theme.ts';
import { archiveView } from './views/archive.ts';
import { frontView } from './views/front.ts';
import { readView } from './views/read.ts';

export const fieldNotesCartridge: Cartridge = {
  id: 'field-notes',
  name: 'Field Notes',
  description: 'A community journal for a mapping collective: an issue of named slots, an archive and a reader.',
  spaceTemplate: fieldNotesSpace,
  views: [frontView, archiveView, readView],
  theme: fieldNotesTheme,
  shapes,
  modules: [],
  display: 'theirs',
  sample: {
    space: { name: 'Field Notes', description: 'Unmapped ground & field obsessive' },
    agents,
    records,
    route: '/space/preview-field-notes/issue',
  },
};

export const fieldNotes: Example = {
  cartridge: fieldNotesCartridge,
  labels: {
    archetype: ['journal', 'magazine'],
    community: ['mapping collective', 'field club', 'research group'],
    mood: ['editorial', 'raw', 'printed'],
    density: 'dense',
  },
  note: [
    'A printed journal on screen: grey newsprint, black ink, and three faces that each do one job — a condensed grotesque set huge and tight for headlines, a narrow condensed for labels and links, a mono for every kicker, date and caption — with Georgia only for reading copy.',
    'The front page is an issue rather than a feed. An Issue record names the dispatch in each slot (cover, interview, signal, essay…), so an editor arranges the page by choosing records, and the columns keep their unequal widths (2.06 : 0.96 : 1.04) under a die-cut masthead.',
    'Plates print in grey or in colour per record (a hash of its id), and every grey plate prints in colour under the pointer: the one hover the whole design repeats.',
    'On a phone the columns are dealt into one sequence with pairs, not stacked column by column. The archive keeps its discipline, search and layout in the address; the reader alternates plate sides chapter by chapter.',
  ].join(' '),
  credit:
    'Studied from the UNK journal (unk-journal.mrdylantull.chatgpt.site), replicated with its author’s permission: wordmark replaced, content rewritten for a mapping collective, plates generated. Headline, label and mono faces are open-licence WOFF subsets carried in the theme.',
  parts: fieldNotesParts,
};
