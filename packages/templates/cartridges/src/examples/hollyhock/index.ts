/**
 * Hollyhock: a community's social space — a feed, chat in channels, events with RSVPs, and the people
 * in it. The sample is a community garden; nothing in the design is about gardens but its look.
 */
import type { Cartridge } from '../../cartridge.ts';
import type { Example } from '../example.ts';
import { agents, introductionShape, records, sampleSpace, signalTypes } from './model.ts';
import { parts } from './parts.ts';
import { hollyhockSpace } from './space.ts';
import { hollyhockStarter } from './starter.ts';
import { dusk, garden, paper } from './themes.ts';
import { chatView } from './views/chat.ts';
import { eventsView } from './views/events.ts';
import { homeView } from './views/home.ts';
import { membersView, notificationsView, profileView } from './views/people.ts';

export const hollyhockCartridge: Cartridge = {
  id: 'hollyhock',
  name: 'Hollyhock',
  description: 'A community’s social space: a feed, chat in channels, events with RSVPs and the people in it.',
  spaceTemplate: hollyhockSpace,
  views: [homeView, chatView, eventsView, membersView, notificationsView, profileView],
  theme: garden,
  themes: [paper, dusk],
  shapes: [introductionShape],
  modules: ['polls'],
  display: 'theirs',
  starters: [hollyhockStarter],
  sample: {
    space: sampleSpace,
    agents,
    signalTypes,
    records,
    route: '/space/preview-hollyhock/home',
  },
};

export const hollyhock: Example = {
  cartridge: hollyhockCartridge,
  labels: {
    archetype: ['social', 'feed', 'chat', 'events', 'directory'],
    community: ['neighbourhood group', 'club', 'community garden', 'collective'],
    mood: ['airy', 'warm', 'natural'],
    density: 'airy',
  },
  note:
    'An airy social space built from WE’s own kinds: posts, replies and reactions are CollectionBlocks and Signals, RSVPs are Involvements, a poll is the polls module’s, notifications are worked out from what is already there, and only how a member introduces themselves is a shape of its own. ' +
    'The look is three themes that pin every role the design names, so no component carries a colour: Garden (sage and leaf), Paper (cream and terracotta, serif headings) and Dusk (blue slate and mint). ' +
    'What makes it read as calm is restraint: one card style, pill controls, a single warm signal for what is new, and the media carrying the colour. GAPS.md lists what the design asks for that WE cannot yet say.',
  parts,
};
