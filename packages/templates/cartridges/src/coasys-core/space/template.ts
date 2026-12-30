import type { TemplateSchema } from '@we/schema-shared';

import { coasysSpace } from '../../coasys/space/template.ts';
import { CALL_LOCALS, callDock, callLeft, callRight } from './call.ts';
import { CANVAS_LOCALS, CANVAS_QUERIES, canvasGraph, kindChips, makers, tools } from './canvas.ts';
import { cardPanel, dnaPanel, pageSlot } from './panels.ts';
import { mountedView } from './views.ts';

/**
 * A Coasys Core space: its canvas, with panels over it.
 *
 * The canvas (`canvas.ts`) is the whole window under the app's bar and stays mounted. Over it, placed
 * absolutely, are a left panel, a right panel and a page (`panels.ts`): the left holds the Social DNA
 * while the bar's DNA button is pressed, the right the card pressed on the canvas, and the page what
 * takes the whole window — a record's own page — until it is closed. Each side holds one panel at most.
 *
 * Nothing else is drawn: no tree, no lanes, no view bar. Views on the bar, calls, the DNA editor and
 * the space's settings are later steps, each into one of these slots.
 */
export const coasysCoreSpace: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'coasys-core-space',
  meta: {
    name: 'Coasys Core',
    description: 'A space as one canvas, with its panels over it.',
    icon: 'graph',
    // What the Coasys space reads: the same host contracts, and the same modules for what a call finds.
    // Plus WE's layout, whose `narrowWindow` the call panel reads to keep the call reachable on a phone.
    requires: {
      ...coasysSpace.meta.requires,
      contracts: { ...coasysSpace.meta.requires?.contracts, 'we://app/layout': '^0.1' },
    },
    // It fills the window, and the canvas scrolls inside itself: no room kept for a page scrollbar.
    scrollsWithin: true,
    // The call shows in the panels (`call.ts`): no call page to go to, no floating call window.
    callsInPlace: true,
    recordViews: coasysSpace.meta.recordViews,
  },
  type: 'Column',
  props: { position: 'relative', width: '100%', height: '100%', bg: 'page', overflow: 'hidden' },
  $localState: { ...CANVAS_LOCALS, ...CALL_LOCALS },
  $queries: {
    ...CANVAS_QUERIES,
    // The reactions a reply can carry, which the thread under a card reads.
    signalTypes: { entity: 'SignalType', subscribe: true },
    // The card on screen: the record the address names, with its reactions and the size of its thread.
    card: {
      entity: { $: 'navigation.params.cardType' },
      where: { id: { $: 'navigation.params.card' } },
      limit: 1,
      include: { signals: true, $replies: { from: 'thread', count: true, where: { kind: 'reply' } } },
      when: { $: 'navigation.params.card' },
    },
  },
  children: [
    canvasGraph,
    kindChips,
    tools,
    dnaPanel,
    cardPanel,
    callLeft,
    callRight,
    mountedView,
    pageSlot,
    // Last, and above the pages: a call this agent is in is never out of reach.
    callDock,
    ...makers,
  ],
  routes: [
    { path: '/', type: 'Column' },
    { path: '*', redirect: './' },
  ],
};
