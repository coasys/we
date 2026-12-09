import type { TemplateSchema } from '@we/schema-shared';
import { canvasDelete, inspectorPanel, landmarksQuery } from '@we/template-kit';

import { CALL, CANVAS, canvasPane } from './canvas.ts';
import { IN_CANVAS, INSPECTOR_PANEL, VIEW_PARAM, viewSlot } from './paths.ts';
import { treeSection } from './tree.ts';
import { callPage, spaceRoutes } from './views.ts';

/**
 * A Coasys space: one tree and one view.
 *
 * The tree is a section in a home lane down the left — resizable from its inner edge and folded away
 * from its own header. It is `fixed`, not breakable out into a panel: it is the space's only section,
 * so a tree floating free has nowhere to go but back, and leaves its lane empty meanwhile. Beside it
 * the view takes the rest: in Page mode, the page of whatever the tree has chosen — the Feed, the
 * workflows, a person, a record's own page (a call's is this template's; every other record gets the
 * host's); in Canvas mode, the space's canvas with that chosen thing in focus.
 *
 * On a narrow screen the lane takes the whole width, so the tree is what a phone opens on; folding it
 * shows the view.
 *
 * The lane on the right is the same shape, and holds two panels taking turns in one place, as tabs:
 * the kit's inspector, for whatever the address names (`card`, `cardType`) — a card pressed on the
 * canvas, a definition chosen in the tree or on the vocabulary map — and the space's own settings,
 * which the gear in the tree's header opens. Whichever was opened last is in front. Both start
 * closed, and the lane folds while neither is open, so it slides in when one opens and out when the
 * last closes; there in Page mode too, beside whatever page is open. On a phone it opens over the
 * tree, the whole width, and its close puts the tree back (`PanelLane`'s `foldEmpty`).
 */

/** The call the inspected card was found in, as the card names it. */
const FOUND_IN = 'first(local.card).extractedFrom.id ?? first(local.card).extractedFrom';

/**
 * The canvas the inspected card is on: a call's own for what was found in it, which the space's canvas
 * draws only inside the call's node, and otherwise the space's. Read from the card rather than from the
 * call view, whose state the panel cannot see.
 */
const CARD_CANVAS = { $: `local.inspectorCalls.find(c, c.id == (${FOUND_IN})).id ?? (${CANVAS.$})` };

/** Put the inspector away: nothing chosen, and its panel closed. */
const CLOSE_INSPECTOR = [
  { $invoke: 'navigation.setParam', args: ['card', ''] },
  { $invoke: 'navigation.setParam', args: ['cardType', ''] },
  { $invoke: 'viewState.closeTemplatePanel', args: [INSPECTOR_PANEL] },
];
export const coasysSpace: TemplateSchema & { id: string } = {
  schemaVersion: 1,
  id: 'coasys-space',
  meta: {
    name: 'Coasys',
    description: 'A space as one tree and one view: its channels, calls, workflows and people beside what you chose.',
    icon: 'tree-structure',
    // Drawn inside the Coasys app, whose chrome is the host's `shell`: its gear and module launchers
    // open the host's views, so it needs a host that draws one.
    requires: {
      contracts: [
        'navigation',
        'view-state',
        'layout',
        'identity',
        'space-settings',
        'appearance',
        'vocabulary',
        'entities',
        'workflows',
        'history',
        'shell',
      ],
      functions: ['reactions', 'involvements', 'requirements', 'permissions', 'records'],
      modules: ['call', 'feed', 'transcribe', 'graph'],
    },
    // `grow` so the tree takes the lane's whole length and scrolls inside it, rather than stopping
    // where its rows do. `fixed`: see above.
    panels: [
      {
        id: 'tree',
        node: treeSection,
        title: 'This space',
        home: 'tree',
        snap: 'left',
        size: 'sm',
        grow: 1,
        fixed: true,
      },
      {
        id: INSPECTOR_PANEL,
        // A slot for any record: a view drawing one kind of record can stand in for the kit's
        // inspector while that kind is chosen. See `viewSlot`.
        node: viewSlot(
          'inspector',
          'Inspector',
          { subject: 'record' },
          "{ type: 'record', entity: navigation.params.cardType, id: navigation.params.card }",
          (() => {
            const panel = inspectorPanel({
              call: { $: CALL },
              empty: 'Choose something in the tree, or on the canvas, to look inside it.',
              close: CLOSE_INSPECTOR,
              workflowsPath: { $: '`${navigation.spacePath}/workflows`' },
              // The delete of the canvas the card is on, so its undo forgets the card (the tree view's own
              // undo is the page's).
              deleteRecords: canvasDelete(CARD_CANVAS),
            });
            /*
              What that delete reads, bound in the panel's own scope: the landmarks, which only the canvas
              pane bound, so that from here the key read as `canvas:` with no canvas; the space's calls; and
              where the card was found, which a class declaring no such relation answers only when asked.
            */
            const card = panel.$queries!.card;
            return {
              ...panel,
              $queries: {
                ...panel.$queries,
                ...landmarksQuery(),
                inspectorCalls: { entity: 'CollectionBlock', where: { kind: 'call' }, select: ['title'] },
                card: { ...card, include: { ...card.include, extractedFrom: { select: ['id'] } } },
              },
            };
          })(),
        ),
        title: 'Inspector',
        home: 'inspector',
        snap: 'right',
        size: 'sm',
        grow: 1,
        fixed: true,
        // One place with the settings, as tabs; closed until something is chosen.
        order: 0,
        open: false,
      },
      /*
        The space's settings — the host's panel, not this template's — placed in the same place. The
        gear opens it, as it does anywhere; here it opens beside the view, flush, rather than as a
        window on the edge. Not opened on arrival.
      */
      {
        id: 'settings',
        module: 'shell',
        title: 'Space settings',
        home: 'inspector',
        snap: 'right',
        // The lane's height, so a long tab scrolls inside it: a section that does not grow is as long as its content.
        grow: 1,
        order: 0,
        fixed: true,
        open: false,
      },
    ],
    recordViews: { 'CollectionBlock:call': callPage },
    // Page or Canvas is how the space is being looked at, so it comes along wherever the tree goes.
    keepParams: [VIEW_PARAM],
  },
  type: 'Row',
  props: { bg: 'page', width: '100%', height: '100%' },
  children: [
    /*
      Both lanes are painted as the app's chrome, with a line along the edge facing the view. The
      lane paints, not its sections: the right one holds the host's settings as well as the
      inspector, and a flush section paints nothing of its own.
    */
    {
      type: '$panels',
      props: {
        lane: 'tree',
        width: '280px',
        minWidth: '220px',
        resize: 'end',
        bg: 'chrome',
        borderRight: '1px solid border',
      },
    },
    {
      type: 'Column',
      // Clipped: on a phone a lane covering the row squeezes the view to nothing, and its page must
      // not draw over that lane. The full-window thread is fixed, so the clip does not reach it.
      props: { flex: '1', minWidth: '0', height: '100%', overflow: 'hidden' },
      // Page or Canvas — see `canvas.ts`. The canvas is drawn here rather than as a route, so it stays
      // mounted while the tree's choice changes; the address still changes as the tree is used, and
      // the pages come back as they were when the mode does.
      children: [{ type: '$if', props: { condition: { $: IN_CANVAS }, then: canvasPane, else: { type: '$routes' } } }],
    },
    {
      type: '$panels',
      props: {
        lane: 'inspector',
        width: '340px',
        minWidth: '280px',
        resize: 'start',
        foldEmpty: true,
        bg: 'chrome',
        borderLeft: '1px solid border',
      },
    },
  ],
  routes: spaceRoutes,
};
