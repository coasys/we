import type { TemplateSchema } from '@we/schema-shared';
import { canvasDelete, inspectorPanel, landmarksQuery } from '@we/template-kit';

import { CALL, CANVAS } from './canvas.ts';
import { CLOSE_INSPECTOR, INSPECTOR_PANEL, openedOn, viewSlot } from './paths.ts';
import { treeSection } from './tree.ts';
import { callPage, spaceRoutes } from './views.ts';

/**
 * A Coasys space: one tree and one view.
 *
 * The tree is a section in a home lane down the left — resizable from its inner edge and folded away
 * from its own header. It is `fixed`, not breakable out into a panel: it is the space's only section,
 * so a tree floating free has nowhere to go but back, and leaves its lane empty meanwhile. Beside it
 * the view takes the rest: the page of whatever the tree has chosen — the Feed, the flows, the
 * canvas, a person, a record's own page (a call's is this template's; every other record gets the
 * host's). A row dragged out of the tree and dropped on a dock keeps its page there, as a panel that
 * navigates on its own (`page`), beside the main view's.
 *
 * On a narrow screen the lane takes the whole width, so the tree is what a phone opens on; folding it
 * shows the view.
 *
 * The lane on the right is the same shape, and holds two panels taking turns in one place, as tabs:
 * the kit's inspector, for whatever the address names (`card`, `cardType`) — a card pressed on the
 * canvas, a definition chosen in the tree or on the vocabulary map — and the space's own settings,
 * which the gear in the tree's header opens. Whichever was opened last is in front. Both start
 * closed, and the lane folds while neither is open, so it slides in when one opens and out when the
 * last closes; there beside whatever page is open. On a phone it opens over the
 * tree, the whole width, and its close puts the tree back (`PanelLane`'s `foldEmpty`).
 */

export const coasysSpace: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'coasys-space',
  meta: {
    name: 'Coasys',
    description: 'A space as one tree and one view: its channels, calls, workflows and people beside what you chose.',
    icon: 'tree-structure',
    // Drawn inside the Coasys app, whose chrome is the host's `shell`: its gear and module launchers
    // open the host's views, so it needs a host that draws one.
    requires: {
      catalogs: { core: '^1' },
      contracts: {
        navigation: '^0.5',
        'view-state': '^0.4',
        layout: '^0.2',
        identity: '^0.5',
        'space-settings': '^0.6',
        appearance: '^0.4',
        vocabulary: '^0.2',
        'record-types': '^0.6',
        workflows: '^0.6',
        history: '^0.1',
        shell: '^0.8',
        'we://app/bundles': '^0.1',
        'we://app/content': '^0.1',
        'we://app/recordTypes': '^0.1',
        'we://app/spaces': '^0.1',
        'we://app/themes': '^0.1',
      },
      functions: {
        reactions: '^0.1',
        involvements: '^0.1',
        requirements: '^0.3',
        permissions: '^0.6',
        records: '^0.1',
      },
      modules: { call: '*', feed: '*', transcribe: '*', graph: '*' },
      // The faces on the tree's rows, and telling others which row this person is on.
      optionalModules: { live: '*' },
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
        /*
          Escape puts the inspector away while the keyboard is anywhere in it: on the panel itself (a
          press inside focuses it, `tabIndex: -1`) or in one of its fields, which gives up its edit with
          the panel. Around the slot rather than in the kit's panel, so a bundle's own view standing in
          for the inspector closes the same way. A key in a field elsewhere never reaches it: key events
          go to the focused element's ancestors only.
        */
        node: {
          type: 'Column',
          props: {
            width: '100%',
            height: '100%',
            // The whole lane, so a press anywhere in it lands here and not on the host around it.
            flex: '1',
            tabIndex: -1,
            onKeyDown: { $if: { condition: { $: "event.key == 'Escape'" }, then: CLOSE_INSPECTOR } },
          },
          children: [
            // A slot for any record: a view drawing one kind of record can stand in for the kit's
            // inspector while that kind is chosen. See `viewSlot`.
            viewSlot(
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
                  // The delete of the canvas the card was opened from, so that canvas's undo forgets the card
                  // (the tree view's own undo is the page's).
                  deleteRecords: canvasDelete({ $: openedOn(CANVAS.$) }),
                });
                // The landmarks bound in the panel's own scope, so that delete can name the space's canvas;
                // only the canvas pane bound them, and from here the key read as `canvas:` with no canvas.
                return { ...panel, $queries: { ...panel.$queries, ...landmarksQuery() } };
              })(),
              // A record whose shape has a view that suits a panel (a work item) is looked into with that page.
              { byShape: true },
            ),
          ],
        },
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
        A page of this space, kept open where it was dropped. A row of the tree dragged out of it opens
        one on release (`viewState.dragPanel('page', { path, query }, pointer, { title })`), at the snap
        point or lane edge under the pointer; released over none, nothing opens. One instance per page:
        dragging or pressing a page already here moves or raises it. Its `$page` has an address of its
        own, so what is done inside it moves it and leaves the main view where it was. No `home`: it
        starts wherever the drag drops it.
      */
      {
        id: 'page',
        node: { type: '$page', props: { path: { $: 'panel.inputs.path' }, query: { $: 'panel.inputs.query' } } },
        // Each instance is titled by what it shows: the drag names it (`dragPanel`'s `title`).
        title: 'Page',
        snap: 'right',
        size: 'md',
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
      // The page the address names — the canvas is one of them, see `canvas.ts`.
      children: [{ type: '$routes' }],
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
