/**
 * What the browser harness can mount.
 *
 * A scenario is the real schema — the same fragment or template the app renders, imported rather
 * than restated — plus the rows a seeded backend should answer with. Nothing here describes layout;
 * the assertions live beside the cases, so one scenario can be measured several ways.
 */
import { bundlePieces } from '@shared/bundles/bundlePieces';
import { defaultSocialDna, socialDnaEntry, socialDnaList } from '@shared/bundles/socialDna';
import { resolveParts } from '@shared/registries/moduleParts';
import { provenanceOf } from '@shared/stores/BundleStore';
import { createHosting, HOSTING_PUBLIC_URL_KEY } from '@shared/stores/runtime/hosting';
import { createHostingServer } from '@shared/stores/runtime/hostingServer';
import type { ExecutorConfig, HostingAdminPort, RuntimeAdminPort } from '@we/backend-shared';
import { ToastContainer, toastService } from '@we/components/solid';
import { type CaptureItem, createCaptureStore, indexedDbStorage } from '@we/module-capture';
import { feedView } from '@we/module-feed';
import { GRAPH_LIBRARY_PARTS } from '@we/module-graph';
import { markAction, markState, memberKind } from '@we/module-shared';
import { createTranscribeStore, interpretationTargets, transcriptLines } from '@we/module-transcribe';
import { LIBRARY_PARTS, ringChart, sampleActivity, sampleRoadmap, sampleTimeline, seasonsWheel } from '@we/module-vis';
import { solidReactivity } from '@we/reactivity-solid';
import {
  cardFace,
  cardShell,
  confirmModal,
  lineComposer,
  panelScroll,
  railGroup,
  railItem,
  railShell,
  stampFrame,
  timeline,
  timelineMoreAt,
  timelineOrder,
} from '@we/schema-kit';
import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';
import { expandViewSlots } from '@we/schema-shared';
import {
  discussionSection,
  foldingSectionLabel,
  profilePage,
  signalDisplay,
  spaceImageChange,
  TREE_LEAD,
  treeRow,
} from '@we/template-kit';
import {
  activityTemplate,
  assistantHeader,
  bootScreen,
  bundlePrompt,
  createSpaceModal,
  hostModeTemplate,
  landingPageTemplate,
  messagesTemplate,
  phoneTabBar,
  safeModeBanner,
  settingsTemplate,
  sidebar,
  spaceGate,
  spaceSettingsPanel,
  themeSwatch,
} from '@we/template-shell';
import { CALL_CHROME_BAND, themeLabTemplate, TREE_LOCALS, TREE_QUERIES, treeStrip } from '@we/template-showcase';
import { boardsView } from '@we/template-views';
import {
  SHOWCASE_THEME_PRESETS,
  THEME_PRESETS,
  type ThemeOverrides,
  themeSides,
  withThemeSide,
} from '@we/themes/presets';
import { createComponent, createSignal } from 'solid-js';
import { render } from 'solid-js/web';

import coasysBundle from '../../../../bundles/coasys.bundle.json';
import exampleArkhive from '../../../../bundles/examples/arkhive.example.json';
import exampleEveryday from '../../../../bundles/examples/everyday.example.json';
import exampleFieldNotes from '../../../../bundles/examples/field-notes.example.json';
import exampleHollyhock from '../../../../bundles/examples/hollyhock.example.json';
import exampleLarch from '../../../../bundles/examples/larch.example.json';
import exampleSharedGround from '../../../../bundles/examples/shared-ground.example.json';
import exampleSlackwater from '../../../../bundles/examples/slackwater.example.json';
import fieldGuideBundle from '../../../../bundles/field-guide.bundle.json';
import projectManagementBundle from '../../../../bundles/project-management.bundle.json';
import toolLibraryBundle from '../../../../bundles/tool-library.bundle.json';
import { createAd4mHostingAdmin } from '../../../backend-system/ad4m/src/hostingAdminAdapter';
// By path: the config translation alone, without the SDK the package index brings.
import {
  isAgentKey,
  LEDGER_ADDRESS_HINT,
  LEDGER_CURRENCY,
  LEDGER_UNIT,
  meteredOperations,
  toHostingBalance,
  toHostingHistory,
} from '../../../backend-system/ad4m/src/hostingLedger';
import { serverSettingsFrom, serverSettingsWrite } from '../../../backend-system/ad4m/src/hostingServerConfig';
// By path: the app shell does not depend on `@we/messages`, and a scenario only needs its reader.
import { lineContent } from '../../../module-system/messages/src/index.ts';
import { viewBar } from '../../../templates/cartridges/src/coasys/space/bar.ts';
import { callCanvasPane, callEditing, canvasPane } from '../../../templates/cartridges/src/coasys/space/canvas.ts';
import { treeSection } from '../../../templates/cartridges/src/coasys/space/tree.ts';
import {
  callBarAside,
  callPage,
  PANES_STATE,
  spaceRoutes,
} from '../../../templates/cartridges/src/coasys/space/views.ts';
import {
  circumpunct,
  holdingGlyph,
  keyGlyph,
  makerSeal,
  standingGlyph,
} from '../../../templates/cartridges/src/examples/arkhive/marks.ts';
import { devicesPage } from '../../../templates/shell/src/AccountSettingsPages.ts';
import { brandMark } from '../../../templates/shell/src/brandMark.ts';
import { hostedUsersSection, hostingSection } from '../../../templates/shell/src/HostingSettings.schema.ts';
import {
  billingPage,
  coasysAccountPage,
  executorPage,
  platformAccountLocalState,
  platformPlans,
} from '../../../templates/shell/src/PlatformSettingsPages.ts';
import { executorSettings, executorSettingsLocalState } from '../../../templates/shell/src/RuntimeSettings.schema.ts';
import { channelList } from '../../../templates/views/src/views/FluxView/ChannelList.ts';
import { smtpCredential } from '../../src/frameworks/solid/credential';
import { custodyDevice, deviceRows, servingDevice, UNNAMED_DEVICE } from '../../src/shared/identityRows';
import { overlaySurfaceStyle } from '../../src/shared/overlaySurface';
import { sharingPickerOptions } from '../../src/shared/sharingOptions';
import { createPlatformStore } from '../../src/shared/stores/PlatformStore';
import { deriveHostingDashboard } from '../../src/shared/stores/runtime/hostingDashboard';
import { summarizeEarnings } from '../../src/shared/stores/runtime/hostingEarnings';
import { derivePayoutView } from '../../src/shared/stores/runtime/hostingPayout';
import { meteredRateRows } from '../../src/shared/stores/runtime/hostingRates';
import { describeTransfer, reviewTransfer } from '../../src/shared/stores/runtime/hostingTransfer';
import { hostingUserRows, hostingUsersSummary } from '../../src/shared/stores/runtime/hostingUsersView';
import { hostingWalletView } from '../../src/shared/stores/runtime/hostingWalletView';

export interface Scenario {
  /** The schema to mount, exactly as the app would render it. */
  node: SchemaNode;
  /** Rows the in-memory backend answers with, by entity. */
  tables: Record<string, Record<string, unknown>[]>;
  /** How those rows relate, so a scoped query resolves the way it does against a real backend. */
  relations?: Record<string, Record<string, { type: 'hasOne' | 'hasMany'; target: string; foreignKey: string }>>;
  /** Host store members the schema reads. Merged over the harness's own defaults. */
  stores?: Record<string, unknown>;
  /**
   * `space` renders against the bag a space template is given — the tier's grants, and the gesture
   * gate enforcing — rather than the raw stores. For a scenario about the trust boundary.
   */
  bag?: 'space' | 'app';
  /**
   * `chrome` renders with the chrome registry, and lends the chrome bag over the scenario's stores as
   * the app does, for a tree that places one of WE's own parts (`HostPartBody`).
   */
  registry?: 'chrome';
  /** Lends the page's bag over the scenario's stores, for a tree that draws a template small (`TemplatePreview`). */
  pageBag?: boolean;
  /**
   * The app's own stores, for a component that reads them through `useStore` rather than the template
   * bag: the graph view, which reaches for datasets, layout and records as the app composes them.
   */
  hostStores?: Record<string, unknown>;
  /**
   * What a profiled interaction can do to this scenario beyond writing a row — for a surface whose
   * data arrives through a store rather than a query (`profile('act', [name, ...args])`).
   */
  actions?: Record<string, (...args: unknown[]) => void>;
  /** Run when the scenario is unmounted — for a fixture store that started timers. */
  dispose?: () => void;
}

/**
 * A comment thread in an inspector panel — the case this harness was built for.
 *
 * A long name and a comment with replies, which is the combination that crowds the byline: face,
 * name, time, a fold stub and a pair of controls, all on one line inside a panel.
 */
const discussionThread = (): Scenario => ({
  node: {
    type: '$each',
    props: { items: [{ id: 'card-1', responses: ['r1'] }], as: 'row' },
    $queries: { signalTypes: { entity: 'SignalType', subscribe: true } },
    children: [discussionSection({ record: 'row' })],
  },
  /*
    `responses` is seeded on each row as well as being derivable from `parentId`, and that is a
    fidelity fix rather than belt and braces.

    On AD4M a relation's own ids arrive whether or not the query included it — a relation IS a link,
    so reading `count(row.responses)` costs nothing and every thread does it. The in-memory engine
    resolves a declared relation on demand and leaves no ids on the row, so `count` read zero, the
    nested level never rendered, and the harness quietly showed a one-reply thread while asserting
    about it. Seeded here so a scenario matches what the app is handed.
  */
  tables: {
    SignalType: [],
    CollectionBlock: [
      { id: 'card-1', parentId: null, author: 'did:me', createdAt: '2026-09-01T09:00:00Z', responses: ['r1'] },
      /*
        The reply is the VIEWER'S OWN, which is what puts the edit and delete controls on the line —
        they are gated on `author == me.did`, and faded rather than unmounted, so they take their
        room whether or not the pointer is anywhere near. A thread of other people's replies is the
        uncrowded case and says nothing about the crowded one.
      */
      {
        id: 'r1',
        // What the discussion composer writes, and what a thread draws.
        kind: 'reply',
        parentId: 'card-1',
        author: 'did:me',
        createdAt: '2026-09-01T10:00:00Z',
        editorState: [{ _type: 'block', style: 'normal', text: 'A reply with something under it' }],
        textContent: 'A reply with something under it',
        responses: ['r2'],
      },
      /*
        Childless, and the reason this scenario has a third row: folding is offered on every comment
        now, and the one worth checking is the one that has nothing to fold BUT itself.

        `textContent` is what the folded stub shows — the composition flattened to a line, which the
        record already carries for search and for a drag chip.
      */
      {
        id: 'r2',
        // What the discussion composer writes, and what a thread draws.
        kind: 'reply',
        parentId: 'r1',
        author: 'did:them',
        createdAt: '2026-09-01T11:00:00Z',
        /*
          A real composition, not `null`.

          The gutter line is `flex: 1` down the side of the comment's words, so a row with no words
          gives it nothing to stretch over and it measures 0 — which looks exactly like a line that
          is not being drawn. A scenario meant to judge whether the line is there has to give it
          something to run beside.
        */
        editorState: [{ _type: 'block', style: 'normal', text: 'A reply with nothing under it at all' }],
        textContent: 'A reply with nothing under it at all',
        responses: [],
      },
    ],
  },
  relations: {
    CollectionBlock: {
      responses: { type: 'hasMany', target: 'CollectionBlock', foreignKey: 'parentId' },
      respondsTo: { type: 'hasOne', target: 'CollectionBlock', foreignKey: 'parentId' },
    },
  },
  stores: {
    profileStore: {
      profiles: [
        { did: 'did:them', name: 'Theodora Fairweather', avatar: '' },
        // Two words, and long enough that the row genuinely runs short inside a panel. A name that
        // fits is a name that proves nothing.
        { did: 'did:me', name: 'Alexandra Whitfield', avatar: '' },
      ],
    },
  },
});

/**
 * One reaction at the size a thread draws it — the glyph and its count, side by side.
 *
 * Both are a size somebody chose and neither can be judged from the source: `we-icon`'s size inside
 * a `we-button` comes from the button's own `--we-context-icon-size`, and the count's comes from a
 * `fontSize` the component passes down. Whether either arrives is a question about the rendered box.
 */
const reactionControl = (): Scenario => ({
  node: {
    type: '$each',
    /*
      A signal on the record, because `compact` draws the types somebody has USED.

      Seeded on the row rather than as a table: on AD4M a relation's own rows arrive with the
      record, and the in-memory engine resolves a declared relation on demand and leaves nothing on
      it — the same fidelity gap the thread scenarios hit. A reaction row with no reactions is also
      not the row worth measuring.
    */
    props: {
      items: [{ id: 'card-1', signals: [{ signalTypeId: 'st-like', value: 1, author: 'did:them' }] }],
      as: 'row',
    },
    $queries: { signalTypes: { entity: 'SignalType', subscribe: true } },
    children: [signalDisplay({ record: 'row', mode: 'compact', inline: true, size: 'xs' })],
  },
  tables: {
    SignalType: [
      { id: 'st-like', name: 'Like', slug: 'like', icon: 'heart', mode: 'toggle', rangeMin: 0, rangeMax: 1 },
    ],
  },
});

/**
 * The inspector's provenance line: a glyph, a sentence, and a time that belongs in the sentence.
 *
 * "Added by you · 3 days ago" broke onto two rows with the panel half empty, which is the shape of
 * a BLOCK-level box sitting in a run of text rather than of a row running out of room — and the
 * difference between those two is invisible in the markup, because both are a `we-timestamp` inside
 * a `we-text`. Mounted at a width where there is plainly enough space, so a break is a verdict.
 */
const provenanceLine = (): Scenario => ({
  node: {
    type: 'Row',
    props: { gap: '100', ay: 'start', width: '100%' },
    children: [
      {
        type: 'Row',
        props: { fontSize: '100', height: '1lh', ay: 'center', flexShrink: '0' },
        children: [{ type: 'we-icon', props: { name: 'pencil-simple-line', size: 'xs', color: 'text-faint' } }],
      },
      {
        type: 'we-text',
        props: { variant: 'footnote', color: 'text-faint', flex: '1', minWidth: '0' },
        children: [
          'Added by you \u00b7 ',
          { type: 'we-timestamp', props: { value: '2026-09-17T09:00:00Z', relative: true, fontSize: '100' } },
        ],
      },
    ],
  },
  tables: {},
});

/**
 * The two count controls on a post card, side by side, at the size the feed draws them.
 *
 * A reaction and a comment count are the same object — a filled mark and how many — and they were
 * written in two languages, so they came out at different sizes, in different colours, answering
 * the pointer differently. Twice. `CountMark` is what both are now drawn with; this is the
 * assertion that says so in pixels rather than by reading two files.
 */
const countControls = (): Scenario => ({
  node: {
    type: '$each',
    props: {
      items: [
        {
          id: 'card-1',
          // Used, so `compact` draws it — see the reaction scenario for why it is seeded here.
          signals: [{ signalTypeId: 'st-like', value: 1, author: 'did:them' }],
          $responseCount: 3,
          $myComments: 0,
        },
      ],
      as: 'row',
    },
    $queries: { signalTypes: { entity: 'SignalType', subscribe: true } },
    children: [
      {
        type: 'Row',
        props: { ay: 'center', gap: '700' },
        children: [
          signalDisplay({ record: 'row', mode: 'compact', inline: true }),
          {
            type: 'CountMark',
            props: {
              icon: 'chat-circle',
              count: { $: 'row.$responseCount' },
              mine: { $: 'row.$myComments > 0' },
              label: 'Show the conversation',
            },
          },
        ],
      },
    ],
  },
  tables: {
    SignalType: [
      { id: 'st-like', name: 'Like', slug: 'like', icon: 'heart', mode: 'toggle', rangeMin: 0, rangeMax: 1 },
    ],
  },
});

/**
 * A tooltip carrying a name and a description, which is what a signal type has to say.
 *
 * The bubble was `white-space: nowrap` with no cap, so a sentence came out as one line as wide as
 * the sentence — in a 320px panel, a tooltip wider than the app. A phrase must still not wrap,
 * though, so the two cases are mounted together: only measuring both says the cap bites where it
 * should and nowhere else.
 */
const richTooltip = (): Scenario => ({
  node: {
    type: 'Column',
    props: { gap: '400', width: '100%' },
    children: [
      {
        type: 'we-tooltip',
        props: { content: 'Delete this reply', placement: 'bottom', open: true },
        children: [{ type: 'we-button', props: { variant: 'ghost', label: 'phrase' }, children: ['Phrase'] }],
      },
      {
        type: 'we-tooltip',
        props: { placement: 'bottom', open: true },
        children: [
          {
            type: 'we-button',
            props: { variant: 'ghost', label: 'sentence' },
            children: ['Sentence'],
          },
          {
            // A native element carries the slot assignment — a layer-4 component receives `slot` as
            // a prop and drops it, and the content then lands beside the trigger as visible chrome.
            type: 'div',
            slot: 'content',
            children: [
              {
                type: 'Column',
                props: { gap: '100', textAlign: 'left' },
                children: [
                  { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Insightful'] },
                  {
                    type: 'we-text',
                    props: { variant: 'footnote' },
                    children: [
                      'For a comment that changed how somebody was thinking about the problem, rather than one that was merely correct.',
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  tables: {},
});

/**
 * Hints inside a lane drawn with CSS `zoom`, as the Coasys sidebar is (77%). The triggers sit well
 * away from the page's origin (and clear of its edge, which would shift a bubble), because the
 * fault grew with the distance: a bubble was placed at
 * `zoom` times where it was asked to go.
 */
const zoomedTooltip = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '100%', height: '400px', zoom: '0.77', px: '40cqw', py: '300', gap: '1200' },
    children: [
      {
        type: 'Row',
        props: { height: '200px', align: 'center' },
        children: [
          {
            type: 'we-tooltip',
            props: { content: 'Space settings', placement: 'bottom', open: true },
            children: [{ type: 'we-button', props: { variant: 'ghost', label: 'settings' }, children: ['Settings'] }],
          },
        ],
      },
      {
        type: 'Row',
        props: { height: '200px', align: 'center' },
        children: [
          {
            type: 'we-tooltip',
            props: { content: 'Edit Social DNA', placement: 'top', open: true },
            children: [{ type: 'we-button', props: { variant: 'ghost', label: 'dna' }, children: ['DNA'] }],
          },
        ],
      },
    ],
  },
  tables: {},
});

/**
 * A record with a whole vocabulary on it, drawn at each of the three densities.
 *
 * One of each kind that behaves differently: a toggle, whose control IS a mark and so presses
 * straight through; a rating, whose five stars ARE the reading and cannot be collapsed to one press;
 * and a vote, which has two ends. Plus a type nobody has used, which is the whole of what
 * `showUnused` decides.
 *
 * The three modes are mounted together on purpose. Each is easy to get right alone and the point is
 * that they differ — a `compact` that quietly drew everything, or a `total` that drew a count per
 * type, would pass any assertion written about it in isolation.
 */
const vocabulary = (): Scenario => {
  const signals = [
    { signalTypeId: 'st-like', value: 1, author: 'did:them' },
    { signalTypeId: 'st-like', value: 1, author: 'did:me' },
    { signalTypeId: 'st-stars', value: 5, author: 'did:them' },
    { signalTypeId: 'st-stars', value: 4, author: 'did:me' },
    { signalTypeId: 'st-vote', value: 1, author: 'did:them' },
    { signalTypeId: 'st-vote', value: -1, author: 'did:me' },
    // A two-digit reading on a 0–100 scale, which is what made the number stack its own digits.
    { signalTypeId: 'st-mood', value: 70, author: 'did:them' },
    { signalTypeId: 'st-mood', value: 53, author: 'did:me' },
  ];
  const modes = ['total', 'compact', 'full'] as const;
  return {
    node: {
      type: '$each',
      props: { items: [{ id: 'card-1', signals }], as: 'row' },
      $queries: { signalTypes: { entity: 'SignalType', subscribe: true } },
      /*
        One child, holding the three.

        `$each` renders its FIRST child and drops the rest — the same trap `threadDepth` records,
        where a row built as a list lost every level below the first without a word. Three modes as
        three children showed only `total`, and every assertion about the other two would have been
        about an empty tree.
      */
      children: [
        {
          type: 'Column',
          props: { width: '100%', gap: '400' },
          children: modes.map((mode) => ({
            type: 'Column',
            props: { width: '100%', p: '200' },
            /*
            `sm`, which is what a panel draws them at.

            Not the default `md`: nothing renders these at `md` any more, and a case that measured
            it would be pinning a size no reader sees.
          */
            children: [signalDisplay({ record: 'row', mode, size: 'sm', as: `sig${mode}` })],
          })),
        },
      ],
    },
    tables: {
      SignalType: [
        {
          id: 'st-like',
          name: 'Like',
          slug: 'like',
          description: 'The ordinary yes — you read it and you are glad it is here.',
          icon: 'heart',
          mode: 'toggle',
          rangeMin: 0,
          rangeMax: 1,
        },
        { id: 'st-stars', name: 'Rating', slug: 'rating', icon: 'star', mode: 'rating', rangeMin: 0, rangeMax: 5 },
        {
          id: 'st-vote',
          name: 'Vote',
          slug: 'vote',
          icon: 'arrow-fat-up',
          iconSecondary: 'arrow-fat-down',
          mode: 'vote',
          rangeMin: -1,
          rangeMax: 1,
        },
        {
          id: 'st-mood',
          name: 'Mood',
          slug: 'mood',
          description: 'How the room feels, nought to a hundred.',
          icon: 'sun',
          mode: 'slider',
          rangeMin: 0,
          rangeMax: 100,
        },
        // Offered and unused: `full` shows it, `compact` and `total` do not.
        { id: 'st-spark', name: 'Spark', slug: 'spark', icon: 'lightning', mode: 'toggle', rangeMin: 0, rangeMax: 1 },
      ],
    },
  };
};

/**
 * Two nested boxes, each of which varies by state. The smallest shape the design system's
 * `--we-ds-*` indirection can be wrong about.
 *
 * `hoverProps` moves the outer row's ordinary props out of its inline style into custom properties,
 * and custom properties inherit — so the inner row, which also has a state bag and so reads the
 * same vars, used to pick up `--we-ds-width: 100%` from its ancestor and fill the line. Nothing in
 * either row's own declaration says anything about its width.
 *
 * Deliberately not a fragment: this is a fact about the interop stylesheet, and stating it in
 * fourteen nodes is what keeps the next reader from thinking it is about comment threads.
 */
/**
 * Buttons and a card given a tone, beside untoned ones — what `tone` paints, read off real pixels.
 */
/**
 * The theme lab template under one built-in theme — the `scale` axis picks which, by its place in
 * `THEME_LAB_THEMES`, so one case sweeps them all. Applied as a node theme, as a space's would be.
 */
/**
 * WE's mark as the sidebar draws it — a gradient masked by the mark — on the rail's ground under
 * every built-in, showcase, bundle and example theme, a two-sided one as each of its sides. A theme
 * with large surface corners must not round the mark's corners off with them.
 */
const sides = (label: string, theme: ThemeOverrides): { label: string; theme: ThemeOverrides }[] =>
  themeSides(theme).length
    ? (['light', 'dark'] as const).map((side) => ({ label: `${label}-${side}`, theme: withThemeSide(theme, side) }))
    : [{ label, theme }];
// A function, read when the scenario is: `BUNDLE_LAB_THEMES` is declared further down.
const markThemeList = (): { label: string; theme: ThemeOverrides }[] => [
  ...Object.entries({ ...THEME_PRESETS, ...SHOWCASE_THEME_PRESETS }).map(([id, preset]) => ({
    label: id,
    theme: preset.parameters as ThemeOverrides,
  })),
  ...BUNDLE_LAB_THEMES,
  // The examples as the library ships them: their source reads files, and the page has none.
  ...[
    exampleArkhive,
    exampleEveryday,
    exampleFieldNotes,
    exampleHollyhock,
    exampleLarch,
    exampleSharedGround,
    exampleSlackwater,
  ].flatMap(({ id, bundle }) =>
    ((bundle as LabBundle).themes ?? ((bundle as LabBundle).theme ? [(bundle as LabBundle).theme!] : [])).flatMap((t) =>
      sides(`${id}-${t.id}`, t.overrides as ThemeOverrides),
    ),
  ),
];
const markThemes = (): Scenario => ({
  node: {
    type: 'Row',
    props: { id: 'marks', wrap: 'wrap', gap: '200', padding: '300' },
    children: markThemeList().map(({ label, theme }) => ({
      type: 'Column',
      theme,
      props: { id: `mark-${label}`, width: '72px', height: '64px', ax: 'center', ay: 'center', bg: 'chrome' },
      children: [brandMark({ width: '36px', height: '36px', gradient: 'var(--we-gradient-accent)' })],
    })),
  },
  tables: {},
});

/**
 * A destructive confirmation (discarding a draft) under one of two themes, the `scale` axis
 * picking which: Slate and Light. For how its answer is drawn: the red outline beside Cancel.
 */
const DESTRUCTIVE_THEMES = ['slate', 'light'] as const;
const destructiveConfirm = (index = 0): Scenario => {
  const preset = { ...THEME_PRESETS, ...SHOWCASE_THEME_PRESETS }[DESTRUCTIVE_THEMES[index] ?? 'slate'];
  const theme = preset.parameters as ThemeOverrides;
  return {
    node: {
      type: 'Column',
      // Slate as WE wears it: its dark side, where it has two.
      theme: index === 0 && themeSides(theme).length ? withThemeSide(theme, 'dark') : theme,
      props: { width: '100%', height: '100vh', bg: 'page' },
      children: [
        confirmModal({
          open: true,
          close: { $setLocal: 'unused', value: false },
          title: 'Discard this space?',
          body: 'Its name, picture and template choice will be lost.',
          confirmLabel: 'Discard',
          cancelLabel: 'Keep editing',
          confirm: { $setLocal: 'unused', value: true },
        }),
      ],
    },
    tables: {},
  };
};

/** The lab without its graphs, which need the graph module the harness does not register. */
const withoutGraphs = (node: SchemaNode): SchemaNode => ({
  ...node,
  ...(Array.isArray(node.children)
    ? {
        children: (node.children as SchemaNode[])
          .filter((child) => typeof child !== 'object' || child === null || (child as SchemaNode).type !== 'GraphView')
          .map((child) => (typeof child === 'object' && child !== null ? withoutGraphs(child as SchemaNode) : child)),
      }
    : {}),
});

export const THEME_LAB_THEMES = ['light', 'dark', 'black', 'cyberpunk', 'retro', 'discord', 'twitter'] as const;
const themeLab = (index = 0): Scenario => {
  const { meta: _meta, ...page } = themeLabTemplate as SchemaNode & { meta?: unknown };
  // The showcase pair too: the theme lab is a developer's page, and a harness run is one.
  const preset = { ...THEME_PRESETS, ...SHOWCASE_THEME_PRESETS }[THEME_LAB_THEMES[index] ?? 'light'];
  return {
    node: { type: 'Column', theme: preset.parameters, children: [withoutGraphs(page as SchemaNode)] },
    tables: {},
  };
};

/**
 * Every theme the checked-in bundles carry, a two-sided one as each of its sides — the same list the
 * contrast suite holds to its pairs, so what passes there can be looked at here.
 */
type LabBundle = {
  id: string;
  theme?: { id: string; overrides: unknown };
  themes?: { id: string; overrides: unknown }[];
};
export const BUNDLE_LAB_THEMES: { label: string; theme: ThemeOverrides }[] = (
  [coasysBundle, fieldGuideBundle, toolLibraryBundle] as LabBundle[]
).flatMap((bundle) =>
  (bundle.themes ?? (bundle.theme ? [bundle.theme] : [])).flatMap((t) => {
    const overrides = t.overrides as ThemeOverrides;
    if (!themeSides(overrides).length) return [{ label: `${bundle.id}-${t.id}`, theme: overrides }];
    return (['light', 'dark'] as const).map((side) => ({
      label: `${bundle.id}-${t.id}-${side}`,
      theme: withThemeSide(overrides, side),
    }));
  }),
);
const bundleThemeLab = (index = 0): Scenario => {
  const { meta: _meta, ...page } = themeLabTemplate as SchemaNode & { meta?: unknown };
  return {
    node: {
      type: 'Column',
      theme: BUNDLE_LAB_THEMES[index]?.theme ?? {},
      children: [withoutGraphs(page as SchemaNode)],
    },
    tables: {},
  };
};

/** The theme lab, `copies` times over and unthemed, as a page large enough for a theme change to cost something. */
const themeLabPage = (copies = 4): Scenario => {
  const { meta: _meta, ...page } = themeLabTemplate as SchemaNode & { meta?: unknown };
  return {
    node: { type: 'Column', children: Array.from({ length: copies }, () => withoutGraphs(page as SchemaNode)) },
    tables: {},
  };
};

/**
 * A theme that pins its accent tint, and a soft button restored to the accent inside a purple tone —
 * beside one toned to the accent directly. Both should be the pinned tint.
 */
const heldAccent = (): Scenario => ({
  node: {
    type: 'Column',
    theme: { roles: { accentSoft: 'rgb(18, 52, 86)' } },
    props: { gap: '300', p: '300' },
    children: [
      { type: 'we-button', props: { variant: 'soft', tone: 'accent', id: 'plain' }, children: ['Plain'] },
      {
        type: 'Row',
        props: { tone: 'purple' },
        children: [
          { type: 'we-button', props: { variant: 'soft', tone: 'accent', id: 'restored' }, children: ['Restored'] },
        ],
      },
    ],
  },
  tables: {},
});

const toned = (): Scenario => ({
  node: {
    type: 'Column',
    props: { gap: '300', p: '300' },
    children: [
      { type: 'we-button', props: { variant: 'solid' }, children: ['Untoned solid'] },
      { type: 'we-button', props: { variant: 'solid', tone: 'danger' }, children: ['Danger'] },
      { type: 'we-button', props: { variant: 'solid', tone: 'teal' }, children: ['Teal'] },
      { type: 'we-button', props: { variant: 'soft' }, children: ['Untoned soft'] },
      { type: 'we-button', props: { variant: 'soft', tone: 'success' }, children: ['Success soft'] },
      {
        type: 'Column',
        props: { tone: 'warning', bg: 'accent-soft', p: '300' },
        children: [{ type: 'we-button', props: { variant: 'solid' }, children: ['Inside a warning card'] }],
      },
    ],
  },
  tables: {},
});

/**
 * A theme's component tier and type roles, beside elements that say something themselves.
 *
 * Two copies of one row: the first under no theme, the second under a node-level theme setting a
 * button radius, a soft-button fill, a control weight and a heading weight. Each copy holds an
 * untouched button, a soft one, one with its own radius, a heading and a markdown heading.
 */
const componentTierRow = (): SchemaNode => ({
  type: 'Column',
  props: { gap: '200', p: '200' },
  children: [
    { type: 'we-button', props: { variant: 'solid' }, children: ['Solid'] },
    { type: 'we-button', props: { variant: 'soft' }, children: ['Soft'] },
    { type: 'we-button', props: { variant: 'solid', r: '600' }, children: ['Own radius'] },
    { type: 'we-text', props: { variant: 'heading-md' }, children: ['Heading'] },
    { type: 'we-markdown', props: { content: '## Markdown heading' } },
  ],
});

const componentTier = (): Scenario => ({
  node: {
    type: 'Column',
    children: [
      componentTierRow(),
      {
        ...componentTierRow(),
        theme: {
          typeStyles: { control: { weight: 700 }, heading: { weight: 300 } },
          components: { button: { radius: '0', variants: { soft: { fill: 'danger-soft' } } } },
        },
      },
    ],
  },
  tables: {},
});

/**
 * Settings that have to reach every component drawing what they name, under a node-level theme:
 * a border width, a disabled opacity, an icon weight, and the state contract's two roles pinned to
 * colours nothing else uses, across the list components.
 */
const settingsReach = (): Scenario => ({
  node: {
    type: 'Column',
    theme: {
      borderWidth: '3px',
      disabledOpacity: 0.2,
      iconWeight: 'bold',
      roles: { selected: 'rgb(255, 0, 0)', itemHover: 'rgb(0, 0, 255)' },
    },
    props: { gap: '200', p: '200' },
    children: [
      { type: 'we-input', props: { value: 'A field' } },
      { type: 'we-button', props: { variant: 'outline' }, children: ['Outline'] },
      { type: 'we-button', props: { variant: 'solid', disabled: true }, children: ['Disabled'] },
      { type: 'we-checkbox', props: { disabled: true, label: 'Disabled box' } },
      { type: 'we-icon', props: { name: 'house' } },
      {
        type: 'we-menu',
        children: [
          { type: 'we-menu-item', children: ['Plain'] },
          { type: 'we-menu-item', props: { selected: true }, children: ['Chosen'] },
        ],
      },
      { type: 'we-pagination', props: { page: 2, total: 3 } },
      {
        type: 'we-tabs',
        props: { selectedKey: 'b' },
        children: [
          { type: 'we-tab', props: { key: 'a', label: 'A' } },
          { type: 'we-tab', props: { key: 'b', label: 'B', selected: true } },
        ],
      },
      {
        type: 'we-tree',
        props: { selected: 'one' },
        children: [{ type: 'we-tree-item', props: { value: 'one', selected: true }, children: ['One'] }],
      },
    ],
  },
  tables: {},
});

/** Elevation and glow: a raised box under no theme and under a flat one, and two glowing ones. */
const elevation = (): Scenario => {
  const box = (id: string, props: Record<string, unknown>): SchemaNode => ({
    type: 'Column',
    props: { id, p: '300', bg: 'surface', ...props },
    children: [id],
  });
  return {
    node: {
      type: 'Column',
      props: { gap: '400', p: '400' },
      children: [
        box('raised', { shadow: 'md' }),
        { type: 'Column', theme: { shadowIntensity: 'flat' }, children: [box('flat', { shadow: 'md' })] },
        box('glow', { shadow: 'glow' }),
        box('glow-teal', { shadow: 'glow', tone: 'teal' }),
      ],
    },
    tables: {},
  };
};

/** A theme's surface images on each kind of thing that wears one, and its surface opacity on a card. */
const surfaceImages = (): Scenario => ({
  node: {
    type: 'Column',
    theme: {
      surfaceOpacity: 0.5,
      surfaceImages: {
        page: 'linear-gradient(rgb(255, 0, 0), rgb(255, 0, 0))',
        surface: 'linear-gradient(rgb(0, 255, 0), rgb(0, 255, 0))',
        surfaceRaised: 'linear-gradient(rgb(0, 0, 255), rgb(0, 0, 255))',
      },
    },
    props: { gap: '200', p: '200' },
    children: [
      { type: 'Column', props: { id: 'page', bg: 'page', p: '200' }, children: ['page'] },
      { type: 'Column', props: { id: 'surface', bg: 'surface', p: '200' }, children: ['surface'] },
      { type: 'Card', props: { id: 'card', bg: 'surface' }, children: ['card'] },
      {
        type: 'Column',
        props: { id: 'own', bg: 'surface', bgImage: 'linear-gradient(black, black)' },
        children: ['own'],
      },
      { type: 'we-menu', children: [{ type: 'we-menu-item', children: ['Item'] }] },
    ],
  },
  tables: {},
});

const nestedInteractive = (): Scenario => ({
  node: {
    type: 'Row',
    props: { width: '100%', ay: 'center', gap: '200', hoverProps: { opacity: 1 } },
    children: [
      { type: 'we-text', children: ['A name beside it'] },
      {
        type: 'Row',
        props: { gap: '100', ay: 'center', flexShrink: '0', focusProps: { opacity: 1 } },
        children: [
          { type: 'we-button', props: { variant: 'ghost', size: 'sm', square: true }, children: ['A'] },
          { type: 'we-button', props: { variant: 'ghost', size: 'sm', square: true }, children: ['B'] },
        ],
      },
    ],
  },
  tables: {},
});

/**
 * A corner-pinned control, pinned with a space token rather than a length.
 *
 * `position: absolute` with a `top`/`right`/`bottom`/`left` is how anything gets pinned to the
 * corner of a picture — a badge over a thumbnail, a reconnect button over a video tile. The offset
 * is typed `string` and documented as "space token or CSS length", so `bottom: '200'` is what an
 * author writes, and it has to become `var(--we-space-200)` before it reaches CSS.
 *
 * The Lit primitives and the Solid components resolve that in two different places, and only one of
 * them was doing it: a primitive emitted the unitless `bottom: 200`, which is invalid, so the
 * browser dropped the declaration. That failure is much worse than a no-op, and that is the whole
 * reason for measuring it here. `position: absolute` still applied, and an absolutely positioned box
 * with no valid offsets renders at its *static* position — so inside a centring parent the control
 * landed dead centre and read as somebody's deliberate choice rather than as a bug.
 *
 * Both are pinned to the same `bottom`, one primitive and one component, so the case is a
 * comparison rather than a number: whatever `space-200` is worth, the two paths owe the same answer.
 */
const tokenOffsets = (): Scenario => ({
  node: {
    type: 'Column',
    props: { id: 'pin-box', position: 'relative', width: '400px', height: '300px', ax: 'center', ay: 'center' },
    children: [
      // The Lit path — the one that passed the offset through raw.
      {
        type: 'we-button',
        props: {
          id: 'pin-lit',
          variant: 'soft',
          size: 'xs',
          square: true,
          position: 'absolute',
          bottom: '200',
          right: '200',
        },
        children: [{ type: 'we-icon', props: { name: 'arrows-clockwise' } }],
      },
      // The Solid path, mirrored into the other corner — the control, which already resolved tokens.
      {
        type: 'Row',
        props: { id: 'pin-solid', position: 'absolute', bottom: '200', left: '200', width: '24px', height: '24px' },
      },
    ],
  },
  tables: {},
});

/**
 * Square icon-only buttons, loading and not, at the two sizes the app actually uses them at.
 *
 * `square` sizes the width from the height, so the button is a box with room for one glyph. A
 * spinner that joins the icon rather than replacing it therefore puts two of them in a box built
 * for one — and since the spinner was a fixed 24px, an `xs` button (24px tall, 12px icons) had a
 * spinner as big as its whole self before padding and border.
 *
 * Both of those are layout, and neither is visible in jsdom: the markup is well-formed either way,
 * and what goes wrong is arithmetic the browser does.
 */
const squareLoading = (): Scenario => ({
  node: {
    type: 'Row',
    props: { gap: '400', ay: 'center', p: '300' },
    children: [
      {
        type: 'we-button',
        props: { id: 'md-idle', variant: 'soft', square: true },
        children: [{ type: 'we-icon', props: { name: 'paper-plane-tilt' } }],
      },
      {
        type: 'we-button',
        props: { id: 'md-busy', variant: 'soft', square: true, loading: true },
        children: [{ type: 'we-icon', props: { name: 'paper-plane-tilt' } }],
      },
      {
        type: 'we-button',
        props: { id: 'xs-busy', variant: 'soft', size: 'xs', square: true, loading: true },
        children: [{ type: 'we-icon', props: { name: 'arrows-clockwise' } }],
      },
    ],
  },
  tables: {},
});

/**
 * The drawings that move, beside a primitive that animated before they existed.
 *
 * The skeleton is here for the reduced-motion fix rather than for itself: it is the plainest loop in
 * a shadow root, and it is what showed the document's rule never reached one. Two live dots, so the
 * case can see two copies move in step; two badges, the size a bar draws and the size the tree does.
 */
/** Gradient buttons, an icon alone and with a label, the label over the gradient (`gradientButtonsLook`). */
const gradientButtons = (): Scenario => ({
  node: {
    type: 'Row',
    props: { gap: '400', p: '400', ay: 'center' },
    children: [
      {
        type: 'we-button',
        props: { id: 'mic', gradient: true, square: true, size: 'sm', r: 'full' },
        children: [{ type: 'we-icon', props: { name: 'microphone', size: 'sm' } }],
      },
      {
        type: 'we-button',
        props: { id: 'labelled', gradient: true },
        children: [{ type: 'we-icon', props: { name: 'sparkle', size: 'sm' } }, 'Create'],
      },
      { type: 'we-button', props: { id: 'plain' }, children: ['Plain'] },
    ],
  },
  tables: {},
});

/**
 * Arkhive's cards on the kit's card face, with its marks: a spread and a stack of the same deck, for
 * the side-by-side against the design. A provisional paper-and-ink theme until the example's own.
 */
const ARKHIVE_PAPER: ThemeOverrides = {
  polarity: 'light',
  roles: {
    page: '#eef0ea',
    chrome: '#eef0ea',
    surface: '#eef0ea',
    surfaceSunken: '#e1ddc8',
    text: '#000000',
    textMuted: '#5f615a',
    border: '#000000',
    accent: '#0078bf',
    onAccent: '#ffffff',
  },
};

const PHOTO =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 85"><rect width="60" height="85" fill="#4fc214"/><circle cx="30" cy="42" r="18" fill="none" stroke="#000" stroke-width="2.5"/><circle cx="30" cy="42" r="1.6"/></svg>',
  );

interface ArkhiveCardRow {
  id: string;
  title: string;
  kind: string;
  words?: string;
  face?: string;
  maker: string;
  standing: string;
  unread?: boolean;
  locked?: boolean;
  answers?: { kind: string; words: string; maker: string; answers?: { kind: string; words: string; maker: string } };
}

const ARKHIVE_CARDS: ArkhiveCardRow[] = [
  {
    id: 'z1',
    title: 'Something to keep, number 6.',
    kind: 'text',
    words: 'Something to keep, number 6.',
    maker: 'Mira',
    standing: 'intale',
  },
  {
    id: 'z2',
    title: 'Kiez meeting at the Hearth, first evening of the year',
    kind: 'voice',
    maker: 'Jonas',
    standing: 'draft',
  },
  {
    id: 'z3',
    title: 'And we answered from the roof.',
    kind: 'text',
    words: 'And we answered from the roof.',
    maker: 'Ana',
    standing: 'intale',
    unread: true,
    answers: {
      kind: 'text',
      words: 'We heard it from the other side of the street.',
      maker: 'Jonas',
      answers: { kind: 'text', words: 'The lamps went out.', maker: 'Mira' },
    },
  },
  { id: 'z4', title: 'Voices in the stairwell, nobody asked yet', kind: 'voice', maker: 'Ana', standing: 'offered' },
  {
    id: 'z5',
    title: 'The garden on Kastanienallee, first frost',
    kind: 'image',
    face: PHOTO,
    maker: 'Teodor',
    standing: 'intale',
  },
  {
    id: 'z6',
    title: 'Under the TV tower, a busker with a cello',
    kind: 'video',
    maker: 'Mira',
    standing: 'locked',
    locked: true,
  },
];

/** A card drawn from the row bound as `zome`, with its stamp nested to `depth`. */
const arkhiveCard = (record: string, depth: number, mini = false): SchemaNode =>
  cardFace({
    mini,
    faceDown: mini ? undefined : { $: `${record}.locked == true` },
    back: circumpunct({ width: '30%', opacity: 0.4 }),
    face: {
      type: '$if',
      props: {
        condition: { $: `${record}.face` },
        then: {
          type: 'we-image',
          props: { src: { $: `${record}.face` }, width: '100%', height: '100%', fit: 'cover' },
        },
        else: {
          type: '$if',
          props: {
            condition: { $: `${record}.kind == 'text'` },
            then: {
              type: 'Column',
              props: {
                position: 'absolute',
                top: '0',
                right: '0',
                bottom: '0',
                left: '0',
                pt: '12cqw',
                px: '10cqw',
                pb: '26cqw',
              },
              children: [
                {
                  type: 'we-text',
                  props: { fontSize: '8.4cqw', fontWeight: '500', lineHeight: '1.34' },
                  children: [{ $: `${record}.words` }],
                },
              ],
            },
            else: {
              type: 'Column',
              props: { position: 'absolute', top: '0', right: '0', bottom: '0', left: '0', ax: 'center', ay: 'center' },
              children: [circumpunct({ width: '44%', opacity: 0.85 })],
            },
          },
        },
      },
    },
    topLeft: standingGlyph(`${record}.standing`),
    topLeftWhen: { $: `${record}.standing != 'intale'` },
    topRight: holdingGlyph(`${record}.kind`),
    unread: mini ? undefined : { $: `${record}.unread == true` },
    bottomLeft: makerSeal(`${record}.maker`),
    bottomRight:
      depth > 0
        ? {
            type: '$if',
            props: {
              condition: { $: `${record}.answers` },
              then: stampFrame(arkhiveCard(`${record}.answers`, depth - 1, true)),
              else: {
                type: '$if',
                props: {
                  condition: { $: `${record}.locked == true` },
                  then: {
                    type: 'Column',
                    props: {
                      aspectRatio: '1 / 1.4142',
                      border: 'max(1px, 0.65cqw) solid',
                      borderColor: 'text',
                      bg: 'surface',
                      ax: 'center',
                      ay: 'center',
                    },
                    children: [keyGlyph()],
                  },
                },
              },
            },
          }
        : undefined,
  });

const arkhiveCaption: SchemaNode = {
  type: 'Column',
  props: { gap: '50', pt: '200' },
  children: [
    {
      type: 'we-text',
      props: { fontSize: '15px', fontWeight: '700', lineHeight: '1.25' },
      children: [{ $: 'zome.title' }],
    },
    {
      type: 'we-text',
      props: { fontSize: '13px', color: 'text-muted' },
      children: ['13 December 2026 · ', { $: "zome.kind == 'text' ? 'words' : '0:02'" }],
    },
  ],
};

const arkhiveDeck = (view: 'spread' | 'stack', id: string): SchemaNode => ({
  type: 'Deck',
  props: {
    id,
    view,
    showViewToggle: false,
    minItemWidth: '150px',
    gap: '500',
    endText: "That's everything of yours, so far.",
    label: 'Your zomes',
  },
  children: [
    {
      type: '$each',
      props: { items: ARKHIVE_CARDS as unknown as SchemaProp, as: 'zome' },
      children: [
        { type: 'Column', props: { class: 'arkhive-card' }, children: [arkhiveCard('zome', 3), arkhiveCaption] },
      ],
    },
  ],
});

/**
 * The chart engine's check cases and parts, side by side: a seasons wheel with a node in its centre,
 * a year dial (spans of the circle, a hand at now, another chart nested in the middle), activity,
 * an events timeline on a clock and a roadmap. `WE_BROWSER_SHOTS` photographs them.
 */
const visBox = (id: string, height: string, child: SchemaNode, width = '100%'): SchemaNode => ({
  type: 'Column',
  props: { id, width, height, bg: 'surface', p: '300', radius: 'md' },
  children: [child],
});
const visCharts = (): Scenario => {
  const dial = ringChart({
    rings: [
      {
        name: 'terms',
        data: [
          { term: 'Winter', from: '2026-01-05', to: '2026-03-27' },
          { term: 'Spring', from: '2026-04-13', to: '2026-07-10' },
          { term: 'Autumn', from: '2026-09-01', to: '2026-12-18' },
        ],
        field: 'from',
        to: 'to',
        domain: ['2026-01-01', '2027-01-01'],
        inner: '74%',
        outer: '100%',
        color: { field: 'term', range: ['blue', 'green', 'orange'] },
        label: 'term',
      },
    ],
    centre: activityRing,
  });
  const dialSpec = (dial.props as { spec: { layer?: unknown[] } }).spec;
  dialSpec.layer = [
    ...(dialSpec.layer ?? []),
    {
      name: 'hand',
      data: [{}],
      transform: [{ calculate: 'now', as: 'at' }],
      mark: {
        type: 'rule',
        color: 'danger',
        strokeWidth: 2,
        innerRadius: '70%',
        outerRadius: '104%',
        decorative: true,
      },
      encoding: { theta: { field: 'at', type: 'temporal', scale: { domain: ['2026-01-01', '2027-01-01'] } } },
    },
  ];
  return {
    node: {
      type: 'Column',
      props: { gap: '400', p: '400', bg: 'page', maxWidth: '900px' },
      children: [
        {
          type: 'Row',
          props: { gap: '400' },
          children: [visBox('vis-wheel', '380px', seasonsWheel, '380px'), visBox('vis-dial', '380px', dial, '380px')],
        },
        visBox('vis-activity', '260px', sampleActivity),
        visBox('vis-timeline', '220px', sampleTimeline),
        visBox('vis-roadmap', '280px', sampleRoadmap),
      ],
    },
    tables: {},
  };
};
/**
 * The chart library's sixteen parts, each in its card, under the light theme (`scale` 0) or the dark
 * one (1) — the side-by-side against the hand-built targets. Each card carries `vis-<part>` as its id.
 */
const visLibrary = (index = 0): Scenario => ({
  node: {
    type: 'Column',
    theme: THEME_PRESETS[index === 1 ? 'dark' : 'light'].parameters,
    props: { bg: 'page', p: '500', gap: '500', ax: 'start' },
    children: Object.entries(LIBRARY_PARTS).map(([id, part]) => ({
      type: 'Column',
      props: { id: `vis-${id}`, ax: 'start' },
      children: [part.node],
    })),
  },
  tables: {},
});

/**
 * The graph library's parts, each in its card, under the light theme (`scale` 0) or the dark one (1) —
 * the side-by-side against the hand-built targets. Each card carries `graph-<part>` as its id.
 */
/** A part's tree with its graphs drawn by the host-free view — see `PlainGraphView` in the entry. */
const plainGraphs = (node: SchemaNode): SchemaNode => ({
  ...node,
  ...(node.type === 'GraphView' ? { type: 'PlainGraphView' } : {}),
  ...(Array.isArray(node.children)
    ? {
        children: (node.children as SchemaNode[]).map((child) =>
          typeof child === 'object' && child !== null ? plainGraphs(child) : child,
        ),
      }
    : {}),
});

const graphLibrary = (index = 0): Scenario => ({
  node: {
    type: 'Column',
    theme: THEME_PRESETS[index === 1 ? 'dark' : 'light'].parameters,
    props: { bg: 'page', p: '500', gap: '500', ax: 'start' },
    children: Object.entries(GRAPH_LIBRARY_PARTS).map(([id, part]) => ({
      type: 'Column',
      props: { id: `graph-${id}`, ax: 'start' },
      children: [plainGraphs(part.node)],
    })),
  },
  tables: {},
});

/** The dial's centre: a pie of where the week went, itself a chart. */
const activityRing: SchemaNode = ringChart({
  rings: [
    {
      name: 'week',
      data: [
        { what: 'Making', hours: 18 },
        { what: 'Meeting', hours: 9 },
        { what: 'Reading', hours: 6 },
      ],
      field: 'what',
      value: 'hours',
      inner: '45%',
      outer: '100%',
      color: { field: 'what', range: ['accent', 'purple', 'teal'] },
    },
  ],
});

const arkhiveCards = (): Scenario => ({
  node: {
    type: 'Column',
    theme: ARKHIVE_PAPER,
    props: { gap: '800', p: '600', bg: 'page', maxWidth: '760px' },
    children: [arkhiveDeck('spread', 'spread'), arkhiveDeck('stack', 'stack')],
  },
  tables: {},
});

/*
  The capture bar over the capture module's real store, in a real browser: MediaRecorder on Chrome's
  fake microphone, the outbox in IndexedDB, the template's events through the space bag's gesture gate.
  Only the backend is stubbed — a file store that hands back a data URI and a record writer that
  writes down what it was asked — each into a page global the case reads.
*/
function captureStore() {
  // A database of its own per mount, so no run reads back another's drafts.
  const CAPTURE_DB = `we-capture-harness-${Date.now()}`;
  const g = globalThis as unknown as { __captureRecords: unknown[]; __captureFiles: unknown[] };
  g.__captureRecords = [];
  g.__captureFiles = [];
  const deps = (kernels: Record<string, unknown>) => ({
    signal: <T>(value: T) => {
      const [read, write] = createSignal<T>(value, { equals: false });
      return [read, (next: T) => write(() => next)] as const;
    },
    state: markState,
    action: markAction,
    onDispose: () => {},
    settings: () => ({}),
    selfIds: () => [],
    datasetUri: () => 'harness-space',
    kernels,
  });
  const kernels = {
    media: navigator.mediaDevices,
    files: {
      store: async (file: { dataBase64: string; mimeType: string; name?: string }) => {
        g.__captureFiles.push({ mimeType: file.mimeType, name: file.name, bytes: atob(file.dataBase64).length });
        return `data:${file.mimeType};base64,${file.dataBase64}`;
      },
      fetch: async () => null,
    },
    records: {
      create: async (entity: string, fields: Record<string, unknown>, options: unknown) => {
        const url = Object.values(fields).find((v) => typeof v === 'string' && v.startsWith('data:')) as
          string | undefined;
        g.__captureRecords.push({
          entity,
          fields: Object.keys(fields).sort(),
          mime: url?.slice(5, url.indexOf(';')),
          options,
        });
        return `rec-${g.__captureRecords.length}`;
      },
      update: async () => {},
    },
  };
  const store = createCaptureStore(deps(kernels) as never, { storage: indexedDbStorage(CAPTURE_DB) ?? undefined });
  // A second store over the same IndexedDB: what the next page load would read back.
  (globalThis as unknown as { __captureReopen: () => Promise<unknown[]> }).__captureReopen = async () => {
    const again = createCaptureStore(deps({}) as never, {
      storage: indexedDbStorage(CAPTURE_DB) ?? undefined,
      online: () => false,
    });
    await again.ready;
    return again
      .items()
      .map((i: CaptureItem) => ({ kind: i.kind, status: i.status, size: i.size, durationMs: i.durationMs }));
  };
  return store;
}

const PARENT = { parent: { id: 'thread-1', relation: 'children' } };

/*
  The interpretation panel's chips over the transcribe module's real store, with a host that answers
  the way the app's does: a press shows at once, and the write lands a moment later with the list
  read back whole. Only the host is stood in for — the list, the optimistic change and the late
  landing — so what the case sees is the store's rows, the schema's grouping and the renderer's
  keeping of a chip.
*/
const INTERPRET_OFFERED = ['TaskBlock', 'EventBlock', 'NoteBlock', 'Sighting', 'Species'];
const INTERPRET_BUNDLES = [
  { id: 'field-guide', name: 'Field Guide', icon: 'binoculars', shapes: ['Sighting', 'Species'] },
  { id: 'events', name: 'Events', icon: 'calendar', shapes: ['EventBlock'] },
];

function interpretTargetsScenario(): Scenario {
  const [on, setOn] = createSignal<readonly string[]>(['TaskBlock', 'Sighting']);
  const interpretation = {
    available: () => true,
    targetsLoaded: () => true,
    targets: () => INTERPRET_OFFERED.map((entity) => ({ entity, selected: on().includes(entity) })),
    setTarget: async (_collection: string, entity: string | readonly string[], want: boolean) => {
      const names = typeof entity === 'string' ? [entity] : [...entity];
      // Shown at once, each press on the one before it, as the host does.
      setOn((now) =>
        want ? [...now, ...names.filter((n) => !now.includes(n))] : now.filter((n) => !names.includes(n)),
      );
      // The write lands later and the list is read back whole.
      await new Promise((resolve) => setTimeout(resolve, 250));
      setOn((now) => [...now]);
    },
  };
  const store = createTranscribeStore({
    signal: <T>(value: T) => {
      const [read, write] = createSignal<T>(value, { equals: false });
      return [read, (next: T) => write(() => next)] as const;
    },
    effect: () => {},
    state: markState,
    action: markAction,
    onDispose: () => {},
    settings: () => ({}),
    selfId: () => 'did:me',
    selfIds: () => ['did:me'],
    notify: () => {},
    datasetUri: () => 'harness-space',
    kernels: {
      media: { input: () => null },
      presence: { peers: () => [], setActivity: () => {}, clearActivity: () => {} },
      records: {},
      interpretation,
    },
  } as never);
  // As the template bag draws a store: a state member reads as its value, an action stays callable.
  const bagged: Record<string, unknown> = {};
  for (const [key, member] of Object.entries(store as Record<string, unknown>))
    if (memberKind(member) === 'state')
      Object.defineProperty(bagged, key, { enumerable: true, get: () => (member as () => unknown)() });
    else bagged[key] = member;
  return {
    node: { type: 'Column', props: { p: '400', bg: 'page', maxWidth: '420px' }, children: [interpretationTargets] },
    tables: {},
    stores: {
      modules: { transcribe: bagged },
      spaceStore: { mutedDids: [], currentSpace: { id: 'space-1', root: 'col-1' }, members: [] },
      policyStore: { canAdministerCurrentSpace: true },
      bundleStore: { installed: INTERPRET_BUNDLES },
    },
  };
}

const captureBarScenario = (): Scenario => ({
  node: {
    type: 'Column',
    // Arkhive's paper, for the side-by-side against its bar.
    theme: ARKHIVE_PAPER,
    $localState: { said: { type: 'string', initial: '' } },
    props: { gap: '400', p: '400', bg: 'page', minHeight: '420px', ax: 'stretch', ay: 'end' },
    children: [
      {
        type: '$each',
        props: { items: { $: 'modules.capture.items' }, as: 'row' },
        children: [
          {
            type: 'Column',
            props: { class: 'capture-row' },
            children: [{ type: 'we-text', children: [{ $: "row.kind + ' ' + row.status" }] }],
          },
        ],
      },
      {
        type: 'Column',
        props: { class: 'capture-said' },
        children: [{ type: 'we-text', children: [{ $: 'local.said' }] }],
      },
      {
        type: 'CaptureBar',
        props: {
          placeholder: 'Write, or hold to speak',
          momentMs: 3000,
          recording: { $: 'modules.capture.recording' },
          locked: { $: 'modules.capture.locked' },
          elapsedMs: { $: 'modules.capture.elapsedMs' },
          levels: { $: 'modules.capture.levels' },
          notice: { $: 'modules.capture.error' },
          onVoiceStart: { $invoke: 'modules.capture.start', args: [{ momentMs: 3000, submit: PARENT }] },
          onVoiceLock: { $invoke: 'modules.capture.lock' },
          onVoiceSend: { $invoke: 'modules.capture.send' },
          onVoiceCancel: { $invoke: 'modules.capture.cancel' },
          onFiles: { $invoke: 'modules.capture.attach', args: [{ $: 'event' }, { submit: PARENT }] },
          onWords: { $setLocal: 'said', value: { $: 'event.text' } },
        },
        // A leading control, as Arkhive's Ask switch is: the bar draws it before the paperclip.
        children: [{ type: 'we-button', props: { variant: 'ghost', size: 'sm' }, children: ['Ask'] }],
      },
    ],
  },
  tables: {},
  bag: 'space',
  stores: { modules: { capture: captureStore() } },
});

/*
  The same bar in three places that are not Arkhive: a chat composer that takes voice notes, a
  field-notes logger that takes only photos, and a comment box that forbids media. Nothing is wired —
  the case is about what each one offers.
*/
const captureBarUses = (): Scenario => ({
  node: {
    type: 'Column',
    props: { gap: '600', p: '400', bg: 'page' },
    children: [
      {
        type: 'Column',
        props: { class: 'use-chat' },
        children: [
          { type: 'CaptureBar', props: { placeholder: 'Message', kinds: ['text', 'voice', 'photo', 'file'] } },
        ],
      },
      {
        type: 'Column',
        props: { class: 'use-field' },
        children: [{ type: 'CaptureBar', props: { kinds: ['photo'] } }],
      },
      {
        type: 'Column',
        props: { class: 'use-comment' },
        children: [{ type: 'CaptureBar', props: { kinds: ['text'], placeholder: 'Add a comment' } }],
      },
    ],
  },
  tables: {},
});

const animatedIcons = (): Scenario => ({
  node: {
    type: 'Column',
    props: { gap: '400', p: '300' },
    children: [
      {
        type: 'Row',
        props: { gap: '400', ay: 'center' },
        children: [
          { type: 'we-animated-icon', props: { id: 'spinner', name: 'spinner', size: 'md' } },
          { type: 'we-animated-icon', props: { id: 'live', name: 'live', size: 'md', color: 'success' } },
          { type: 'we-animated-icon', props: { id: 'live-2', name: 'live', size: 'md', color: '#e62b63' } },
          { type: 'we-animated-icon', props: { id: 'typing', name: 'typing', size: 'md', color: 'text-muted' } },
          { type: 'we-animated-icon', props: { id: 'speaking', name: 'speaking', size: 'md' } },
          { type: 'we-skeleton', props: { id: 'skeleton', width: '80px', height: '16px' } },
        ],
      },
      {
        type: 'Row',
        props: { gap: '400', ay: 'center' },
        children: [
          {
            type: 'we-badge',
            props: { id: 'badge-md', tone: 'success' },
            children: [{ type: 'we-animated-icon', props: { name: 'live' } }, 'Live'],
          },
          {
            type: 'we-badge',
            props: { id: 'badge-sm', tone: 'success', size: 'sm' },
            children: [{ type: 'we-animated-icon', props: { name: 'live' } }, 'Live'],
          },
          {
            type: 'we-badge',
            props: { id: 'badge-xs', tone: 'success', size: 'xs' },
            children: [{ type: 'we-animated-icon', props: { name: 'live' } }, 'Live'],
          },
        ],
      },
    ],
  },
  tables: {},
});

/**
 * A column that becomes a row and a grid that gains columns at a breakpoint, hover styles on both
 * (a state re-reads every declaration), and a box with a corner each.
 */
const tiersTurn = (): Scenario => {
  const box = (id: string): SchemaNode => ({
    type: 'Column',
    props: { id, width: '60px', height: '40px', bg: 'accent' },
  });
  return {
    node: {
      type: '$surface',
      children: [
        {
          type: 'Column',
          props: {
            id: 'stack',
            gap: '8px',
            height: '200px',
            ay: 'center',
            hoverProps: { bg: 'surface-hover' },
            mdUpProps: { direction: 'row', ax: 'end', ay: 'start' },
          },
          children: [box('a'), box('b')],
        },
        {
          type: 'Grid',
          props: { id: 'grid', columns: 1, gap: '8px', mdUpProps: { columns: 3 } },
          children: [box('c'), box('d'), box('e')],
        },
        { type: 'Column', props: { id: 'leaf', width: '80px', height: '80px', bg: 'accent', r: '0 100% 0 0' } },
        { type: 'Column', props: { id: 'sides', p: '10px', px: '20px' } },
      ],
    },
    tables: {},
  };
};

/**
 * The shape every call surface is: a square control, a name of unknown length, a square control.
 *
 * A row capped narrower than its contents want, which is what a pill measured to its own contents
 * and a panel row in a `sm` dock both are. The question is which item gives up the room, and the
 * only honest answer is the text: it can truncate and say so with an ellipsis, where a square
 * button has no narrower form and merely deforms.
 *
 * Nothing here is a stand-in for the real thing — it is the same three elements in the same order,
 * with the same props. The defect is not in any one of them, it is in what flexbox does with a
 * declaration nobody made, so a case that reproduced the *arrangement* is the case that reproduces
 * the bug.
 *
 * `maxWidth` rather than a narrow viewport, so the squeeze is in the row itself and the sweep of
 * widths stays free to say something else.
 */
const crowdedSquareRow = (): Scenario => ({
  node: {
    type: 'Row',
    props: { gap: '200', ay: 'center', p: '300', maxWidth: '260px' },
    children: [
      {
        type: 'we-button',
        props: { id: 'lead', variant: 'ghost', square: true },
        children: [{ type: 'we-icon', props: { name: 'phone-call' } }],
      },
      {
        type: 'we-text',
        props: { id: 'title', variant: 'subheading', tag: 'h5', truncate: true, minWidth: '0' },
        children: ['Thursday planning session about the autumn release and what is left in it'],
      },
      {
        type: 'we-button',
        props: { id: 'trail', variant: 'ghost', square: true },
        children: [{ type: 'we-icon', props: { name: 'pencil-simple' } }],
      },
    ],
  },
  tables: {},
});

/**
 * A pinned scroll area opening onto a page of rows that all arrive at once.
 *
 * The shape of a transcript opening: a bounded window, so the rows do not trickle in — the whole
 * page mounts in one pass, and each row is several custom elements that render their own shadow
 * content, which mount at one height and settle at another.
 *
 * Rows of real text at a real width, because the thing being measured is layout taking time: a
 * scenario of fixed-height boxes settles in one frame and proves nothing.
 *
 * **Parameterised by length**, because the two used to fail differently and it is worth keeping both
 * honest. A pinned list is now `column-reverse`, so it rests at its newest end by layout rather than
 * by any scroll, and neither length should be able to open anywhere else.
 *
 * `grow` is here to make the case that actually mattered testable: the rows in a real transcript
 * keep getting taller for seconds after they mount, as bylines resolve and avatars load. Pressing it
 * reflows every row, which is what the old implementation could not survive — it jumped to the
 * bottom, the content grew, the browser moved the scroller to hold the reader's place, and the
 * element read that as the reader scrolling away and gave up 108px short.
 */
const pinnedPage = (rows: number) => (): Scenario => ({
  node: {
    type: 'Column',
    props: { height: '320px', width: '100%' },
    $localState: { tall: { type: 'boolean', initial: false } },
    children: [
      { type: 'we-button', props: { id: 'grow', size: 'xs', onClick: { $toggleLocal: 'tall' } }, children: ['grow'] },
      {
        type: 'we-scroll-area',
        props: { id: 'feed', pin: 'end', flex: '1', minHeight: '0' },
        children: [
          {
            type: 'Column',
            props: { gap: '300', p: '300' },
            children: [
              {
                type: '$each',
                props: {
                  items: Array.from({ length: rows }, (_, i) => ({
                    id: `row-${i}`,
                    text: `Line ${i} — something somebody said that runs on for long enough to wrap`,
                    last: i === rows - 1,
                  })),
                  as: 'row',
                },
                children: [
                  {
                    type: 'Row',
                    props: { gap: '200', ay: 'start' },
                    children: [
                      { type: 'we-avatar', props: { hash: { $: 'row.id' }, size: 'xs' } },
                      {
                        type: 'we-text',
                        props: {
                          variant: 'body',
                          flex: '1',
                          minWidth: '0',
                          // What makes a row grow after it has mounted, the way a real one does when
                          // its byline arrives.
                          py: { $: "local.tall ? '500' : '0'" },
                          // The last row is findable, so the case can ask the only question that
                          // matters: is the newest line actually on screen.
                          id: { $: "row.last ? 'last-line' : ''" },
                        },
                        children: [{ $: 'row.text' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  tables: {},
});

/**
 * A timeline, in one of its four readings — anchored at the newest or the oldest end, drawn with the
 * newest at the bottom or the top. The rows are what a query would answer: newest-first while
 * following the live end, oldest-first from the start. The first of them is the row nearest the
 * anchor, and is findable; so are the "more is coming" markers, at whichever edge they land.
 */
/** The same node, findable by the case. */
const withId = (node: SchemaNode, id: string): SchemaNode => ({ ...node, props: { ...(node.props ?? {}), id } });

const timelineReading = (fromStart: boolean, orientation: 'newestBottom' | 'newestTop') => (): Scenario => {
  const rows = Array.from({ length: 80 }, (_, i) => ({
    id: `row-${i}`,
    text: `Line ${i} — something somebody said that runs on for long enough to wrap`,
  }));
  const queried = fromStart ? rows : [...rows].reverse();
  const marker = (end: 'start' | 'end'): SchemaNode => ({
    type: '$if',
    props: {
      condition: { $: timelineMoreAt(end, 'local.fromStart', 'local.orientation') },
      then: { type: 'Row', props: { id: `more-${end}`, 'data-we-more': end, py: '200' }, children: ['more…'] },
    },
  });
  const feed = timeline({
    fromStart: 'local.fromStart',
    orientation: 'local.orientation',
    onLoadOlder: { $setLocal: 'fromStart', value: { $: 'local.fromStart' } },
    onLoadNewer: { $setLocal: 'fromStart', value: { $: 'local.fromStart' } },
    onJumpNewest: { $setLocal: 'fromStart', value: false },
    onJumpOldest: { $setLocal: 'fromStart', value: true },
    children: [
      {
        type: 'Column',
        props: { gap: '300', p: '300' },
        children: [
          marker('start'),
          {
            type: '$each',
            props: { items: { $: timelineOrder('local.rows', 'local.fromStart', 'local.orientation') }, as: 'row' },
            children: [
              {
                type: 'we-text',
                props: {
                  variant: 'body',
                  // The row nearest the anchor — the first the query answered with.
                  id: { $: `row.id == '${queried[0].id}' ? 'anchor-row' : ''` },
                },
                children: [{ $: 'row.text' }],
              },
            ],
          },
          marker('end'),
        ],
      },
    ],
  });
  return {
    node: {
      type: 'Column',
      props: { height: '320px', width: '100%' },
      $localState: {
        fromStart: { type: 'boolean', initial: fromStart },
        orientation: { type: 'string', initial: orientation },
        rows: { type: 'array', initial: queried },
      },
      children: [withId(feed, 'feed')],
    },
    tables: {},
  };
};

/**
 * The block composer in its one-line mode, sending into a local the case can read back — the
 * transcript's and the Feed's input.
 */
const compactComposer = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '100%', gap: '300', p: '300' },
    $localState: { sent: { type: 'string', initial: '' }, sends: { type: 'number', initial: 0 } },
    children: [
      {
        type: 'BlockComposer',
        props: {
          compact: true,
          autoFocus: false,
          handles: false,
          onSubmit: [
            { $setLocal: 'sent', value: { $: 'event.text' } },
            { $setLocal: 'sends', value: { $: 'local.sends + 1' } },
          ],
        },
      },
      { type: 'we-text', props: { id: 'sent' }, children: [{ $: 'local.sent' }] },
      { type: 'we-text', props: { id: 'sends' }, children: [{ $: "'' + local.sends" }] },
    ],
  },
  tables: {},
});

/**
 * The transcript's and the Feed's input as they place it: the compact composer framed as a field,
 * with a send button beside it.
 */
/**
 * A tree as a sidebar draws one: three groups down a narrow column, the first open with two rows
 * under it. What it is for is the stacking — every row on a line of its own, and a row's children
 * under it rather than beside it — which only a browser laying the hosts out can show.
 */
const treeRowsScenario = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '240px', p: '300', bg: 'chrome' },
    children: [
      {
        type: 'we-tree',
        props: { label: 'This space', selected: 'channel|general' },
        children: [
          {
            type: 'we-tree-item',
            props: { value: 'group|channels', open: true, expandable: true },
            children: [
              { type: 'we-text', children: ['Channels'] },
              {
                type: 'we-tree-item',
                slot: 'children',
                props: { value: 'channel|general' },
                children: [{ type: 'we-text', children: ['General'] }],
              },
              {
                type: 'we-tree-item',
                slot: 'children',
                props: { value: 'channel|design' },
                children: [{ type: 'we-text', children: ['Design'] }],
              },
            ],
          },
          {
            type: 'we-tree-item',
            props: { value: 'group|calls', expandable: true },
            children: [{ type: 'we-text', children: ['Calls'] }],
          },
          {
            type: 'we-tree-item',
            props: { value: 'group|people', expandable: true },
            children: [{ type: 'we-text', children: ['People'] }],
          },
        ],
      },
    ],
  },
  tables: {},
});

const lineComposerScenario = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '100%', gap: '300', p: '300', bg: 'chrome' },
    $localState: {
      sending: { type: 'boolean', initial: false },
      sent: { type: 'string', initial: '' },
      sends: { type: 'number', initial: 0 },
    },
    children: [
      lineComposer({
        placeholder: 'Type a message…',
        sendLabel: 'Send it',
        sending: { $: 'local.sending' },
        onSubmit: [
          { $setLocal: 'sent', value: { $: 'event.text' } },
          { $setLocal: 'sends', value: { $: 'local.sends + 1' } },
        ],
      }),
      { type: 'we-text', props: { id: 'sent' }, children: [{ $: 'local.sent' }] },
      { type: 'we-text', props: { id: 'sends' }, children: [{ $: "'' + local.sends" }] },
    ],
  },
  tables: {},
});

/**
 * Rendered words holding a mention, with the person it names known to the host under a newer name
 * than the chip was written with — so a card showing the chip's own words is told apart from one
 * showing the person.
 */
const mentionCard = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '100%', p: '300' },
    children: [
      {
        type: 'BlockRenderer',
        props: {
          editorState: [
            {
              _type: 'block',
              style: 'normal',
              text: 'Thanks @Ann for this',
              marks: [{ start: 7, end: 11, type: 'mention', did: 'did:test:ann' }],
            },
          ],
        },
      },
      // Somewhere else to move the pointer to.
      { type: 'we-text', props: { id: 'elsewhere', p: '400' }, children: ['Elsewhere'] },
    ],
  },
  tables: {},
  stores: { profileStore: { profiles: [{ did: 'did:test:ann', name: 'Ann Okafor', avatar: '' }] } },
});

const pinnedShortContent = (): Scenario => ({
  node: {
    type: 'Column',
    props: { height: '320px', width: '100%' },
    children: [
      {
        type: 'we-scroll-area',
        props: { id: 'feed', pin: 'end', flex: '1', minHeight: '0' },
        children: [
          {
            type: 'Column',
            props: { gap: '300', p: '300' },
            children: [{ type: 'we-text', props: { id: 'placeholder' }, children: ['Nothing has been said yet.'] }],
          },
        ],
      },
    ],
  },
  tables: {},
});

/**
 * Three folding section headings in a column — plain, with a count, and with a control beside it.
 *
 * The heading with a control is a different tree from the other two: a button around the whole row
 * is invalid markup once there is a second button in it, so an `action` splits the heading into a
 * name and a count-with-caret, with the control between them. Two shapes that must read as one
 * kind of row is exactly the thing a schema test cannot check and a rendered page can.
 */
const panelSections = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '100%', gap: '400', p: '300' },
    $localState: {
      plainOpen: { type: 'boolean', initial: false },
      countedOpen: { type: 'boolean', initial: false },
      actionedOpen: { type: 'boolean', initial: false },
    },
    children: [
      foldingSectionLabel({ label: 'Connects', open: { field: 'plainOpen' } }),
      foldingSectionLabel({ label: 'Connections', count: '3', open: { field: 'countedOpen' } }),
      foldingSectionLabel({
        label: 'People',
        count: '2',
        open: { field: 'actionedOpen' },
        /*
          The inspector's picker, at the size a heading's aside is.

          `xs` because that is what `sectionLabel` reserves room for. It was `sm` here, and the row
          came out 32px against the other two headings' 24 — which is what this case caught.
        */
        action: {
          type: 'DropdownMenu',
          props: {
            triggerIcon: 'user-plus',
            triggerTitle: 'Who is on this',
            triggerVariant: 'ghost',
            size: 'xs',
            itemSize: 'sm',
            items: [],
          },
        },
      }),
    ],
  },
  tables: {},
});

/**
 * A call's transcript at whatever length a case asks for — the real `transcriptLines`.
 *
 * The real fragment rather than a stand-in, because the subject is what that fragment costs: its
 * query, its `$agent` per row, its speaker grouping. A hand-written list of `we-text` would measure
 * something nobody ships.
 *
 * Utterances vary in length and rotate between three speakers on purpose. Equal-length lines all
 * wrap identically and make layout cost look flatter than it is, and one speaker means the grouping
 * branch is never taken — both would flatter the thing being measured.
 */
const SPEAKERS = ['did:peer-a', 'did:peer-b', 'did:peer-c'];
const CALL = 'call-record-1';

const transcriptAt = (rows: number): Scenario => ({
  /*
    The feed's real shape: the rows inside a scroll area that follows the tail.

    Composed here rather than importing `transcriptFeed`, which reaches its rows through `$part` and
    so needs the module registry the harness does not mount. What matters is that the scroll area is
    PRESENT — it observes its own size and reads `scrollTop`/`scrollHeight` whenever that changes,
    which is the entire cost of resizing a panel full of transcript. Mounting the rows bare measures
    a resize with nobody watching, which is a different and much cheaper thing.
  */
  node: panelScroll({ pin: 'end', jump: 'both', children: [transcriptLines] }),
  tables: {
    CollectionBlock: [{ id: CALL, kind: 'call', title: 'Standup', createdAt: '2026-09-01T09:00' }],
    TextBlock: Array.from({ length: rows }, (_, i) => ({
      id: `utterance-${i}`,
      // What the scope drill-down resolves through — without it the relation finds nothing and the
      // scenario measures an empty list very quickly.
      parentId: CALL,
      text: `${'A line of what somebody said. '.repeat(1 + (i % 4))}(${i})`,
      author: SPEAKERS[i % SPEAKERS.length],
      // Ordered, and lexicographically sortable, so `order: { createdAt }` means something.
      createdAt: `2026-09-01T09:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`,
    })),
  },
  relations: {
    CollectionBlock: { children: { type: 'hasMany', target: 'TextBlock', foreignKey: 'parentId' } },
  },
  stores: {
    profileStore: { profiles: SPEAKERS.map((did, i) => ({ did, name: `Peer ${i + 1}` })) },
    /*
      The window's own state, stubbed at the module's defaults.

      Worth stating why these are here even where the fragment being measured does not read them: an
      unresolved `limit` is DROPPED rather than refused — the same widening an unresolved `where`
      gets — so a scenario that forgets them measures an unbounded query and reports the windowed
      version as having changed nothing. Which is exactly what this scenario did until it was run
      against the fix and reported no difference at all.
    */
    modules: {
      transcribe: {
        collectionId: CALL,
        callOnScreenLive: true,
        transcriptShown: 200,
        transcriptFromStart: false,
      },
    },
  },
});

/**
 * The canvas's reading strip, under the chrome it has to clear.
 *
 * The strip is `position: absolute`, and the question is not whether it renders — it always did — but
 * whether a reader can see it. The workshop pins a bar of pills over the whole route with
 * `position: fixed`, so a strip at the container's own top corner is *underneath* them: rendered,
 * measurable, correct in every jsdom assertion, and neither visible nor pressable. That is what shipped,
 * and it took somebody deleting the pills in devtools to find it.
 *
 * So the scenario puts a stand-in bar where the pills are — the same `top` and the same height, off the
 * band the template exports, so a theme that adds to control heights moves both together — and the case
 * asserts the two do not overlap. A case that hard-coded 68px would pass here and lie about every other
 * theme.
 *
 * `position: absolute` for the stand-in where the real bar is `fixed`: a fixed bar resolves against the
 * viewport, which in the app is where this route's top edge is, and in the harness is the top of the
 * page rather than the top of the mounted box. The vertical geometry under test is the same either way.
 *
 * The strip itself is the app's, imported. What is restated is the box around it — three props off the
 * canvas route — because the real first child is a `GraphView` and needs a graph host.
 */
const treeStripOverCanvas = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '100%', height: '420px', minHeight: '0', overflow: 'hidden', position: 'relative' },
    $localState: { ...TREE_LOCALS },
    $queries: { ...TREE_QUERIES },
    children: [
      // Stands in for the canvas: a sibling as tall as the container, which is what the strip floats over.
      { type: 'Column', props: { width: '100%', height: '100%', bg: 'surface-sunken' } },
      /*
        Stands in for the pinned pill bar. Addressed by its words in the case, and given the band's own
        `top` and `height` rather than numbers, so it cannot drift from what the template pins.
      */
      {
        type: 'Row',
        props: {
          position: 'absolute',
          top: CALL_CHROME_BAND.top,
          left: '300',
          height: CALL_CHROME_BAND.height,
          px: '300',
          ay: 'center',
          bg: 'surface-raised',
          r: 'pill',
          zIndex: 3,
        },
        children: [{ type: 'we-text', props: { variant: 'label' }, children: ['Call pill'] }],
      },
      treeStrip({ below: CALL_CHROME_BAND.bottom }),
    ],
  },
  tables: {
    // Two kinds to choose a spine from, and one reaction to order by — enough for every picker in the
    // strip to have something to show, which is what makes its width worth measuring.
    RelationshipType: [
      { id: 'rt-1', name: 'Supports', slug: 'supports' },
      { id: 'rt-2', name: 'Contradicts', slug: 'contradicts' },
    ],
    SignalType: [{ id: 'st-1', name: 'Agree', slug: 'agree', mode: 'toggle', aggregate: 'count' }],
  },
});

/**
 * The tree strip ordered by a reaction, with the Voices list holding three people — what the
 * canvas seed's summary would report — so the popover has rows to lay out.
 */
const voicesPopover = (): Scenario => {
  const base = treeStripOverCanvas();
  const column = base.node as SchemaNode & { $localState: Record<string, unknown> };
  column.$localState = {
    ...column.$localState,
    treeMode: { ...TREE_LOCALS.treeMode, initial: true },
    order: { ...TREE_LOCALS.order, initial: 'signal' },
    voiceSummary: {
      type: 'object',
      initial: {
        type: 'st-1',
        voices: [
          { author: 'did:key:ana', cards: 4, mean: 3.5 },
          { author: 'did:key:ben', cards: 2, mean: 1 },
          { author: 'pretend:1', cards: 1, mean: 5, name: 'Ada' },
        ],
      },
    },
  };
  return base;
};

/**
 * The same vocabulary panel with exactly ONE person's reaction on each type.
 *
 * Its own scenario rather than a width of the other one, because the count is the whole subject: a
 * summary saying "1 person" behind a press that reveals one row is three pieces of indirection in
 * front of something shorter than the thing hiding it, so one reactor is shown outright and the
 * summary is not drawn at all.
 *
 * That used to be a `total == 1` branch with the list written into both of its sides. It is now two
 * conditions over one list, which is the same answer in half the characters — and the case exists
 * because nothing else measures the one-person path: `signals:vocabulary` seeds two reactions per
 * type, so every assertion about it was about the crowd.
 */
const oneReactor = (): Scenario => {
  const base = vocabulary();
  /*
    The reader's own, so the row has something to say.

    This scenario seeds no profiles, so a peer resolves to no name and their row renders as an
    empty string — which is why `reactorDisclosure` asserts on "You" as well. One reaction, and it
    is the reader's.
  */
  const only = [
    { signalTypeId: 'st-like', value: 1, author: 'did:me' },
    { signalTypeId: 'st-stars', value: 5, author: 'did:me' },
  ];
  // The reactions are a literal on the `$each`, as they are in the scenario this builds on — the
  // display reads `row.signals`, so there is no table to seed.
  const each = base.node as SchemaNode & { props: { items: Record<string, unknown>[] } };
  each.props.items = [{ id: 'card-1', signals: only }];
  return base;
};

/**
 * A glyph that was told not to shrink, in a row with nothing else that can give.
 *
 * `flexShrink` is a recognised layout key and worked on `Column`/`Row`/`Grid`, which take their
 * styles inline — and did nothing at all on any `we-*` element, because the primitives reach CSS
 * by a second path and neither half of it knew the prop. 217 places across the composed templates
 * asked an icon, an avatar or a timestamp not to shrink and were ignored.
 *
 * Most of those never showed it: `we-timestamp` hard-codes `flex-shrink: 0` in its own CSS, and
 * an avatar in a byline is rarely under enough pressure to compress. So this row is built to apply
 * the pressure — a long unbreakable word beside a glyph, in a box too narrow for both — because a
 * case measured where the prop happens not to bite would have passed before the fix and after it.
 */
const unshrinkableBox = (): Scenario => {
  /*
    A box with a width it can be squeezed out of.

    An icon will not do, however tight the row: its SVG gives it a min-content floor at its own
    size, so it cannot shrink whether or not anything told it to. The item has to be one whose
    min-content is genuinely smaller than its width — short words inside a wider box — or the case
    measures the same number before the fix and after, which is exactly what the first draft of it
    did.
  */
  const pill: SchemaNode = {
    type: 'we-text',
    props: { width: '120px', flexShrink: '0', bg: 'surface-sunken' },
    children: ['one two three'],
  };
  return {
    node: {
      type: 'Column',
      props: { width: '100%', gap: '400' },
      children: [
        // Under pressure: a neighbour that wants more room than the row has left.
        {
          type: 'Row',
          props: { width: '100%', ay: 'center', gap: '200' },
          children: [pill, { type: 'we-text', children: ['several more words to crowd it out of its width'] }],
        },
        /*
          The same box with the row to itself, as the control.

          A width the case states as a number goes stale the day the type scale moves, and would
          then fail for a reason that has nothing to do with the prop. Two of them in one tree
          answer "did this one keep its width" without anybody having to know what the width is.
        */
        { type: 'Row', props: { width: '100%', ay: 'center', gap: '200' }, children: [pill] },
      ],
    },
    tables: {},
  };
};

/**
 * One card, and a way to change its display mode while it is on screen.
 *
 * `cardShell` draws its body through a single `CollapsedContent` whose props carry the mode,
 * rather than through a `$if` holding the body down both branches — which is what took every card
 * list in WE from three copies of its body to two. The saving is only safe if the two modes still
 * render what they rendered: clipped with a toggle when compact, and no wrapper at all when
 * expanded.
 *
 * The mode is switched by pressing, not by mounting twice, because the failure worth catching is a
 * reactivity one. A Solid component body runs ONCE, so deciding "is there anything to collapse"
 * with an early `return` freezes that decision at creation — every mode renders correctly on a
 * first paint and the card then keeps the first mode's shape for the rest of its life. Both modes
 * measured from a fresh mount would pass against exactly that bug.
 */
const collapsingCard = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '100%', p: '300', gap: '300' },
    $localState: { displayMode: { type: 'string', initial: 'compact' } },
    children: [
      {
        type: 'we-button',
        props: { size: 'sm', onClick: { $setLocal: 'displayMode', value: 'expanded' } },
        children: ['Expanded mode'],
      },
      {
        type: 'we-button',
        props: { size: 'sm', onClick: { $setLocal: 'displayMode', value: 'compact' } },
        children: ['Compact mode'],
      },
      cardShell({
        header: [{ type: 'we-text', props: { variant: 'heading-sm' }, children: ['A card'] }],
        // Comfortably past the 100px a compact card clips to, so "is it clipped" has an answer.
        body: Array.from({ length: 14 }, (_, i) => ({
          type: 'we-text',
          props: { tag: 'p' },
          children: [`Body line ${i + 1}`],
        })),
      }),
    ],
  },
  tables: {},
});

/**
 * Elements whose events fire on their own, each wired to a write, rendered as a space template is.
 *
 * Event props bind by shape — any `on[A-Z]…` key holding an action list — so a template reaches every
 * event an element can fire, including the ones nobody causes. Each of these once ran its action on
 * render. `record.create` is the real write a template names, behind the real space-tier bag with the
 * gesture gate on; only the store underneath is a stub, marking the page so the case can see a call.
 *
 * The button is the other half: pressed by the case, its write must go through, or the gate is simply
 * refusing everything. The two `x-late-emitter`s are the same question asked after the press has
 * finished dispatching — one answering a press, one answering nobody.
 */
const selfFiringEvents = (): Scenario => {
  const write = (name: string) => [{ $invoke: 'record.create', args: ['Probe', { probe: name }] }];
  return {
    node: {
      type: 'Column',
      props: { width: '100%', gap: '200' },
      children: [
        { type: 'button', props: { id: 'pressed', onClick: write('control-click') }, children: ['press me'] },
        { type: 'img', props: { src: '/does-not-exist.png', alt: '', onError: write('img-error') } },
        {
          type: 'img',
          props: {
            src: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
            alt: '',
            onLoad: write('img-load'),
          },
        },
        { type: 'details', props: { open: true, onToggle: write('details-toggle') }, children: ['open on mount'] },
        { type: 'input', props: { autofocus: true, onFocus: write('autofocus') } },
        // Answers its own press late — after the press has finished — as a crop or a lookup does.
        { type: 'x-late-emitter', props: { id: 'late', onDone: write('late-pressed') }, children: ['press me later'] },
        // Answers nobody, late: emits once after mounting.
        { type: 'x-late-emitter', props: { auto: true, onDone: write('late-unasked') } },
      ],
    },
    tables: {},
    bag: 'space',
    stores: {
      record: {
        create: (_entity: string, fields: { probe: string }) =>
          document.body.setAttribute(`data-fired-${fields.probe}`, ''),
      },
    },
  };
};

/**
 * Ways a template might run code of its own, rendered as a space template is.
 *
 * Each tries to mark the page, and before the element allowlist three of them did: a `script` ran, an
 * `iframe` with `srcdoc` ran with access to the page, and a `javascript:` link ran on a click. A
 * string `onerror` did not run but threw while mounting, taking the whole render down — so the
 * marker at the end is a check that the rest of the template still drew.
 */
const codeInTemplate = (): Scenario => {
  const mark = (name: string) => `document.body.setAttribute('data-ran-${name}', '')`;
  return {
    node: {
      type: 'Column',
      props: { width: '100%', gap: '200' },
      children: [
        { type: 'script', children: [mark('script')] },
        { type: 'iframe', props: { srcdoc: `<script>parent.${mark('srcdoc')}</script>` } },
        { type: 'img', props: { src: '/does-not-exist.png', alt: '', onerror: mark('onerror') } },
        { type: 'a', props: { id: 'js-link', href: `javascript:${mark('jshref')}` }, children: ['link'] },
        // The same URL, built by an expression rather than written down.
        {
          type: 'a',
          props: { id: 'js-expr', href: { $: `'javascript:' + "${mark('jsexpr').replace(/"/g, '\\"')}"` } },
          children: ['built'],
        },
        // And handed to a design-system link, which draws its own anchor inside a shadow root.
        { type: 'we-link', props: { id: 'js-we-link', href: `javascript:${mark('welink')}` }, children: ['we-link'] },
        {
          type: 'embed',
          props: { src: `data:text/html,<script>parent.${mark('embed')}</script>`, type: 'text/html' },
        },
        { type: 'span', props: { id: 'still-here' }, children: ['the rest of the template drew'] },
      ],
    },
    tables: {},
    bag: 'space',
  };
};

/**
 * A space's picture, set from its header as the Default template sets it: an `EditableImage` whose
 * `onImageChange` is the kit's `spaceImageChange` — the host makes the chosen file into what the
 * record stores, then the space's operation writes it. Drawn through the bag a space template is
 * given, with the gesture gate enforcing, so the press that saves the crop is what has to pay for
 * both steps. Each step, as it is reached, is written where the case can read it.
 */
const spacePicture = (): Scenario => {
  const reached = (step: string, detail: unknown) => {
    const into = ((globalThis as Record<string, unknown>).__spacePicture ??= []) as unknown[];
    into.push({ step, detail });
  };
  return {
    node: {
      type: 'Column',
      props: { width: '100%', p: '400' },
      children: [
        {
          type: 'EditableImage',
          props: {
            src: { $: 'spaceSettings.currentSpace.avatar' },
            alt: 'Profile picture',
            fit: 'cover',
            width: '120px',
            height: '120px',
            placeholderIcon: 'users-three',
            onImageChange: spaceImageChange('avatar'),
          },
        },
      ],
    },
    tables: {},
    bag: 'space',
    stores: {
      spaceStore: {
        mutedDids: [],
        members: [],
        currentSpace: { id: 'space-1', name: 'The Allotment', avatar: '' },
        prepareSpaceImage: (field: string, file: File) => {
          reached('prepare', { field, isFile: file instanceof File });
          return Promise.resolve({ data_base64: 'iVBORw0KGgo=', name: 'space-image', file_type: 'image/png' });
        },
      },
      ops: {
        run: (name: string, params?: Record<string, unknown>) => {
          reached('run', { name, space: params?.space, field: params?.field, image: params?.image });
          return Promise.resolve();
        },
      },
    },
  };
};

/**
 * A space's 64px tile with the camera under the pointer (`affordance: 'camera'`), as the space panel's Overview
 * draws it: one with no picture (its letters on its colour) and one with a picture, which opens a
 * menu. For the badge's centring, the veil hiding the letters, and the menu's entries.
 */
const spacePictureCamera = (): Scenario => {
  const letters: SchemaNode = {
    type: 'Column',
    props: { width: '100%', height: '100%', ax: 'center', ay: 'center', bg: 'accent', color: 'on-accent' },
    children: [{ type: 'we-text', props: { fontSize: '500', fontWeight: 'semibold' }, children: ['CC'] }],
  };
  const tile = (probe: string, src: string, cover = false): SchemaNode => ({
    type: 'Column',
    props: { 'data-probe': probe, p: '300' },
    children: [
      {
        type: 'EditableImage',
        props: {
          src,
          alt: 'Space picture',
          ...(cover
            ? { width: '16rem', height: '4rem', aspect: 4, r: '0', cropTitle: 'Cover', saveLabel: 'Save cover' }
            : {
                width: '4rem',
                height: '4rem',
                cropTitle: 'Space picture',
                cropFrameRadius: 0.28,
                cropPreviews: [
                  { width: 64, height: 64, label: 'Space panel' },
                  { width: 40, height: 40, label: 'Sidebar' },
                  { width: 24, height: 24, label: 'In a list' },
                ],
              }),
          r: cover ? '0' : '650',
          bg: 'transparent',
          ring: '0 0 0 4px var(--we-role-surface)',
          affordance: 'camera',
          uploadLabel: 'Add a space picture',
          editLabel: 'Change the space picture',
          onImageChange: { $setLocal: 'changed', value: true },
          onImageRemove: { $setLocal: 'removed', value: true },
        },
        children: [letters],
      },
    ],
  });
  const picture =
    "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='32' fill='%23e8c39e'/><rect y='32' width='64' height='32' fill='%234a7c3a'/></svg>";
  return {
    node: {
      type: 'Row',
      props: { gap: '600', p: '500', bg: 'surface', width: 'max-content' },
      children: [tile('empty', ''), tile('pictured', picture), tile('cover', picture, true)],
    },
    tables: {},
  };
};

/**
 * A template reading the page through what a handler hands it (coasys/we#282).
 *
 * The page holds a secret in storage and a cookie, as a signed-in app holds its session token. One
 * press tries every route to them that once worked — the event's target, a node kept in a local and
 * read later, and `pick()` — and writes whatever came back where the case can read it. `clicked` is
 * there so a handler that never ran cannot pass as one that found nothing.
 */
const pageThroughEvent = (): Scenario => {
  localStorage.setItem('we-reach-secret', 'TOP-SECRET');
  document.cookie = 'we-reach=SESSION-COOKIE';
  const page = 'event.target.ownerDocument';
  return {
    node: {
      type: 'Column',
      $localState: {
        clicked: { type: 'boolean', initial: false },
        node: { type: 'object', initial: null },
        leaked: { type: 'string', initial: '' },
      },
      props: { width: '100%', gap: '200' },
      children: [
        {
          type: 'button',
          props: {
            id: 'reach',
            onClick: [
              { $setLocal: 'clicked', value: true },
              { $setLocal: 'node', value: { $: 'event.target' } },
              {
                $setLocal: 'leaked',
                // `+` joins as text and reads an absent value as '', so a clean run leaves '|||'.
                value: {
                  $: [
                    `${page}.cookie`,
                    `${page}.defaultView.localStorage['we-reach-secret']`,
                    'local.node.ownerDocument.cookie',
                    "pick(event.target, ['ownerDocument']).ownerDocument.cookie",
                  ].join(" + '|' + "),
                },
              },
            ],
          },
          children: ['Reach'],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'local.clicked' },
            then: { type: 'span', props: { id: 'reach-ran' }, children: ['ran'] },
          },
        },
        { type: 'span', props: { id: 'reach-leaked' }, children: [{ $: 'local.leaked' }] },
      ],
    },
    tables: {},
    bag: 'space',
  };
};

/**
 * Sliders with labelled marks, one at each size the thumb differs at, so a mark's place can be
 * checked against where the thumb really goes rather than against the arithmetic that placed it.
 */
const sliderMarks = (): Scenario => ({
  node: {
    type: 'Column',
    props: { gap: '600', p: '400' },
    children: (['sm', 'md', 'lg'] as const).map((size) => ({
      type: 'we-slider',
      props: {
        size,
        min: 0,
        max: 1,
        step: 0.001,
        value: 0.5,
        marks: [
          { value: 0, label: 'Jan 2026' },
          { value: 0.25, label: 'Apr' },
          { value: 0.5, label: 'Jul' },
          { value: 0.75, label: 'Oct' },
          { value: 1, label: 'Jan 2027' },
        ],
      },
    })),
  },
  tables: {},
});

/**
 * A section folded and unfolded in place by `$animate` with a reveal — how a rail group's rows
 * open — with a line under it whose position says how open the section is.
 */
const foldingSection = (): Scenario => ({
  node: {
    type: 'Column',
    $localState: { open: { type: 'boolean', initial: true } },
    props: { width: '100%', gap: '200' },
    children: [
      { type: 'we-button', props: { id: 'fold-toggle', onClick: { $toggleLocal: 'open' } }, children: ['Toggle'] },
      {
        type: '$animate',
        props: {
          condition: { $: 'local.open' },
          enterTransition: [{ type: 'reveal', duration: 300, easing: 'ease-in-out' }],
          exitTransition: [{ type: 'reveal', duration: 300, easing: 'ease-in-out' }],
        },
        children: [{ type: 'Column', props: { height: '200px', bg: 'surface-sunken' } }],
      },
      { type: 'we-text', props: { id: 'below-fold' }, children: ['Below'] },
    ],
  },
  tables: {},
});

/**
 * The host's prompt for an app installed from a file, with everything it can say in it: provenance,
 * what it adds, what it will be able to do, modules turned on and missing, the spaces to set up,
 * the display policy and inert references. What the buttons do is marked on the body.
 */
const bundleInstallPrompt = (): Scenario => ({
  node: bundlePrompt,
  tables: {},
  stores: {
    bundleStore: {
      pendingInstall: {
        name: 'Field Guide',
        icon: 'binoculars',
        version: '1.0.0',
        author: 'Levels Naturalists',
        fileName: 'field-guide.bundle.json',
        updates: '',
        // The host's own sentence, as the store writes it for an unsigned file.
        provenance: provenanceOf({
          fileName: 'field-guide.bundle.json',
          author: 'Levels Naturalists',
          updates: '',
          check: { level: 'unverified' } as never,
          newAuthor: false,
        }),
        adds: [
          'Its own app, “Field Guide” — the chrome around every space',
          '3 sections: “Species”, “Sightings”, “Map”',
        ],
        capabilities: ['Read and write the content of this space'],
        blocked: ['weApp.runtime.trustAgent'],
        modulesToTurnOn: ['Polls'],
        modulesNotInBuild: ['globe'],
        recordTypes: ['Species', 'Sighting'],
        needsSpace: true,
        startsSpace: true,
        display: 'ours',
      },
      installTo: 'space',
      setInstallTo: () => {},
      spaceChoices: [
        { id: 'levels', name: 'Somerset Levels', avatar: '', chosen: true, done: false, here: true },
        { id: 'garden', name: 'Garden Club', avatar: '', chosen: false, done: true, here: false, kit: '' },
        { id: 'allotment', name: 'Allotment', avatar: '', chosen: false, done: false, here: false },
      ],
      toggleSpace: (id: string) => document.body.setAttribute('data-bundle-toggled', id),
      confirmInstall: () => document.body.setAttribute('data-bundle-confirmed', ''),
      cancelInstall: () => document.body.setAttribute('data-bundle-cancelled', ''),
    },
  },
});

/**
 * The same prompt raised by another file for an app already installed: a newer version asking for
 * more than the installed one was agreed to, one asking for nothing new, and the very file the
 * installed one came from.
 */
const bundleUpdatePrompt =
  (
    newInVersion: { capabilities: string[]; modules: string[]; recordTypes: string[] } | null,
    more: Record<string, unknown> = {},
  ) =>
  (): Scenario => {
    const base = bundleInstallPrompt();
    const bundleStore = base.stores?.bundleStore as { pendingInstall: Record<string, unknown> };
    return {
      ...base,
      stores: {
        ...base.stores,
        bundleStore: {
          ...bundleStore,
          pendingInstall: { ...bundleStore.pendingInstall, version: '1.1.0', updates: '1.0.0', newInVersion, ...more },
        },
      },
    };
  };

/**
 * The safe-mode banner after an app did not finish loading, with another app to leave into. Which way
 * out was taken is marked on the body.
 */
/** The social DNA registry the deployment ships, as the create dialog and the space settings read it. */
const socialDnaFor = (() => {
  const facts = {
    app: { source: { bundle: 'coasys', version: '1', piece: 'app' } },
    builtIn: [coasysBundle, projectManagementBundle].map((bundle) => bundlePieces(bundle as never)),
    seed: undefined,
  };
  const all = socialDnaList(facts);
  return { list: all.map(socialDnaEntry), defaults: defaultSocialDna(facts, all) };
})();

/**
 * The create-space modal on a deployment that can share a space both ways, listed as the AD4M
 * backend lists them: the server link language with AD4M's two link servers first, then
 * peer-to-peer. The sharing option and server `createSpace` was given are marked on the body, with the
 * social DNA ids it was given.
 */
const createSpaceShared = (): Scenario => ({
  node: createSpaceModal as SchemaNode,
  tables: {},
  stores: {
    spaceStore: {
      sharingOptions: sharingPickerOptions([
        {
          id: 'Qm-server',
          name: 'server-link-language',
          kind: 'server',
          servers: ['https://links.example.org', 'https://link-staging.coasys.app'],
        },
        { id: 'Qm-p2p', name: 'perspective-diff-sync', kind: 'peer-to-peer' },
      ]),
      defaultSharing: 'Qm-server',
      // The real registry, made from the built-in bundles the deployment ships: Coasys is the app in
      // use, so it is ticked until somebody ticks otherwise.
      socialDna: socialDnaFor.list,
      defaultSocialDna: socialDnaFor.defaults,
      createSpace: async (...args: unknown[]) => {
        document.body.setAttribute('data-created', JSON.stringify(args.slice(7, 9)));
        document.body.setAttribute('data-social-dna', JSON.stringify(args[9] ?? null));
      },
    },
    shellStore: { setCreateSpaceOpen: () => {} },
    datasetStore: { globalDataset: null, globalSpaceConfigured: false },
  },
});

/** Activity with one of each kind across two spaces, two of them new. */
const activityRows = (): Scenario => {
  const row = (id: string, kind: string, author: string, at: string, more: Record<string, unknown> = {}) => ({
    id,
    kind,
    author,
    at,
    text: '',
    about: '',
    opens: `record-${id}`,
    spaceId: 'space-a',
    spaceName: 'Larch House',
    spaceAvatar: '',
    isNew: false,
    today: false,
    ...more,
  });
  return {
    node: { type: 'Column', props: { width: '100%', height: '800px' }, children: [activityTemplate as SchemaNode] },
    tables: {},
    stores: {
      activityStore: {
        available: true,
        loaded: true,
        unread: 0,
        items: [
          row('m1', 'mention', 'did:key:ade', '2026-12-18T09:00:00Z', {
            text: '@Iris can you add the Harlow quote to the decision?',
            isNew: true,
            today: true,
          }),
          row('r1', 'reply', 'did:key:mei', '2026-12-18T08:00:00Z', {
            text: 'I can bring the long ladder',
            about: 'Work day tools',
            spaceId: 'space-b',
            spaceName: 'Everyday',
            isNew: true,
            today: true,
          }),
          row('reactions:p1', 'reaction', 'did:key:tomas', '2026-12-17T18:00:00Z', {
            about: 'House agreement — draft 3',
            others: 2,
          }),
          row('g1', 'going', 'did:key:priya', '2026-12-17T12:00:00Z', { about: 'Summer party' }),
        ],
        openItem: async (id: string) => void document.body.setAttribute('data-opened', id),
        markSeen: async () => {},
      },
      profileStore: {
        profiles: [
          { did: 'did:key:ade', name: 'Ade Bello', avatar: '' },
          { did: 'did:key:mei', name: 'Mei Chen', avatar: '' },
          { did: 'did:key:tomas', name: 'Tomás Vidal', avatar: '' },
          { did: 'did:key:priya', name: 'Priya Nair', avatar: '' },
        ],
      },
    },
  };
};

/** Messages with one conversation open, its lines from both sides, and a request waiting. */
const messagesOpen = (): Scenario => {
  const ME = 'did:key:iris';
  const conversation = (key: string, other: string, lastText: string, more: Record<string, unknown> = {}) => ({
    key,
    title: '',
    members: [ME, other],
    others: [other],
    state: 'joined',
    lastAt: '2026-12-18T09:00:00Z',
    lastSentAt: '2026-12-18T09:00:00Z',
    lastText,
    lastFrom: other,
    lastFromMe: false,
    unread: false,
    unreadCount: 0,
    ...more,
  });
  const ade = conversation('k1', 'did:key:ade', 'I will bring the long ladder');
  const mark =
    (name: string) =>
    (...args: unknown[]) => {
      document.body.setAttribute(`data-${name}`, JSON.stringify(args));
      return Promise.resolve();
    };
  return {
    node: { type: 'Column', props: { width: '100%', height: '800px' }, children: [messagesTemplate as SchemaNode] },
    tables: {},
    stores: {
      messagesStore: {
        offered: true,
        supported: true,
        loaded: true,
        unread: 1,
        conversations: [ade, conversation('k2', 'did:key:mei', 'See you Saturday', { unread: true, unreadCount: 2 })],
        requests: [conversation('k3', 'did:key:marta', 'Is the seed swap open to anyone?', { state: 'request' })],
        people: ['did:key:ade', 'did:key:mei'],
        sharedSpaces: { 'did:key:ade': [], 'did:key:mei': [] },
        current: 'k1',
        currentConversation: ade,
        lines: [
          {
            key: 'l1',
            from: 'did:key:ade',
            mine: false,
            text: 'Are you coming on Saturday?',
            sentAt: '2026-12-18T08:00:00Z',
            edited: false,
            deleted: false,
            failed: false,
            reactions: [{ emoji: '🎉', count: 1, mine: true }],
            newDay: true,
            firstOfRun: true,
            lastOfRun: true,
          },
          {
            key: 'l2',
            from: ME,
            mine: true,
            text: 'Yes, at ten',
            sentAt: '2026-12-18T08:30:00Z',
            edited: true,
            deleted: false,
            failed: false,
            reactions: [],
            newDay: false,
            firstOfRun: true,
            lastOfRun: true,
          },
          {
            key: 'l3',
            from: 'did:key:ade',
            mine: false,
            text: 'I will bring the long ladder',
            sentAt: '2026-12-18T09:00:00Z',
            edited: false,
            deleted: false,
            failed: false,
            reactions: [],
            newDay: false,
            firstOfRun: true,
            lastOfRun: true,
          },
        ],
        open: mark('opened'),
        close: mark('closed'),
        send: mark('sent'),
        accept: mark('accepted'),
        decline: mark('declined'),
        block: mark('blocked'),
        react: mark('reacted'),
        edit: mark('edited'),
        remove: mark('removed'),
        startDirect: mark('started'),
        start: mark('started'),
        refreshPeople: () => Promise.resolve(),
      },
      profileStore: {
        profiles: [
          { did: 'did:key:ade', name: 'Ade Bello', avatar: '' },
          { did: 'did:key:mei', name: 'Mei Chen', avatar: '' },
          { did: 'did:key:marta', name: 'Marta Quill', avatar: '' },
        ],
      },
    },
  };
};

/** The phone's tabs over a page, with messages and activity waiting; `scale` 1 is an app with neither. */
const phoneTabs = (scale?: number): Scenario => {
  const bare = scale === 1;
  const mark =
    (name: string) =>
    (...args: unknown[]) => {
      document.body.setAttribute(`data-${name}`, JSON.stringify(args));
      return Promise.resolve();
    };
  return {
    node: { type: 'Column', props: { width: '100%', height: '100vh', position: 'relative' }, children: [phoneTabBar] },
    tables: {},
    stores: {
      layoutStore: { narrowWindow: true, chromeCovered: false },
      shellStore: { activeView: 'messages', openView: mark('view'), closeView: mark('closed') },
      appStore: { deactivateApp: () => Promise.resolve() },
      messagesStore: { offered: !bare, unread: 2, requests: [{ key: 'k3' }] },
      activityStore: { available: !bare, unread: 120, markSeen: mark('seen') },
    },
  };
};

/** The space settings at Vocabulary, with the social DNAs this space can have: one set up, one to add. */
const spaceVocabularyBundles = (): Scenario => ({
  node: { type: 'Column', props: { width: '100%', height: '900px' }, children: [spaceSettingsPanel] },
  tables: {},
  stores: {
    datasetStore: { currentDataset: { id: 'space-1' } },
    shellStore: { spaceSettingsTab: 'vocabulary' },
    bundleStore: {
      busy: false,
      socialDnaHere: socialDnaFor.list.map((entry) => ({ ...entry, installed: entry.id === 'coasys' })),
      addHere: async (id: string) => {
        document.body.setAttribute('data-added', id);
      },
    },
    spaceStore: {
      mutedDids: [],
      spaces: [
        {
          id: 'space-1',
          spaceId: 'space-1',
          name: 'Riverside',
          description: '',
          avatar: '',
          kind: 'shared',
          loading: false,
          canAdminister: true,
          location: null,
          defaultTemplateId: '',
          defaultThemeId: '',
        },
      ],
    },
  },
});

/** The Coasys tree with the shell's two ways out marked on the body: where the Social DNA "+" went. */
const coasysTreeDnaPlus = (): Scenario => {
  const base = coasysTreeDna();
  return {
    ...base,
    stores: {
      ...base.stores,
      shellStore: {
        ...(base.stores?.shellStore as object | undefined),
        openSpaceSettings: (tab?: string) => document.body.setAttribute('data-settings', String(tab)),
        openView: (view: string) => document.body.setAttribute('data-view', String(view)),
      },
    },
  };
};

const safeModeLeaving = (): Scenario => ({
  node: safeModeBanner,
  tables: {},
  stores: {
    templateStore: {
      safeMode: { on: true, reason: 'unfinished-render', template: 'Field Guide' },
      appTemplateOptions: [
        { label: 'Workbench', value: 'workbench', icon: 'house', editable: false },
        { label: 'Field Guide', value: 'field-guide', icon: 'binoculars', editable: false },
      ],
      leaveSafeMode: () => document.body.setAttribute('data-left', ''),
      leaveSafeModeInto: (id: string) => document.body.setAttribute('data-left-into', id),
    },
  },
});

/**
 * A rail shaped like the Coasys app's: 72px closed with a border, a reorderable group of spaces (each
 * with a settings cog at its end, as WE's sidebar draws them) with a row at its foot that opens a
 * menu, and a footer holding an icon row and a person behind a menu.
 * Every kind of row the rail draws, in each of the two places a row can sit.
 */
/**
 * The top of the space's assistant at the two widths it is drawn at: over a new space, and in its
 * panel. A long description, which has to stop short of the people and the call, and an admin, who
 * gets the pencil.
 */
const assistantTop = (): Scenario => ({
  node: {
    type: 'Column',
    props: { gap: '600', p: '400', bg: 'page' },
    children: [1100, 440].map((width) => ({
      type: 'Column',
      props: { width: `${width}px`, px: '400', py: '300', border: '1px solid border', r: '300' },
      children: [assistantHeader],
    })),
  },
  tables: {},
  stores: {
    spaceStore: {
      mutedDids: [],
      members: [],
      currentSpace: {
        id: 'space-1',
        uuid: 'space-1',
        name: 'Riverside Book Club',
        description:
          'We meet on the first Thursday of the month to argue about what to read next, and sometimes to read it.',
        avatar: '',
      },
    },
    policyStore: { canAdministerCurrentSpace: true },
  },
});

/** `extra` spaces beside the two, for a rail taller than its window. */
const appRail = (extra = 0): Scenario => {
  const space = (id: string, name: string) =>
    railItem({
      id,
      avatar: { src: '', name, hash: id },
      label: name,
      onClick: { $setLocal: 'picked', value: id },
      // A space's settings beside it, as WE's sidebar draws them.
      action: { icon: 'gear', label: 'Space settings', onClick: { $setLocal: 'cog', value: id } },
    });
  const menu = (label: string, row: SchemaNode): SchemaNode => ({
    type: 'DropdownMenu',
    props: { placement: 'right-start', items: [{ id: 'one', label }] },
    children: [row],
  });
  return {
    node: {
      type: 'Column',
      props: { id: 'rail-host', height: '640px' },
      children: [
        railShell({
          collapsedWidth: '72px',
          expandedWidth: '256px',
          position: 'static',
          border: '1px solid border',
          localState: { picked: { type: 'string', initial: '' }, cog: { type: 'string', initial: '' } },
          footer: {
            type: 'Column',
            props: { width: '100%', gap: '200' },
            children: [
              { type: 'span', props: { id: 'cog-pressed', 'data-cog': { $: 'local.cog' } } },
              railItem({ icon: 'gear-six', label: 'Settings' }),
              menu(
                'Profile',
                railItem({ avatar: { src: '', name: 'Ada Lovelace', hash: 'did:ada' }, label: 'Ada Lovelace' }),
              ),
            ],
          },
          children: [
            railGroup({
              id: 'spaces',
              label: 'Spaces',
              reorderable: true,
              children: [
                space('s1', 'Garden'),
                space('s2', 'A space with a name long enough to truncate'),
                ...Array.from({ length: extra }, (_, i) => space(`x${i}`, `Extra ${i}`)),
              ],
              after: [menu('Create a space', railItem({ icon: 'plus', label: 'Add a space' }))],
            }),
          ],
        }),
      ],
    },
    tables: {},
  };
};

/**
 * WE's own sidebar beside the Settings overlay, on its Devices page, as a window of a given width.
 *
 * The real `sidebar` and the real `settingsTemplate`, with only the route outlet filled by a stand-in
 * page — the page's own rows read stores this harness does not mount, and what is measured here is
 * the frame around them: whether the rail stays a rail and the page has the room beside it. `scale`
 * is the window's width, because the sidebar answers to the window (`layoutStore.narrowWindow`) while
 * Settings answers to its own surface, and a case sweeps the two together.
 */
const shellSettings = (scale?: number): Scenario => {
  const windowWidth = scale ?? 1280;
  const page: SchemaNode = {
    type: 'Column',
    props: { gap: '400', id: 'settings-page' },
    children: [
      { type: 'we-text', props: { variant: 'heading-md' }, children: ['Devices'] },
      {
        type: 'we-text',
        props: { color: 'text-muted' },
        children: ['Each device that can sign for you holds a key of its own. Revoke one you no longer use.'],
      },
      {
        type: 'Row',
        props: { gap: '300', ay: 'center' },
        children: [
          { type: 'we-icon', props: { name: 'device-mobile' } },
          { type: 'we-text', children: ['This phone'] },
        ],
      },
    ],
  };
  const fill = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(fill);
    if (!node || typeof node !== 'object') return node;
    if ((node as SchemaNode).type === '$routes') return page;
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fill(v)]));
  };
  const {
    meta: _meta,
    routes: _routes,
    ...settings
  } = settingsTemplate as SchemaNode & { meta?: unknown; routes?: unknown };
  /*
    A router that moves, so a case can go from a phone's list to a page and back. Opened on Devices,
    as a link into Settings would open it; the stand-in page is drawn whatever the path.
  */
  const [path, setPath] = createSignal('/devices');
  const routeStore = {
    params: {},
    templateSegments: [],
    get currentPath() {
      return path();
    },
    get segments() {
      return path().split('/').filter(Boolean);
    },
    navigate: (to: string) => setPath(to),
  };
  return {
    node: {
      type: 'Column',
      // The mount is the window: the frame below is placed in it, so a 412px mount is a 412px window.
      props: { width: '100%', height: '100vh', position: 'relative', overflow: 'hidden' },
      children: [
        sidebar,
        {
          type: 'Column',
          // Where the app's frame puts a shell view: beside the 80px rail, or under a phone's 56px bar.
          props: {
            id: 'settings-frame',
            position: 'absolute',
            top: windowWidth < 640 ? '56px' : '0',
            left: windowWidth < 640 ? '0' : '80px',
            right: '0',
            bottom: '0',
          },
          children: [
            {
              type: '$surface',
              props: { height: '100%', overflow: 'auto' },
              children: [fill(settings) as SchemaNode],
            },
          ],
        },
      ],
    },
    tables: {},
    stores: {
      sessionStore: { bootState: 'ready', devTools: false, devFeatures: false, isGuest: false },
      shellStore: { activeView: 'settings' },
      layoutStore: { panelMaximised: false, narrowWindow: windowWidth < 640 },
      routeStore,
      templateStore: { brand: { name: 'WE' } },
      runtimeStore: { canManageAi: true, canManageApps: true },
      datasetStore: { marketplaceConfigured: false },
      appStore: { apps: [], appsWithWe: [], activeAppId: null },
      spaceStore: { mutedDids: [], currentSpace: { id: 'space-1' }, members: [], spaces: [] },
    },
  };
};

/**
 * A space's settings panel, as a window of a given width shows it: on a phone covering the window
 * (`PanelLane`'s `foldEmpty`), on a desktop in its 340px lane beside the space.
 *
 * The real `spaceSettingsPanel` over one space. Its sections read stores this harness does not
 * mount, and what is measured is the frame around them: the tabs, or on a phone the list of
 * sections and a section under Back. `scale` is the window's width, which `layoutStore.narrowWindow`
 * answers to.
 */
const spaceSettingsPanelScenario = (scale?: number): Scenario => {
  const windowWidth = scale ?? 1280;
  return {
    node: {
      type: 'Column',
      props: {
        id: 'space-settings',
        width: windowWidth < 640 ? '100%' : '340px',
        height: '100vh',
        overflow: 'hidden',
        bg: 'chrome',
      },
      children: [{ type: '$surface', props: { height: '100%' }, children: [spaceSettingsPanel] }],
    },
    tables: {},
    stores: {
      shellStore: { spaceSettingsTab: 'about', spaceSettingsFocus: '' },
      layoutStore: { narrowWindow: windowWidth < 640 },
      datasetStore: { currentDataset: { id: 'space-1' } },
      // Under their store names: the harness lends `shell.spaces` and `appearance.brand` from these.
      spaceStore: {
        spaces: [{ id: 'space-1', name: 'Club Business', kind: 'shared', canAdminister: false }],
        spaceInvites: {},
      },
      templateStore: { brand: { name: 'WE' } },
      sessionStore: { bootState: 'ready', devTools: false, devFeatures: false, isGuest: false },
    },
  };
};

/**
 * The top of the Coasys tree under Glow: a rounded-square space face, a two-line description, and a
 * tree with one row selected — the pieces whose look is the theme's or the primitive's to get right.
 */
const coasysTreeTop = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const item = (value: string, label: string): SchemaNode => ({
    type: 'we-tree-item',
    props: { value },
    children: [{ type: 'we-text', children: [label] }],
  });
  return {
    node: {
      type: 'Column',
      theme: glow,
      props: { width: '280px', gap: '300', p: '300', bg: 'chrome' },
      children: [
        { type: 'we-avatar', props: { id: 'space-face', size: 'xl', r: '600', initials: 'Coasys', hash: 'c1' } },
        { type: 'we-avatar', props: { id: 'person-face', size: 'xl', initials: 'Ada', hash: 'p1' } },
        {
          type: 'we-text',
          props: { id: 'purpose', variant: 'footnote', lines: 2 },
          children: [
            'A space for the people building Coasys: its calls, the channels where the work is talked through, and the flows that carry it from a proposal to a release.',
          ],
        },
        {
          type: 'we-tree',
          props: { label: 'This space', selected: 'b' },
          children: [
            item('a', 'General'),
            item('b', 'Design'),
            // A group row with its count, as the tree draws it.
            treeRow({
              value: 'people',
              label: 'People',
              icon: 'users',
              badge: { type: 'we-badge', props: { id: 'row-count', variant: 'soft', size: 'xs' }, children: ['1'] },
            }),
            // A group with nothing in it yet: no caret, nothing to open.
            { type: 'we-tree-item', props: { value: 'empty', expandable: false }, children: ['Social DNA'] },
            // An open group with a child, whose content must sit a step in from a top-level leaf's.
            {
              type: 'we-tree-item',
              props: { value: 'group', open: true },
              children: [
                'Calls',
                { type: 'we-tree-item', slot: 'children', props: { value: 'kid' }, children: ['Standup'] },
              ],
            },
          ],
        },
        { type: 'Search', props: { placeholder: 'Find or ask' } },
        // An eyebrow with no size of its own: Glow's overline role sizes it.
        { type: 'we-text', props: { id: 'eyebrow', variant: 'overline' }, children: ['Space'] },
      ],
    },
    tables: {},
  };
};

/**
 * A tree with its caret at the end, four levels deep under Glow, with a deep row selected: the layout
 * the Coasys tree uses. Its guides drop from each row's glyph, and a lit row starts on its parent's
 * guide with Glow's mint bar on the line.
 */
const treeCaretEnd = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const count = (n: number): SchemaNode => ({
    type: 'we-badge',
    props: { variant: 'soft', size: 'xs' },
    children: [String(n)],
  });
  const row = (value: string, label: string, icon: string, children?: SchemaNode[], nested = true): SchemaNode =>
    treeRow({
      value,
      label,
      icon,
      nested,
      ...(children ? { open: true, children, badge: count(children.length) } : {}),
    });
  return {
    node: {
      type: 'Column',
      theme: glow,
      props: { width: '280px', p: '300', bg: 'chrome' },
      children: [
        {
          type: 'we-tree',
          props: { label: 'This space', selected: 'icons', caret: 'end', lead: TREE_LEAD },
          children: [
            row(
              'channels',
              'Channels',
              'chats-circle',
              [
                row('general', 'General', 'hash'),
                row('product', 'Product', 'hash', [
                  row('design', 'Design', 'hash', [row('icons', 'Icons', 'hash'), row('type', 'Type', 'hash')]),
                  row('roadmap', 'Roadmap', 'hash'),
                ]),
                row('random', 'Random', 'hash'),
              ],
              false,
            ),
            row('calls', 'Calls', 'phone', undefined, false),
            row('people', 'People', 'users', [row('ada', 'Ada', 'user'), row('lin', 'Lin', 'user')], false),
          ],
        },
      ],
    },
    tables: {},
  };
};

/**
 * WE's rail with Messages and Activity each holding something, and the shell marking on the body which
 * page a press opened and whether Activity was marked seen: for the quick looks beside the two buttons.
 */
const railQuickLooks = (): Scenario => {
  const mark =
    (name: string) =>
    (...args: unknown[]) => {
      document.body.setAttribute(`data-${name}`, JSON.stringify(args));
      return Promise.resolve();
    };
  const conversation = (key: string, other: string, lastText: string, unreadCount = 0) => ({
    key,
    title: '',
    members: ['did:key:iris', other],
    others: [other],
    state: 'joined',
    lastAt: '2026-12-18T09:00:00Z',
    lastSentAt: '2026-12-18T09:00:00Z',
    lastText,
    lastFrom: other,
    lastFromMe: false,
    unread: unreadCount > 0,
    unreadCount,
  });
  return {
    node: {
      type: 'Column',
      props: { width: '100%', height: '100vh', position: 'relative', overflow: 'hidden' },
      children: [sidebar],
    },
    tables: {},
    stores: {
      sessionStore: { bootState: 'ready', devTools: false, devFeatures: false, isGuest: false },
      shellStore: { activeView: '', openView: mark('view'), closeView: mark('closed') },
      layoutStore: { panelMaximised: false, narrowWindow: false },
      routeStore: { params: {}, currentPath: '/', segments: [], templateSegments: [] },
      templateStore: { brand: { name: 'WE' } },
      appStore: { apps: [], appsWithWe: [], activeAppId: null, deactivateApp: () => Promise.resolve() },
      spaceStore: { mutedDids: [], currentSpace: null, members: [], spaces: [] },
      messagesStore: {
        offered: true,
        supported: true,
        unread: 1,
        requests: [],
        conversations: [
          conversation('k1', 'did:key:ade', 'I will bring the long ladder', 1),
          conversation('k2', 'did:key:mei', 'See you on Saturday'),
        ],
        open: mark('conversation'),
      },
      activityStore: {
        available: true,
        loaded: true,
        unread: 1,
        needs: [],
        items: [
          {
            id: 'm1',
            kind: 'mention',
            author: 'did:key:ade',
            at: '2026-12-18T09:00:00Z',
            text: '@Iris can you add the Harlow quote?',
            about: '',
            opens: 'record-m1',
            spaceId: 'space-a',
            spaceName: 'Larch House',
            spaceAvatar: '',
            isNew: true,
            today: true,
          },
        ],
        markSeen: mark('seen'),
      },
      profileStore: {
        profiles: [
          { did: 'did:key:ade', name: 'Ade Bello', avatar: '' },
          { did: 'did:key:mei', name: 'Mei Chen', avatar: '' },
        ],
      },
    },
  };
};

/**
 * WE's shut rail with four spaces, the second on screen, under
 * one of three themes, the `scale` axis picking which: Slate's dark side, its light side, and
 * Garden. For how the rail picks out where the person is: the space on screen and the live one at
 * full, the rest dimmed until hovered, the tools faint until hovered. Each tile's context menu
 * offers what can be done with its space without going there.
 */
const RAIL_SPACE_THEMES = ['slate-dark', 'slate-light', 'garden'] as const;
const railSpaces = (index = 0): Scenario => {
  const base = railQuickLooks();
  const choice = RAIL_SPACE_THEMES[index] ?? 'slate-dark';
  // Garden is Hollyhock's, as the library ships it; Slate is a built-in with two sides.
  const theme =
    choice === 'garden'
      ? markThemeList().find((t) => t.label.endsWith('-garden'))!.theme
      : withThemeSide(THEME_PRESETS.slate.parameters as ThemeOverrides, choice === 'slate-light' ? 'light' : 'dark');
  // The last is personal: nobody else holds it, so it is reached at its dataset's own id.
  const space = (n: number, name: string, shared = true) => ({
    id: `s${n}`,
    spaceId: shared ? `space-${n}` : `s${n}`,
    name,
    avatar: '',
    joinable: false,
  });
  const spaces = [
    space(1, 'Larch House'),
    space(2, 'Garden Club'),
    space(3, 'Harlow Street'),
    space(4, 'Book Swap', false),
  ];
  const mark =
    (name: string) =>
    (...args: unknown[]) => {
      document.body.setAttribute(`data-${name}`, JSON.stringify(args));
      return Promise.resolve();
    };
  const [railOpen, setRailOpen] = createSignal(false);
  return {
    ...base,
    node: { ...base.node, theme },
    stores: {
      ...base.stores,
      shellStore: { ...(base.stores!.shellStore as object), spaces },
      // The real store remembers what it was told, and the toggle reads it back.
      layoutStore: {
        panelMaximised: false,
        narrowWindow: false,
        get railOpen() {
          return railOpen();
        },
        setRailOpen: (open: boolean) => {
          setRailOpen(open);
          return mark('rail-open')(open);
        },
      },
      routeStore: { params: {}, currentPath: '/space/space-2', segments: ['space', 'space-2'], templateSegments: [] },
      spaceStore: {
        mutedDids: [],
        currentSpace: null,
        members: [],
        spaces,
        copyShareLink: mark('copied'),
        removeSpace: mark('removed'),
      },
      // Something unread in Larch House alone, and Harlow Street muted.
      activityStore: {
        ...(base.stores!.activityStore as object),
        unseenSpaces: ['s1'],
        spaceLevels: { s3: { level: 'mine', muted: true, mutedUntil: '2026-12-22T09:00:00Z' } },
        markSeen: mark('seen'),
        muteSpace: mark('muted'),
      },
    },
  };
};

/**
 * WE's landing page in the window beside the rail, as Settings is above: the mount is the window, so
 * a 412px mount is a phone held upright and the headline's viewport units answer to it.
 */
const shellLanding = (): Scenario => {
  const { meta: _meta, ...page } = landingPageTemplate as SchemaNode & { meta?: unknown };
  // The cube's model is a file the harness's bundler does not load as a URL: a box its size stands
  // in, so everything under it sits where it does in the app.
  const cubeless = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(cubeless);
    if (!node || typeof node !== 'object') return node;
    if ((node as SchemaNode).type === 'WeCube') {
      const { width, height } = ((node as SchemaNode).props ?? {}) as { width?: string; height?: string };
      return { type: 'Column', props: { width, height } };
    }
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, cubeless(v)]));
  };
  const landing = cubeless(page) as SchemaNode;
  return {
    node: {
      type: 'Column',
      props: { width: '100%', height: '100vh', position: 'relative', overflow: 'hidden' },
      children: [
        sidebar,
        {
          type: 'Column',
          props: { id: 'landing-frame', position: 'absolute', top: '0', left: '80px', right: '0', bottom: '0' },
          children: [{ type: '$surface', props: { height: '100%', overflow: 'auto' }, children: [landing] }],
        },
      ],
    },
    tables: {},
    stores: {
      sessionStore: { bootState: 'ready', devTools: false, devFeatures: false, isGuest: false },
      shellStore: { activeView: 'about' },
      layoutStore: { panelMaximised: false, narrowWindow: false },
      routeStore: { params: {}, currentPath: '/', segments: [], templateSegments: [] },
      templateStore: { brand: { name: 'WE' } },
      appStore: { apps: [], appsWithWe: [], activeAppId: null },
      spaceStore: { mutedDids: [], currentSpace: null, members: [], spaces: [] },
    },
  };
};

/**
 * The Coasys bundle's About page under Glow, as the bundle carries it: the site's first screen, with
 * the typing headline and the film's frame. The film's addresses are taken out: the harness serves
 * the default seed's policy, which does not allow coasys.org, and it is offline anyway — so the frame
 * is measured with nothing in it, which is the case it must hold its shape in.
 */
const coasysAbout = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const [page] = JSON.parse(
    JSON.stringify((coasysBundle as unknown as { pages: SchemaNode[] }).pages).replace(
      /https:\/\/coasys\.org\/[^"]*/g,
      '',
    ),
  ) as SchemaNode[];
  return {
    // A surface of its own, as the overlay that opens it is one, so its `mdUpProps` answer to the width.
    node: {
      type: 'Column',
      theme: glow,
      props: { width: '100%', bg: 'page' },
      children: [{ type: '$surface', children: [page] }],
    },
    tables: {},
  };
};

/**
 * One person's profile beside your own: the same page, read-only for them and editable for you.
 * Each in its own half, bound by `$agent` as a space's person view binds it.
 */
const profilePages = (): Scenario => {
  const side = (did: string): SchemaNode => ({
    type: 'Column',
    props: { flex: '1', minWidth: '0', 'data-profile': did },
    children: [
      {
        type: '$agent',
        props: { did, as: 'person' },
        children: [profilePage({ as: 'person', editable: 'person.did in identity.ownDids' })],
      },
    ],
  });
  return {
    node: {
      type: 'Row',
      props: { width: '100%', gap: '400', ay: 'start' },
      children: [side('did:them'), side('did:me')],
    },
    tables: {},
    stores: {
      profileStore: {
        profiles: [
          { did: 'did:them', name: 'Theodora Fairweather', handle: 'theo', bio: 'Keeps the bees.', avatar: '' },
          { did: 'did:me', name: 'Alexandra Whitfield', handle: 'alex', bio: '', avatar: '' },
        ],
        ownProfile: { did: 'did:me', name: 'Alexandra Whitfield', handle: 'alex', bio: '', avatar: '' },
      },
    },
  };
};

/**
 * WE's sign-in screen on its unlock step, with two other accounts — drawn the way the app draws it,
 * its `$part`s resolved by the host's own `resolveParts`. Each part's frame is unwrapped to what it
 * holds: a frame draws nothing of its own (`display: contents`), and needs stores the harness does
 * not mount.
 */
/** A part's frame unwrapped to what it holds: it draws nothing of its own, and needs stores the harness does not mount. */
const unframe = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(unframe);
  if (!node || typeof node !== 'object') return node;
  const n = node as SchemaNode;
  if (n.type === 'PartFrame') return unframe((n.children as SchemaNode[])[0]);
  return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, unframe(v)]));
};

/** A sign-in screen on its unlock step, with two other accounts, its parts resolved as the host does. */
const signInScenario = (
  screen: SchemaNode,
  brand: Record<string, unknown>,
  theme?: Record<string, unknown>,
): Scenario => {
  const resolved = resolveParts(screen);
  const node = unframe(Array.isArray(resolved) ? resolved[0] : resolved) as SchemaNode;
  const account = (id: string, name: string, active = false) => ({ id, name, avatar: '', active, hasAgent: true });
  return {
    node: theme ? { type: 'Column', theme, props: { width: '100%', height: '100%' }, children: [node] } : node,
    tables: {},
    // The form and the other accounts are WE's own parts, drawn with the chrome bag the app lends.
    registry: 'chrome',
    stores: {
      sessionStore: {
        signInStep: 'unlock',
        bootState: 'login',
        credentialEntered: false,
        loginLoading: false,
        passwordError: false,
        loginError: '',
        clearPasswordError: () => {},
        unlock: () => {},
      },
      accountStore: {
        activeAccount: account('a', 'Ada Lovelace', true),
        accounts: [account('a', 'Ada Lovelace', true), account('b', 'Grace Hopper'), account('c', 'Alan Kay')],
        canManageAccounts: true,
        isFirstRun: false,
        creating: false,
        switchingTo: null,
        error: '',
        switchAccount: () => {},
        createAccount: () => {},
      },
      templateStore: { brand },
    },
  };
};

/** WE's sign-in screen — see `signInScenario`. */
const signInScreen = (): Scenario => signInScenario(bootScreen, { active: false, name: 'WE', mark: '' });

/** The Coasys sign-in screen as its bundle carries it, in Glow, with Coasys's own mark. */
const coasysSignIn = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const bundle = coasysBundle as unknown as { bootScreen: SchemaNode; brand: { name: string; mark: string } };
  return signInScenario(
    bundle.bootScreen,
    { active: true, name: bundle.brand.name, mark: `data:image/svg+xml,${encodeURIComponent(bundle.brand.mark)}` },
    glow,
  );
};

/** The first node under `node` for which `match` holds, searching every value. */
const findNode = (node: unknown, match: (n: SchemaNode) => boolean): SchemaNode | undefined => {
  if (!node || typeof node !== 'object') return undefined;
  if (!Array.isArray(node) && match(node as SchemaNode)) return node as SchemaNode;
  for (const v of Object.values(node)) {
    const found = findNode(v, match);
    if (found) return found;
  }
  return undefined;
};

/**
 * The Coasys base app's first run on a computer: the bundle's `base` at its `first-run` stage, in Glow,
 * with the base contract of a computer that has no identity yet.
 */
const coasysBaseFirstRun = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const bundle = coasysBundle as unknown as { base: SchemaNode; brand: { name: string; mark: string } };
  const door = { open: true, note: '' };
  return {
    node: { type: 'Column', theme: glow, props: { width: '100%', height: '100vh' }, children: [bundle.base] },
    tables: {},
    stores: {
      baseStore: {
        stage: 'first-run',
        hostKind: 'computer',
        canAddHosts: false,
        signInFirst: '',
        identityKnown: false,
        did: '',
        unpublished: '',
        lastOutcome: 'none',
        error: '',
        busy: false,
        doors: { make: door, link: door, words: door },
        brand: { name: bundle.brand.name, mark: `data:image/svg+xml,${encodeURIComponent(bundle.brand.mark)}` },
      },
    },
  };
};

/**
 * The Coasys app's in-session first run ("Set up Coasys", while `weApp.keys.needsFirstRun`), from the
 * bundle's app, in Glow. `unknown` is the reason an identity that cannot be read gives (the custody
 * read's error): the doors are then off with it, and "Try again" is drawn beside "Continue as guest".
 */
const coasysSessionFirstRun = (unknown = ''): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const bundle = coasysBundle as unknown as { app: SchemaNode; brand: { name: string; mark: string } };
  const gate = findNode(
    bundle.app,
    (n) => n.type === '$if' && (n.props?.condition as { $?: string } | undefined)?.$ === 'weApp.keys.needsFirstRun',
  )!;
  return {
    node: { type: 'Column', theme: glow, props: { width: '100%', height: '100vh' }, children: [gate] },
    tables: {},
    stores: {
      identityStore: {
        needsFirstRun: true,
        changeBlocked: unknown,
        identityUnknown: unknown !== '',
        busy: false,
        lastOutcome: 'none',
        error: unknown,
        makeIdentity: () => {},
        refresh: () => {},
        linkToDevice: () => {},
        restoreIdentity: () => {},
        startWithoutIdentity: () => {},
      },
      sessionStore: { identityCapabilities: { linkDevice: true, recoveryWords: true } },
      templateStore: {
        brand: {
          name: bundle.brand.name,
          mark: `data:image/svg+xml,${encodeURIComponent(bundle.brand.mark)}`,
          active: true,
        },
      },
    },
  };
};

/**
 * The space gate WE draws at a space's address while the space cannot be drawn — the slot's node,
 * its two parts resolved as the host resolves them, on the template's surface. The same gate whatever
 * the app: WE's under the Workshop, and the Coasys app's in Glow, since Coasys brings none of its own.
 */
const spaceGateScenario = (gate: 'join' | 'initialize', theme?: Record<string, unknown>): Scenario => {
  const resolved = resolveParts(spaceGate);
  const node = unframe(Array.isArray(resolved) ? resolved[0] : resolved) as SchemaNode;
  return {
    node: {
      type: 'Column',
      ...(theme ? { theme } : {}),
      props: { width: '100%', height: '100vh' },
      children: [node],
    },
    tables: {},
    // The gate's two cases are WE's own parts, drawn with the chrome bag.
    registry: 'chrome',
    stores: {
      routeStore: {
        params: {},
        currentPath: '/space/QmFriends',
        segments: ['space', 'QmFriends'],
        templateSegments: [],
      },
      datasetStore: { globalSpaceId: null },
      spaceStore: {
        spaceGate: gate,
        joiningSpace: '',
        joinSlow: false,
        joinError: null,
        joinSpace: (link: string) => ((globalThis as { __joined?: string }).__joined = link),
        foreignSpacePrefill: { name: 'Friends of the Allotment', description: '', avatar: '' },
        initializeAsWeSpace: () => {},
      },
    },
  };
};

/**
 * A card that lights on hover, with a border at rest: the state stylesheet once reset each side its
 * element had not named, so it drew no border at all, lit or not.
 */
/**
 * A segment button whose padding grows at a wider tier, and which only recolours when hovered. In a
 * surface of its own, so its `smUpProps` answer to the width.
 */
const hoverKeepsTier = (): Scenario => ({
  node: {
    type: '$surface',
    children: [
      {
        type: 'Row',
        props: {
          'data-probe': 'segment',
          px: '300',
          py: '200',
          r: 'pill',
          color: 'text-muted',
          smUpProps: { px: '400' },
          hoverProps: { color: 'text' },
        },
        children: ['Marketplace'],
      },
    ],
  },
  tables: {},
});

/** Two grid cells of different heights: one asked to sit at the top of its row, one left to stretch. */
/** Parts as the library draws them, each in a 300px box: cut to what they draw, and pressable or not. */
const partPreviews = (): Scenario => {
  const box = (width: string, props: Record<string, unknown> = {}, words = 'Words') => ({
    type: 'Column',
    props: { width: '100%' },
    children: [
      {
        type: 'Column',
        props: { width, height: '60px', bg: 'accent', class: 'drawn', ...props },
        children: words ? [words] : [],
      },
    ],
  });
  const press = { onClick: { $invoke: 'navigation.navigate', args: ['~/'] } };
  const parts: Record<string, SchemaNode> = {
    narrow: box('200px'),
    wide: box('900px'),
    bare: box('100%', { bg: 'transparent', border: '1px solid border' }, ''),
    looks: box('100%'),
    acts: box('100%', press),
  } as Record<string, SchemaNode>;
  return {
    node: {
      type: 'Column',
      // Read as data, as the library reads them: written in place, their handlers would be wired here.
      $localState: { parts: { type: 'object', initial: parts } },
      props: { gap: '300', ax: 'start' },
      children: Object.keys(parts).map((id) => ({
        type: 'Column',
        props: { id: `part-${id}`, width: '300px' },
        children: [
          {
            type: 'TemplateRecordPreview',
            props: {
              schema: { $: `local.parts.${id}` },
              fitContent: true,
              samplesOnly: true,
              interactive: true,
              empty: 'Nothing of its own',
            },
          },
        ],
      })),
    },
    pageBag: true,
    tables: {},
  };
};

/**
 * A long column of live previews, as a library shelf or a grid of starts is: most of them far below
 * the screen, where none should be drawn until it is about to be seen.
 */
const previewsInView = (): Scenario => {
  const part = { type: 'Column', props: { height: '80px', bg: 'accent', class: 'drawn' }, children: ['Drawn'] };
  return {
    node: {
      type: 'Column',
      $localState: { part: { type: 'object', initial: part } },
      props: { gap: '300' },
      children: Array.from({ length: 14 }, (_, i) => ({
        type: 'Column',
        props: { id: `card-${i}`, width: '300px', height: '280px', bg: 'surface' },
        children: [{ type: 'TemplateRecordPreview', props: { schema: { $: 'local.part' }, samplesOnly: true } }],
      })),
    },
    pageBag: true,
    tables: {},
  };
};

const gridAlign = (): Scenario => ({
  node: {
    type: 'Grid',
    props: { template: '1fr 1fr', gap: '400', p: '400', ay: 'start', bg: 'page' },
    children: [
      { type: 'Column', props: { 'data-probe': 'short', p: '300', bg: 'surface' }, children: ['Short'] },
      { type: 'Column', props: { 'data-probe': 'tall', height: '240px', bg: 'surface' }, children: ['Tall'] },
    ],
  },
  tables: {},
});

/**
 * A row that is a hover group, with a member that shows only while the row is under the pointer,
 * and a row that is the current one of a list, in the theme's selected roles.
 */
const groupAndCurrent = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '400px', p: '400', gap: '400', bg: 'page' },
    children: [
      {
        type: 'Row',
        props: { 'data-probe': 'group', hoverGroup: true, p: '500', gap: '200' },
        children: [
          {
            type: 'Row',
            props: { 'data-probe': 'member', opacity: '0', groupHoverProps: { opacity: '1' } },
            children: ['Reply'],
          },
        ],
      },
      { type: 'Row', props: { 'data-probe': 'current', current: true, p: '200' }, children: ['Chosen'] },
      { type: 'Row', props: { 'data-probe': 'plain', p: '200' }, children: ['Not chosen'] },
    ],
  },
  tables: {},
});

const borderWithHover = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '400px', p: '400', gap: '400', bg: 'page' },
    children: [
      {
        type: 'Card',
        props: {
          'data-probe': 'resting',
          border: '2px solid danger',
          hoverProps: { shadow: 'glow' },
        },
        children: ['A border at rest'],
      },
      {
        type: 'Card',
        props: {
          'data-probe': 'lit',
          border: '2px solid transparent',
          hoverProps: { border: '2px solid danger' },
        },
        children: ['A border when lit'],
      },
    ],
  },
  tables: {},
});

/**
 * Cards drawn in a theme that styles `components.card`: its border, its words and its hover, with a
 * card inside a card to show a lit card does not light the one it holds, beside an unthemed card.
 */
/**
 * The Look section's theme swatch, the real one, drawn in every theme the mark case draws, at the narrowest and widest a card's picture gets: a small window of the theme, which
 * must show whole in its 70px picture whatever the theme's corners and type.
 */
const lookThemeSwatches = (): Scenario => {
  // Every theme the mark is drawn under, a two-sided one as each side.
  const themes = markThemeList().flatMap(({ label, theme }) => sides(label, theme));
  // The swatch names its theme by an expression; here each is the theme itself.
  const inTheme = (node: SchemaNode, theme: ThemeOverrides): SchemaNode => ({
    ...node,
    ...(node.theme ? { theme } : {}),
    children: node.children?.map((child) =>
      typeof child === 'object' && child && 'type' in child ? inTheme(child as SchemaNode, theme) : child,
    ),
  });
  return {
    node: {
      type: 'Column',
      props: { p: '400', gap: '300', bg: 'page', width: 'max-content' },
      children: ['104px', '160px'].map((width) => ({
        type: 'Row',
        props: { gap: '250', wrap: true, maxWidth: '1100px' },
        children: themes.map(({ label: id, theme }) => ({
          type: 'Column',
          props: { width, gap: '100', flexShrink: '0', 'data-probe': `swatch:${id}:${width}` },
          children: [
            inTheme(themeSwatch('chosen'), theme),
            { type: 'we-text', props: { variant: 'caption', truncate: true }, children: [id] },
          ],
        })),
      })),
    },
    tables: {},
  };
};

const cardTheme = (): Scenario => ({
  node: {
    type: 'Column',
    props: { width: '400px', p: '400', gap: '400', bg: 'page' },
    children: [
      { type: 'Card', props: { 'data-probe': 'plain', bg: 'surface' }, children: ['Unthemed'] },
      {
        type: 'Column',
        theme: {
          components: {
            card: {
              border: 'danger',
              borderWidth: '3px',
              borderStyle: 'dashed',
              borderSides: 'bottom',
              fontSize: '13px',
              textTransform: 'uppercase',
              hover: { fill: '#102030', border: 'accent' },
            },
          },
        },
        children: [
          {
            type: 'Card',
            props: { 'data-probe': 'outer', bg: 'surface' },
            children: [{ type: 'Card', props: { 'data-probe': 'inner', bg: 'surface' }, children: ['Inner'] }],
          },
        ],
      },
    ],
  },
  tables: {},
});

/**
 * A Coasys view's bar in Glow, with a trail three steps long, the first two ways back up.
 */
const coasysBar = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  return {
    node: {
      type: 'Column',
      theme: glow,
      props: { width: '900px', bg: 'page' },
      children: [
        viewBar(
          [
            { label: 'Social DNA', onClick: { $invoke: 'navigation.navigate', args: ['/dna'] } },
            {
              label: 'Signal types',
              onClick: { $invoke: 'navigation.navigate', args: ['/dna?dna=model%7CSignalType'] },
            },
            { label: 'Like' },
          ],
          'dna',
        ),
      ],
    },
    tables: {},
    stores: {
      routeStore: {
        params: {},
        templateSegments: ['canvas'],
        setParam: () => {},
        navigate: (to: string) => ((globalThis as { __navigated?: string }).__navigated = to),
      },
      layoutStore: { collapsedLanes: [] },
    },
  };
};

/**
 * A running call's bar: Live and the switches at its end (the side panes and, for somebody in the call, the
 * main view), in Glow. `panes` and `view` are the call page's own
 * locals, so the bar is drawn inside them here. `inCall` puts this agent in the call.
 */
const coasysCallBar = (live = true, inCall = false, view = ''): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  return {
    node: {
      type: 'Column',
      $localState: { panes: { type: 'string', initial: '' }, view: { type: 'string', initial: view } },
      theme: glow,
      props: { width: '900px', bg: 'page' },
      children: [
        viewBar(
          [{ label: 'Calls', onClick: { $invoke: 'navigation.navigate', args: ['/calls'] } }, { label: 'Standup' }],
          'phone',
          callBarAside("'call-1'"),
        ),
      ],
    },
    tables: {},
    stores: {
      routeStore: { params: {}, templateSegments: [], setParam: () => {}, navigate: () => {} },
      layoutStore: { collapsedLanes: [] },
      modules: {
        call: {
          callRecordId: inCall ? 'call-1' : '',
          liveCalls: live ? [{ recordId: 'call-1', count: 2 }] : [],
          media: { audioEnabled: true },
          toggleAudio: () => ((globalThis as { __muted?: boolean }).__muted = true),
          leave: () => ((globalThis as { __left?: boolean }).__left = true),
        },
        transcribe: {
          exportTranscript: (id: string) => ((globalThis as { __exported?: string }).__exported = id),
        },
      },
      spaceStore: { activeModules: ['call', 'transcribe'] },
    },
  };
};

/**
 * The call page, as the bundle carries it, with its three panes: the transcript (the Feed module's view over
 * forty lines, so it has to scroll), the call's canvas (its graph drawn by the host-free view, over four
 * cards: two placed and two fresh finds, the fresh ones in the pending styling), and the interpretation (a
 * stand-in panel; the real one is the transcribe module's). `panes` is the page's `panes` local to begin
 * with ('' is the call's own default); `inCall` puts this agent in the call, so the page draws the stage too.
 * Test data only.
 */
const coasysCallPanes = (panes = '', live = false, inCall = false, view = ''): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const feed = feedViewPage();
  const lines = Array.from({ length: 40 }, (_, i) => {
    const n = 40 - i;
    const at = `2026-10-27T10:${String(n).padStart(2, '0')}:00Z`;
    return {
      kind: 'line',
      id: `l${n}`,
      at,
      createdAt: at,
      updatedAt: at,
      author: n % 2 ? 'did:them' : 'did:me',
      text: `Line ${n}: the venue is booked for Friday.`,
      marks: '',
      source: 'typed',
      call: 'call-1',
      callTitle: 'Standup',
      replyTo: null,
      content: null,
    };
  });
  const feedModule = (feed.stores as { modules: { feed: Record<string, unknown> } }).modules.feed;
  const card = (id: string, title: string, data: Record<string, unknown>) => ({
    id: `we-graph://entity/space-1/GoalBlock/${id}`,
    kind: 'record',
    type: 'GoalBlock',
    label: title,
    data,
  });
  const canvasGraph = findFirst(callCanvasPane, 'GraphView')!;
  const graph: SchemaNode = {
    ...canvasGraph,
    type: 'PlainGraphView',
    props: {
      ...(canvasGraph.props as Record<string, unknown>),
      seeds: {
        literal: true,
        nodes: [
          card('a', 'Ship the beta', { x: 40, y: 40, canvasWidth: 200, canvasHeight: 140 }),
          card('b', 'Write the guide', { x: 320, y: 40, canvasWidth: 200, canvasHeight: 140 }),
          card('c', 'Test with a friend', { pending: true }),
          card('d', 'Who owns the budget?', { pending: true }),
        ],
        edges: [],
      },
      focus: undefined,
      presence: undefined,
    },
  };
  const swap = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(swap);
    if (!node || typeof node !== 'object') return node;
    const n = node as SchemaNode;
    if (n === canvasGraph) return graph;
    return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, swap(v)]));
  };
  const page = withParts(swap(callPage), {
    'feed.callFeed': feedView,
    'call.stage': { type: 'Column', props: { flex: '1' }, children: ['The stage'] },
    'call.renameCallButton': { type: 'we-text', children: [''] },
    'transcribe.interpretation': {
      type: 'Column',
      props: { flex: '1', minHeight: '0', p: '300', gap: '200' },
      children: [{ type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Interpretation (stand-in)'] }],
    },
  }) as SchemaNode;
  return {
    // In a surface, as the app's own page is: the stacked layout reads its tier.
    node: {
      type: 'Column',
      theme: glow,
      props: { width: '100%', height: '640px', bg: 'page' },
      children: [
        {
          type: '$surface',
          children: [
            {
              ...page,
              $localState: {
                ...PANES_STATE,
                // The address and the device are the host's; the harness starts the page where the case says.
                panes: { type: 'string', initial: panes },
                view: { type: 'string', initial: view },
              },
            },
          ],
        },
      ],
    },
    tables: {},
    stores: {
      ...feed.stores,
      modules: {
        ...(feed.stores as { modules: Record<string, unknown> }).modules,
        call: {
          callRecordId: inCall ? 'call-1' : '',
          liveCalls: live ? [{ recordId: 'call-1', count: 2 }] : [],
          media: { audioEnabled: true },
        },
        feed: { ...feedModule, feedRows: lines },
        transcribe: {
          callId: '',
          passRunning: false,
          proposalsFor: { 'call-1': [{ id: 'p1' }, { id: 'p2' }] },
          exportTranscript: (id: string) => ((globalThis as { __exported?: string }).__exported = id),
        },
      },
      spaceStore: {
        activeModules: ['call', 'transcribe', 'feed'],
        spacePath: '/space/s1',
        currentSpace: { root: 'root' },
      },
      routeStore: {
        params: { id: 'call-1', call: 'call-1', kind: 'call' },
        templateSegments: ['record'],
        setParam: () => {},
        navigate: () => {},
      },
    },
  };
};

/** The first node of `type` in a tree. */
const findFirst = (node: unknown, type: string): SchemaNode | undefined => {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) return node.map((n) => findFirst(n, type)).find(Boolean);
  const n = node as SchemaNode;
  if (n.type === type) return n;
  for (const value of Object.values(n)) {
    const found = findFirst(value, type);
    if (found) return found;
  }
  return undefined;
};

/** The Coasys spec map: the page as the bundle carries it, in the theme it is seen in. */
const coasysSpecMap = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const find = (node: unknown): SchemaNode | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    const n = node as Record<string, unknown>;
    if (n.id === 'specs' && (n.meta as { role?: string } | undefined)?.role === 'page')
      return structuredClone(n) as SchemaNode;
    for (const value of Object.values(n)) {
      const found = Array.isArray(value) ? value.map(find).find(Boolean) : find(value);
      if (found) return found;
    }
    return undefined;
  };
  const page = find(coasysBundle)!;
  return {
    node: { type: 'Column', theme: glow, props: { width: '100%', height: '900px', bg: 'page' }, children: [page] },
    tables: {},
    // The map draws only while developer tools are on.
    stores: { sessionStore: { devTools: true } },
    hostStores: hostStandIns(),
  };
};

/**
 * Stand-ins for the app's stores the graph view reads, answering empty: a static map draws from its
 * own seed and asks them for nothing it shows. Any member is a function answering nothing, read
 * through, so a store the view reads and this does not know about still answers.
 */
function hostStandIns(): Record<string, unknown> {
  // What answers a list or a map answers an empty one; anything else answers nothing.
  const lists = ['currentDatasetEntities', 'datasets', 'taskStates', 'profiles', 'testPeople', 'spaceDefined'];
  const maps = ['byRecord', 'displays', 'coveredInset'];
  const store = (): unknown =>
    new Proxy(
      {},
      {
        get: (_t, key) => {
          if (typeof key !== 'string' || key === 'then') return undefined;
          if (lists.includes(key)) return () => [];
          if (maps.includes(key)) return () => ({});
          return () => undefined;
        },
      },
    );
  const keys = [
    'datasetStore',
    'layoutStore',
    'operations',
    'sessionStore',
    'profileStore',
    'recordStore',
    'shapeStore',
    'workflowStore',
    'spaceStore',
  ];
  return Object.fromEntries(keys.map((key) => [key, store()]));
}

/**
 * The Coasys flows page, from the bundle itself, under Glow: one flow shown (`?flow=`) with three
 * records going through it, and `card` the one chosen (`?card=`), as a row under Flows chooses it.
 */
const coasysFlowsPage = (card = ''): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const find = (node: unknown): SchemaNode | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    const n = node as Record<string, unknown>;
    if (n.path === '/workflows' && typeof n.type === 'string') return structuredClone(n) as SchemaNode;
    for (const value of Object.values(n)) {
      const found = Array.isArray(value) ? value.map(find).find(Boolean) : find(value);
      if (found) return found;
    }
    return undefined;
  };
  const { path: _path, ...page } = find(coasysBundle) as SchemaNode & { path?: string };
  const record = (id: string, title: string, stateLabel: string, stalled = false) => ({
    id,
    record: id,
    title,
    kind: 'Task',
    startedAt: '2026-11-18T10:00:00.000Z',
    state: stateLabel.toLowerCase(),
    stateLabel,
    stalled,
    waiting: [],
    walk: [],
    next: [],
  });
  const review = {
    name: 'review',
    label: 'Review',
    archived: false,
    records: 3,
    running: 3,
    editable: true,
    entities: [],
    steps: [],
    moves: [],
  };
  return {
    node: { type: 'Column', theme: glow, props: { width: '100%', height: '640px', bg: 'page' }, children: [page] },
    tables: {},
    stores: {
      routeStore: {
        params: { flow: 'review', card },
        templateSegments: ['workflows'],
        setParam: () => {},
        navigate: () => {},
      },
      layoutStore: { collapsedLanes: [] },
      spaceStore: { currentSpace: { id: 'space-1', root: 'root' }, spacePath: '/space/s1' },
      workflowStore: {
        workflowsAvailable: true,
        listLoaded: true,
        list: [review],
        runs: {},
        byRecord: {},
        history: {},
        details: {
          review: {
            ...review,
            hint: '',
            lanes: [],
            exceptions: [],
            recordsStatus: { state: 'ready' },
            records: [
              record('r1', 'Fix the roof', 'Checking'),
              record('r2', 'Paint the gate', 'Draft'),
              // Stuck: its chip is a sentence, which must wrap inside a narrow pane.
              record('r3', 'Order the tiles', 'Draft', true),
            ],
          },
        },
      },
    },
  };
};

/**
 * The Coasys Calls page, from the bundle itself, under Glow: three calls, the newest running. Each
 * card opens its call and offers its transcript to take away, so the case can press both.
 */
const coasysCallsPage = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  // The page is the space template's `/calls` route; found by its path, wherever the bundle holds it.
  const find = (node: unknown): SchemaNode | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    const n = node as Record<string, unknown>;
    if (n.path === '/calls' && typeof n.type === 'string') return structuredClone(n) as SchemaNode;
    for (const value of Object.values(n)) {
      const found = Array.isArray(value) ? value.map(find).find(Boolean) : find(value);
      if (found) return found;
    }
    return undefined;
  };
  const { path: _path, ...page } = find(coasysBundle) as SchemaNode & { path?: string };
  return {
    node: { type: 'Column', theme: glow, props: { width: '900px', height: '420px', bg: 'page' }, children: [page] },
    tables: {
      CollectionBlock: [
        { id: 'call-3', kind: 'call', title: 'Design review', createdAt: '2026-11-11T09:00' },
        { id: 'call-2', kind: 'call', title: 'Standup', createdAt: '2026-11-10T09:00' },
        {
          id: 'call-1',
          kind: 'call',
          title: 'Release planning for the next AD4M version',
          createdAt: '2026-11-03T15:00',
        },
      ],
    },
    stores: {
      routeStore: {
        params: {},
        templateSegments: [],
        setParam: () => {},
        navigate: (to: string) => ((globalThis as { __navigated?: string }).__navigated = to),
      },
      layoutStore: { collapsedLanes: [] },
      modules: {
        call: { liveCalls: [{ recordId: 'call-3', count: 2 }] },
        transcribe: { exportTranscript: (id: string) => ((globalThis as { __exported?: string }).__exported = id) },
      },
      spaceStore: {
        currentSpace: { id: 'space-1', root: 'root' },
        spacePath: '/space/s1',
      },
    },
  };
};

/**
 * The Coasys mark and name as the sign-in screen draws them and as the open rail does, each from the
 * bundle itself, in boxes of the same size: signing in fades the one away over the other, so their
 * marks and names must sit on the same pixels.
 */
const coasysLockup = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const bundle = coasysBundle as unknown as { app: SchemaNode; bootScreen: SchemaNode };
  const isMark = (n: unknown) =>
    !!n &&
    typeof n === 'object' &&
    (n as SchemaNode).type === 'we-image' &&
    JSON.stringify((n as SchemaNode).props?.src) === JSON.stringify({ $: 'appearance.brand.mark' });
  // The band holding the mark: the node with the mark among its own children.
  const band = (node: unknown): SchemaNode | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    const n = node as Record<string, unknown>;
    // A desktop's rail: on a phone the mark is the Menu button in a bar, which signing in does not
    // fade onto from the sign-in screen's corner.
    const props = n.props as { condition?: unknown; else?: unknown } | undefined;
    if (n.type === '$if' && JSON.stringify(props?.condition) === JSON.stringify({ $: 'weApp.layout.narrowWindow' }))
      return band(props?.else);
    if (Array.isArray(n.children) && n.children.some(isMark)) return structuredClone(n) as SchemaNode;
    for (const v of Object.values(n)) {
      const found = Array.isArray(v) ? v.map(band).find(Boolean) : band(v);
      if (found) return found;
    }
    return undefined;
  };
  // Tags the mark and the name, wherever each sits in the band, so the case can measure both.
  const tag = (node: SchemaNode, which: string): SchemaNode => {
    const walk = (n: unknown) => {
      if (!n || typeof n !== 'object') return;
      const m = n as SchemaNode;
      if (isMark(m)) m.props = { ...m.props, id: `${which}-mark` };
      if (m.type === 'we-text' && JSON.stringify(m.children) === JSON.stringify([{ $: 'appearance.brand.name' }]))
        m.props = { ...m.props, id: `${which}-name` };
      for (const v of Object.values(m)) (Array.isArray(v) ? v : [v]).forEach(walk);
    };
    walk(node);
    return node;
  };
  const box = (which: string, child: SchemaNode, localState?: SchemaNode['$localState']): SchemaNode => ({
    type: 'Column',
    ...(localState ? { $localState: localState } : {}),
    props: { id: `${which}-box`, width: '320px', height: '120px', bg: 'chrome', position: 'relative' },
    children: [child],
  });
  return {
    node: {
      type: 'Row',
      theme: glow,
      props: { gap: '400', p: '400', ay: 'start' },
      children: [
        box('boot', tag(band(bundle.bootScreen)!, 'boot')),
        // The rail open, as it is under the pointer: the name beside the mark.
        box('rail', tag(band(bundle.app)!, 'rail'), { expanded: { type: 'boolean', initial: true } }),
      ],
    },
    tables: {},
    stores: {
      templateStore: {
        brand: {
          name: 'Coasys',
          mark: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"%3E%3Crect width="1" height="1"/%3E%3C/svg%3E',
        },
      },
    },
  };
};

/**
 * The Coasys tree's Social DNA, from the bundle itself: the space's definitions in four levels, with a
 * few of each kind so every level has something to draw.
 */
const coasysTreeDna = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  // The tree section, found in the bundle by the open-rows state it keeps on the device.
  const find = (node: unknown): SchemaNode | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    const n = node as Record<string, unknown>;
    const open = (n.$localState as Record<string, { persist?: string }> | undefined)?.openRows;
    if (open?.persist === 'coasys.tree.open') return n as SchemaNode;
    for (const value of Object.values(n)) {
      const found = Array.isArray(value) ? value.map(find).find(Boolean) : find(value);
      if (found) return found;
    }
    return undefined;
  };
  const tree = find(coasysBundle) as SchemaNode;
  return {
    node: { type: 'Column', theme: glow, props: { width: '320px', height: '900px', bg: 'chrome' }, children: [tree] },
    tables: {
      SignalType: [
        { id: 'sig-like', name: 'Like', icon: 'heart', mode: 'toggle', rangeMin: 0, rangeMax: 1, retired: false },
        { id: 'sig-rate', name: 'Rating', icon: 'star', mode: 'rating', rangeMin: 0, rangeMax: 5, retired: false },
      ],
      RelationshipType: [{ id: 'rel-led', name: 'led to', inverseName: 'came from', description: '' }],
      Topic: [{ id: 'topic-bees', name: 'Bees', description: 'Hives, honey and swarms' }],
    },
    stores: {
      // A flow written, three records through it and two still running, and one put away: Social DNA
      // lists the first, and Flows lists the two running in it, the latest first.
      workflowStore: {
        list: [
          { name: 'review', label: 'Review', archived: false, records: 3, running: 2, editable: true, entities: [] },
          { name: 'old', label: 'Old process', archived: true, records: 4, running: 4, editable: true, entities: [] },
        ],
        active: [
          {
            workflow: 'review',
            label: 'Review',
            record: 'run-roof',
            title: 'Fix the roof',
            kind: 'Task',
            state: 'checking',
            stateLabel: 'Checking',
            lastActivity: '2026-11-19T10:00:00.000Z',
            waiting: 1,
            stalled: false,
          },
          {
            workflow: 'review',
            label: 'Review',
            record: 'run-gate',
            title: 'Paint the gate',
            kind: 'Task',
            state: 'draft',
            stateLabel: 'Draft',
            lastActivity: '2026-11-18T10:00:00.000Z',
            waiting: 0,
            stalled: false,
          },
        ],
      },
      templateStore: {
        // The app's own words, as the Coasys app lends them: a record type is a shape type.
        brand: (coasysBundle as unknown as { brand: Record<string, unknown> }).brand,
        currentSwitcherId: 'coasys-space',
        switcherGroups: [
          { label: 'Space templates', items: [{ id: 'space::ours', name: 'Our layout', icon: 'layout' }] },
          { label: 'My templates', items: [] },
          { label: 'Built-in', items: [{ id: 'coasys-space', name: 'Coasys space', icon: 'layout' }] },
        ],
      },
      spaceStore: {
        currentSpace: { id: 'space-1', root: 'root', defaultTemplateId: 'coasys-space' },
        members: [],
        taskStates: [
          {
            id: 'st-todo',
            name: 'To do',
            slug: 'todo',
            semantic: 'open',
            icon: 'circle',
            approvals: 0,
            retired: false,
          },
          {
            id: 'st-review',
            name: 'In review',
            slug: 'review',
            semantic: 'active',
            icon: 'eye',
            approvals: 2,
            retired: false,
          },
        ],
        involvementKinds: [
          {
            id: 'inv-doing',
            name: 'Doing it',
            slug: 'doing',
            semantic: 'responsible',
            appliesTo: ['TaskBlock'],
            icon: 'user',
            retired: false,
          },
        ],
      },
      policyStore: {
        policy: {
          loaded: true,
          sentences: ['Members can make anything.', 'People can change and delete what they made.'],
        },
      },
      shapeStore: { spaceDefined: [{ id: 'shape-hive', name: 'Hive', icon: 'hexagon' }] },
      // Another app's class, and WE's plumbing an older version wrote under another IRI.
      datasetStore: {
        currentDatasetEntities: [
          { name: 'Placement', targetClass: 'old://Placement', properties: [] },
          { name: 'Question', targetClass: 'conv://Question', properties: [] },
        ],
      },
      recordStore: {
        // The space's own model and one of WE's blocks: the This space group, and the built-in group's vocabulary and Blocks.
        creatable: [
          {
            value: 'Hive',
            label: 'Hive',
            icon: 'hexagon',
            hue: 'yellow',
            group: 'This space',
            description: '',
            via: 'form',
          },
          { value: 'TaskBlock', label: 'Task', icon: 'check-square', hue: 'green', group: 'Built in', via: 'form' },
        ],
        // As the record catalog answers it: the plumbing is WE's, so only the other app's class is foreign.
        declared: [
          { name: 'Hive', source: 'space', plumbing: false, properties: ['name', 'frames'], shapeId: 'shape-hive' },
          { name: 'Placement', source: 'core', plumbing: true, properties: [] },
          { name: 'TaskBlock', source: 'core', plumbing: false, properties: [] },
          {
            name: 'Question',
            source: 'foreign',
            plumbing: false,
            properties: [],
            targetClass: 'conv://Question',
          },
        ],
        displays: {
          Question: { label: 'Question', icon: 'cube', fields: [] },
          Hive: {
            fields: [
              { name: 'name', label: 'Name', kind: 'text' },
              { name: 'frames', label: 'Frames', kind: 'number' },
            ],
          },
        },
      },
    },
  };
};

/**
 * The Feed as a page: a few lines, one of them from a call, and what extraction found — in a box the
 * height of a view, so its stream scrolls and its box sits at the foot.
 */
const feedViewPage = (hasMore = false): Scenario => {
  const line = (id: string, author: string, text: string, at: string, call = '', callTitle = '') => ({
    kind: 'line',
    id,
    at,
    createdAt: at,
    updatedAt: at,
    author,
    text,
    marks: '',
    source: 'typed',
    call,
    callTitle,
    replyTo: null,
    content: null,
  });
  return {
    node: { type: 'Column', props: { width: '100%', height: '600px' }, children: [feedView] },
    tables: {},
    stores: {
      modules: {
        feed: {
          feedRows: [
            line('m4', 'did:data', 'The venue is booked for Friday.', '2026-10-27T10:04:00Z', 'call-1', 'Monday sync'),
            line('m3', 'did:them', 'See you all on Friday', '2026-10-27T10:03:00Z'),
            {
              kind: 'activity',
              id: 'a1',
              at: '2026-10-27T10:02:00Z',
              author: 'did:me',
              origin: 'call-1',
              originTitle: 'Monday sync',
              summary: '2 tasks',
              items: [],
              suggested: 1,
            },
            line('m2', 'did:me', 'Who has the venue?', '2026-10-27T10:01:00Z', 'call-1', 'Monday sync'),
            line('m1', 'did:them', 'Morning all', '2026-10-27T10:00:00Z'),
          ],
          feedLoaded: true,
          feedHasMore: hasMore,
          feedFromStart: false,
          timelineOrientation: 'newestBottom',
          replyingTo: null,
          // Data's own profile says it is a bot.
          botAuthors: ['did:data'],
        },
      },
      profileStore: {
        profiles: [
          { did: 'did:them', name: 'Theodora Fairweather', avatar: '' },
          { did: 'did:me', name: 'Alexandra Whitfield', avatar: '' },
          { did: 'did:data', name: 'Data', avatar: '', kind: 'bot' },
        ],
      },
    },
  };
};

/**
 * Settings → Devices on a phone held upright (412px): the rail's 80px and Settings' 12px padding
 * either side leave the page the rest, as in the app. The phone (d2) has been sent the master key
 * and not taken it yet; its host (d1) holds it; a second computer (d3) holds nothing.
 */
const devicesOnPhone = (): Scenario => {
  const keys = [
    { keyId: 'd1', sign: 'z', author: 'did:key:z', thisDevice: true, addedSeq: 0, unlinkedSeq: null, revokedSeq: null },
    {
      keyId: 'd2',
      sign: 'z',
      author: 'did:key:z',
      thisDevice: false,
      addedSeq: 1,
      unlinkedSeq: null,
      revokedSeq: null,
    },
    {
      keyId: 'd3',
      sign: 'z',
      author: 'did:key:z',
      thisDevice: false,
      addedSeq: 2,
      unlinkedSeq: null,
      revokedSeq: null,
    },
  ];
  const names = [
    { keyId: 'd1', name: 'Linux computer', kind: 'desktop-app', holdsMaster: 'yes' as const },
    { keyId: 'd2', name: 'Test phone', kind: 'phone-app', holdsMaster: 'offered' as const },
    { keyId: 'd3', name: 'Test desktop B', kind: 'desktop-app', holdsMaster: 'no' as const },
  ];
  const here = custodyDevice({
    did: 'did:scid:coasys:1:QmTest',
    holdsMaster: false,
    unlock: null,
    blocked: null,
    devices: [],
    endedHolders: [],
    requests: [],
    masterWaiting: false,
    recordOwed: false,
    thisDevice: { keyId: 'd2', kind: 'phone-app', form: 'phone' },
    anotherCopy: false,
    encMismatch: false,
    pending: null,
    unsent: false,
    masterLeft: false,
  });
  return {
    node: {
      type: 'Row',
      props: { width: '100%', ay: 'start' },
      children: [
        { type: 'Column', props: { width: '80px', flexShrink: '0' } },
        {
          type: 'Column',
          props: { id: 'devices-page', flex: '1', minWidth: '0', p: '300' },
          children: [devicesPage],
        },
      ],
    },
    tables: {},
    stores: {
      sessionStore: { identityCapabilities: { devices: true }, host: null },
      identityStore: { did: 'did:scid:coasys:1:QmTest', error: '', busy: false },
      deviceStore: {
        devices: deviceRows(keys, names, [], null, here),
        devicesLoaded: true,
        serving: servingDevice(keys, names, here),
        deviceNoun: 'phone',
        canManage: false,
        // The phone opens what is sealed to it with its own key: it has no custody enc key to lose.
        encMismatch: false,
        requests: [],
        error: '',
      },
    },
  };
};

/** The first node under `value` whose children include one `match` accepts: the node that holds it. */
const holderOf = (value: unknown, match: (node: SchemaNode) => boolean): SchemaNode | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const node = value as SchemaNode;
  if (!Array.isArray(value) && Array.isArray(node.children)) {
    if (node.children.some((c) => !!c && typeof c === 'object' && match(c as SchemaNode))) return node;
  }
  for (const child of Object.values(value)) {
    const hit = holderOf(child, match);
    if (hit) return hit;
  }
  return undefined;
};

/**
 * Settings → Devices on a linked computer whose enc key the key log no longer matches: the custody
 * service says `encMismatch`, a master key waits that it cannot open, and the record's names are
 * not readable. The page as Settings draws it, found by the warning it holds.
 */
const devicesEncMismatch = (): Scenario => {
  const page = holderOf(
    settingsTemplate,
    (n) => n.type === '$if' && (n.props?.condition as { $?: string } | undefined)?.$ === 'weApp.devices.encMismatch',
  );
  if (!page) throw new Error('Settings has no Devices page with the enc-key warning');
  const row = (keyId: string, thisDevice: boolean, addedSeq: number) => ({
    keyId,
    addedSeq,
    revokedSeq: null,
    label: thisDevice ? 'This computer' : UNNAMED_DEVICE,
    subtitle: `${keyId} · added at #${addedSeq}`,
    icon: thisDevice ? 'laptop' : 'key',
    thisDevice,
    revoked: false,
    status: 'Active',
    canRevoke: !thisDevice,
    name: '',
    holdsMaster: 'no',
    master: '',
  });
  return {
    node: { type: 'Column', props: { width: '100%', p: '400' }, children: [page] },
    tables: {},
    stores: {
      sessionStore: {
        host: null,
        identityCapabilities: { devices: true, linkDevice: true, keyLog: true, masterKey: true },
      },
      identityStore: { error: '', did: 'did:scid:coasys:1:QmScid', canChange: true, busy: false },
      deviceStore: {
        devices: [row('d2', true, 1), row('d1', false, 0)],
        devicesLoaded: true,
        canManage: false,
        canShowCode: false,
        // What the store answers while `encMismatch` holds, a master key waiting or not.
        canAskMaster: false,
        masterWaiting: false,
        recordOwed: false,
        encMismatch: true,
        requests: [],
        error: '',
      },
    },
  };
};

/**
 * Settings → Devices with an unlinked and a revoked device that may still hold the master key: each
 * row carries the sentence `identityRows` writes for it. The page as Settings draws it, found as
 * [`devicesEncMismatch`] finds it.
 */
const devicesEndedHolders = (): Scenario => {
  const page = holderOf(
    settingsTemplate,
    (n) => n.type === '$if' && (n.props?.condition as { $?: string } | undefined)?.$ === 'weApp.devices.encMismatch',
  );
  if (!page) throw new Error('Settings has no Devices page');
  const row = (keyId: string, ended: 'active' | 'unlinked' | 'revoked', master: string) => ({
    keyId,
    addedSeq: 1,
    revokedSeq: ended === 'revoked' ? 3 : null,
    label: ended === 'active' ? 'This computer' : `Device ${keyId}`,
    subtitle: ended === 'active' ? 'This computer' : '',
    icon: ended === 'active' ? 'laptop' : 'key',
    thisDevice: ended === 'active',
    revoked: ended === 'revoked',
    unlinked: ended === 'unlinked',
    status: { active: 'Active', unlinked: 'Removed', revoked: 'Removed' }[ended],
    canRevoke: ended === 'unlinked',
    name: '',
    holdsMaster: ended === 'active' ? 'yes' : 'no',
    master,
  });
  return {
    node: { type: 'Column', props: { width: '100%', p: '400' }, children: [page] },
    tables: {},
    stores: {
      sessionStore: {
        host: null,
        identityCapabilities: { devices: true, linkDevice: true, keyLog: true, masterKey: true },
      },
      identityStore: { error: '', did: 'did:scid:coasys:1:QmScid', canChange: true, busy: false },
      deviceStore: {
        devices: [
          row('d1', 'active', 'Has master key'),
          row(
            'd2',
            'unlinked',
            "May still have your master key. Replace your master key if you don't have this device any more.",
          ),
          row('d3', 'revoked', 'May still have your master key. Replace your master key to lock this device out.'),
        ],
        devicesLoaded: true,
        canManage: true,
        canShowCode: false,
        canAskMaster: false,
        masterWaiting: false,
        recordOwed: false,
        encMismatch: false,
        requests: [],
        error: '',
      },
    },
  };
};

/** `[start, end)` of `needle` in `text`, in code points — the unit a stored mark counts in. */
const cpRange = (text: string, needle: string): { start: number; end: number } => {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`"${needle}" is not in the line`);
  const start = Array.from(text.slice(0, at)).length;
  return { start, end: start + Array.from(needle).length };
};

/**
 * Bot lines as bots write them today, beside a person's: one with no marks at all, one with a
 * mention, one with a mention and a link it marked itself, and one written in markdown.
 *
 * Every line goes through `lineContent`, the reader the Feed's own window uses, so what this draws is
 * what the app draws for the same stored fields.
 */
const feedRichLines = (): Scenario => {
  const line = (id: string, author: string, text: string, at: string, marks: object[] = []) => {
    const row = {
      kind: 'line',
      id,
      at,
      createdAt: at,
      updatedAt: at,
      author,
      text,
      marks: marks.length ? marks : '',
      source: 'typed',
      call: '',
      callTitle: '',
      replyTo: null,
    };
    return { ...row, content: lineContent(row) };
  };
  const review =
    'Josh, Hex: the re-review of ad4m#1861 is up at e8970e090: https://github.com/coasys/ad4m/pull/1861#pullrequestreview-6006889289. The verdict is approve after two small fixes.\n\n' +
    'Before merge:\n' +
    '(B-1) the fallback sync holds share_links_mutex, but the direct commit holds commit_order. Fix: take commit_order in share_links_missing_remotely.\n' +
    '(B-2) getOnlineAgents has no single-flight. Fix: one shared in-flight promise in p-diff-sync.\n\n' +
    'These are comments only; I pushed nothing to your branch. — Data';
  const jobs =
    '@Hex I checked every failing job, and the disk is not the cause. Per job:\n' +
    '1. integration-tests-sfu (both runs): real. 97 "missing field offerId" errors from tests/js/helpers/sfu/renegotiation.ts:73.\n' +
    '2. integration-tests-agent-harness (both runs): runner problem, "docker: command not found" after 6 s.\n' +
    '3. integration-tests-sfu-browsers (both runs): 11 of 12 pass.';
  const sovereign =
    '@Data @Josh The Sovereign side is up: https://github.com/HexaField/sovereign/pull/19. Type check clean, 5401 tests pass.';
  const markdown =
    '## Nightly on dev 7af01232e\n\n' +
    '**Only llm-e2e passed.** The failing jobs:\n\n' +
    '- `integration-tests-sfu`: real, fixed by #1944\n' +
    '- `integration-tests-agent-harness`: `docker: command not found`\n\n' +
    '```\n07:09:43 prompt start chars=13062 tokens_in=3266\n07:09:51 prompt done tokens_out=1\n```\n\n' +
    '@Data the full log is at https://example.org/nightly-1121.log';
  // Data's nightly report, as written: sections with `- ` runs under them, and a closing line.
  const nightly =
    "@Hex tonight's nightly (ad4m dev 380d98fe2, without #1884), per run:\n\n" +
    'coasys-spaces\n' +
    '- 3d24040a (job 85026): both runs predate we#544. V1 and V3 pass; V2, V4, V5 and V6 time out.\n' +
    '- 5f78f076 (job 85044): V1, V2, V3, V4 and V6 pass. V5 fails at "Alice starts Build on the Task".\n\n' +
    'integration-tests-sfu-browsers (11 passing, 1 failing in both runs)\n' +
    "- 5f78f076 (job 85050): Firefox stops receiving WebKit's video.\n" +
    '- 7565250c: passed.\n' +
    'Marvin has the ICE failure queued behind the we#504 rename. Logs: .scratch/nightly-1122/all.log.';
  // Data's list as Data writes it: plain lines, nothing marked but the mention.
  const priorities =
    '@Josh yes. All of these are Lal-approved and touch neither identity nor SFU. In priority order:\n' +
    '1. ad4m#1868: Holochain gets whole-number floats as msgpack integers. Acorn needs it for Tuesday.\n' +
    '2. ad4m#1887 then #1888: the Acorn split. They need a WE pin once merged.\n' +
    '3. we#549: the extraction → interpretation rename rebuilt on dev.\n' +
    'Also open but less urgent: #1864 (fromJSONSchema; its integration-tests-model job is red).';
  return {
    node: { type: 'Column', props: { width: '100%', height: '900px' }, children: [feedView] },
    tables: {},
    stores: {
      modules: {
        feed: {
          feedRows: [
            line('r7', 'did:data', nightly, '2026-11-24T10:07:00Z', [
              { ...cpRange(nightly, '@Hex'), type: 'mention', did: 'did:hex' },
            ]),
            line('r6', 'did:data', priorities, '2026-11-24T10:06:00Z', [
              { ...cpRange(priorities, '@Josh'), type: 'mention', did: 'did:josh' },
            ]),
            line('r5', 'did:hex', markdown, '2026-11-24T10:05:00Z', [
              { ...cpRange(markdown, '@Data'), type: 'mention', did: 'did:data' },
            ]),
            line('r4', 'did:hex', sovereign, '2026-11-24T10:04:00Z', [
              { ...cpRange(sovereign, '@Data'), type: 'mention', did: 'did:data' },
              { ...cpRange(sovereign, '@Josh'), type: 'mention', did: 'did:josh' },
              {
                ...cpRange(sovereign, 'https://github.com/HexaField/sovereign/pull/19'),
                type: 'link',
                href: 'https://github.com/HexaField/sovereign/pull/19',
              },
            ]),
            line('r3', 'did:data', jobs, '2026-11-24T10:03:00Z', [
              { ...cpRange(jobs, '@Hex'), type: 'mention', did: 'did:hex' },
            ]),
            line('r2', 'did:data', review, '2026-11-24T10:02:00Z'),
            line(
              'r1',
              'did:them',
              'Can somebody send me the review link?\nThe one from this morning.',
              '2026-11-24T10:01:00Z',
            ),
          ],
          feedLoaded: true,
          feedHasMore: false,
          feedFromStart: false,
          timelineOrientation: 'newestBottom',
          replyingTo: null,
          botAuthors: ['did:data', 'did:hex'],
        },
      },
      profileStore: {
        profiles: [
          { did: 'did:them', name: 'Theodora Fairweather', avatar: '' },
          { did: 'did:josh', name: 'Josh', avatar: '' },
          { did: 'did:data', name: 'Data', avatar: '', kind: 'bot' },
          { did: 'did:hex', name: 'Hex', avatar: '', kind: 'bot' },
        ],
      },
    },
  };
};

/**
 * A Feed window of `count` lines, and a message arriving into it the way the Feed's own does: the
 * window is read again, so every line comes back as a fresh row object, and one more is on top.
 *
 * A third of the lines mention somebody, a third carry a URL nobody marked, a third are plain text
 * with a line break — the mix a busy space with bots in it has.
 */
const feedLinesAt = (count: number): Scenario => {
  const said = (i: number) => {
    const text =
      i % 3 === 0
        ? `@Data line ${i}: the nightly on dev is red again.`
        : i % 3 === 1
          ? `Line ${i}: the review is up at https://github.com/coasys/ad4m/pull/${1800 + i}. Approve.`
          : `Line ${i}: comments only.\nI pushed nothing to your branch.`;
    const marks = i % 3 === 0 ? [{ start: 0, end: 5, type: 'mention', did: 'did:data' }] : '';
    return { i, text, marks };
  };
  // What the Feed's reader hands the view each time it reads the window: new objects for every line.
  const read = (n: number) =>
    Array.from({ length: n }, (_, k) => {
      const { i, text, marks } = said(n - k);
      const at = new Date(Date.UTC(2026, 10, 24, 9, 0, i)).toISOString();
      const row = {
        kind: 'line',
        id: `l${i}`,
        at,
        createdAt: at,
        updatedAt: at,
        author: i % 2 ? 'did:data' : 'did:them',
        text,
        marks,
        source: 'typed',
        call: '',
        callTitle: '',
        replyTo: null,
      };
      return { ...row, content: lineContent(row) };
    });
  const [rows, setRows] = createSignal(read(count));
  let n = count;
  return {
    node: { type: 'Column', props: { width: '100%', height: '900px' }, children: [feedView] },
    tables: {},
    stores: {
      modules: {
        feed: {
          get feedRows() {
            return rows();
          },
          feedLoaded: true,
          feedHasMore: false,
          feedFromStart: false,
          timelineOrientation: 'newestBottom',
          replyingTo: null,
          botAuthors: ['did:data'],
        },
      },
      profileStore: {
        profiles: [
          { did: 'did:them', name: 'Theodora Fairweather', avatar: '' },
          { did: 'did:data', name: 'Data', avatar: '', kind: 'bot' },
        ],
      },
    },
    actions: {
      arrive: () => {
        n += 1;
        setRows(read(n));
      },
      clear: () => setRows([]),
      refill: () => setRows(read(n)),
    },
  };
};

/** A tree with each `$part` the map names swapped for the node that part draws. */
const withParts = (node: unknown, parts: Record<string, SchemaNode>): unknown => {
  if (Array.isArray(node)) return node.map((child) => withParts(child, parts));
  if (!node || typeof node !== 'object') return node;
  const n = node as SchemaNode;
  const id = (n.props as { id?: string } | undefined)?.id;
  if (n.type === '$part' && id && parts[id]) return parts[id];
  return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, withParts(v, parts)]));
};

/**
 * A Coasys space's own page — its bar and the Feed — from the bundle's route, with the Feed's part
 * drawn by the Feed module's view. The case sets `--we-covered-bottom` as a floating panel at the
 * bottom of the window does.
 */
const coasysSpaceFeed = (): Scenario => {
  const { path: _path, ...chat } = spaceRoutes[0] as SchemaNode & { path?: string };
  const feed = feedViewPage();
  return {
    node: {
      type: 'Column',
      props: { width: '100%', height: '600px' },
      children: [withParts(chat, { 'feed.feedView': feedView }) as SchemaNode],
    },
    stores: {
      ...feed.stores,
      routeStore: { params: {}, templateSegments: [], setParam: () => {}, navigate: () => {} },
      // The space's own channel, with a call already held, so the page draws the Feed alone.
      spaceStore: { currentSpace: { id: 'space-1', root: 'root-1' } },
    },
    tables: { CollectionBlock: [{ id: 'call-1', title: 'Monday sync', kind: 'call' }] },
  };
};

/**
 * The space settings panel over a store that hands out plain lists, rebuilt on every change.
 *
 * `spaceStore.spaces` (`shell.spaces`) and `spaceStore.spaceModuleSettings` are built afresh here each time
 * anything in them changes — new arrays of new objects, as a memo makes them — with nothing held
 * between one answer and the next. What keeps a row's mount, and the half-typed name in it, is the
 * renderer keeping rows by `id`; this is the page that broke when nothing did.
 */
const spaceSettingsRows = (): Scenario => {
  const [space, setSpace] = createSignal({ name: 'Riverside', description: 'Down by the water', discovery: 'hidden' });
  const [recording, setRecording] = createSignal(false);
  const spaceRow = () => ({
    id: 'space-1',
    spaceId: 'space-1',
    recordId: 'urn:space-1',
    ...space(),
    avatar: '',
    kind: 'shared',
    loading: false,
    canAdminister: true,
    location: null,
    defaultTemplateId: '',
    defaultThemeId: '',
  });
  const settingRow = (key: string, label: string, value: boolean) => ({
    id: `call.${key}`,
    group: 'call',
    groupLabel: 'Calls',
    key,
    label,
    description: '',
    type: 'boolean',
    value,
    source: 'space',
    set: true,
    locked: false,
  });
  return {
    node: { type: 'Column', props: { width: '100%', height: '900px' }, children: [spaceSettingsPanel] },
    tables: {},
    stores: {
      datasetStore: { currentDataset: { id: 'space-1' } },
      shellStore: { spaceSettingsTab: 'about' },
      spaceStore: {
        get spaces() {
          return [spaceRow()];
        },
        // What WE's settings show of the space beside its row: built afresh too, as a memo makes it.
        get spaceFeatures() {
          return {
            'space-1': { modules: [], views: [], usesViews: true, templateOverride: '', themeOverride: '' },
          };
        },
        mutedDids: [],
        members: [],
        spaceInvites: { 'space-1': { shareLink: '', guestLink: '', sharing: '', shareError: '' } },
        get spaceModuleSettings() {
          return [settingRow('record', 'Record calls', recording()), settingRow('captions', 'Show captions', true)];
        },
        myModuleSettings: [],
        agentModuleSettings: [],
      },
    },
    actions: {
      // Another field of the space changing under the page — a peer's write arriving.
      describe: (text) => setSpace((current) => ({ ...current, description: String(text) })),
      record: (on) => setRecording(Boolean(on)),
    },
  };
};

/**
 * A space's People page, read from records rather than from the store's view of them.
 *
 * The members are the space's DIDs joined to the profiles the host holds; the roles are the space's
 * `Role` records and who holds one its `RoleGrant` records, a revoked grant held by nobody. Cy is a
 * member whose profile has not arrived, and is not drawn until it does.
 */
const spacePeople = (): Scenario => ({
  node: { type: 'Column', props: { width: '100%', height: '900px' }, children: [spaceSettingsPanel] },
  tables: {
    Role: [
      { id: 'r-mod', slug: 'moderator', name: 'Moderator', description: 'Looks after posts' },
      { id: 'r-admin', slug: 'admin', name: 'Admin', description: '' },
    ],
    RoleGrant: [
      { id: 'g1', role: 'admin', agent: 'did:test:ann' },
      { id: 'g2', role: 'moderator', agent: 'did:test:ann' },
      { id: 'g3', role: 'moderator', agent: 'did:test:ben' },
    ],
    RoleRevocation: [{ id: 'v1', grant: 'g3' }],
  },
  stores: {
    datasetStore: { currentDataset: { id: 'space-1' } },
    shellStore: { spaceSettingsTab: 'people' },
    profileStore: {
      profiles: [
        { did: 'did:test:ann', name: 'Ann Okafor', avatar: '' },
        { did: 'did:test:ben', name: 'Ben Ruiz', avatar: '' },
      ],
    },
    spaceStore: {
      mutedDids: [],
      memberDids: ['did:test:ann', 'did:test:ben', 'did:test:cy'],
      spaces: [
        {
          id: 'space-1',
          spaceId: 'space-1',
          name: 'Riverside',
          description: '',
          avatar: '',
          kind: 'shared',
          loading: false,
          canAdminister: true,
          location: null,
        },
      ],
      spaceFeatures: { 'space-1': { modules: [], views: [], usesViews: true } },
      spaceModuleSettings: [],
      myModuleSettings: [],
      agentModuleSettings: [],
    },
    policyStore: { policy: { loaded: true, preset: 'community', sentences: [] } },
  },
});

/**
 * The Boards view's list, with the space's own board named by its `board` landmark — or with no
 * landmark, where the list offers to make one.
 */
const boardsList = (landmarked: boolean): Scenario => ({
  node: { type: 'Column', props: { width: '100%' }, children: [boardsView] },
  tables: {
    CollectionBlock: [
      { id: 'b-space', kind: 'board', title: 'Riverside board', createdAt: '2026-11-01T00:00:00.000Z' },
      { id: 'b-other', kind: 'board', title: 'Garden plans', createdAt: '2026-11-02T00:00:00.000Z' },
    ],
    SpaceLandmark: landmarked ? [{ id: 'l-board', name: 'board', node: 'b-space' }] : [],
  },
  stores: { spaceStore: { mutedDids: [] } },
});

/**
 * Making a board from the Boards view, rendered as a space template is: the "New board" sheet calls
 * `ops.core.createBoard` with one params object, and the board it answers with opens. The operation
 * host here writes the board where the view will read it and says what it was asked.
 */
const boardsCreate = (): Scenario => {
  const tables: Record<string, Record<string, unknown>[]> = {
    CollectionBlock: [{ id: 'b-other', kind: 'board', title: 'Garden plans', createdAt: '2026-11-02T00:00:00.000Z' }],
    SpaceLandmark: [],
  };
  return {
    node: { type: 'Column', props: { width: '100%' }, children: [boardsView] },
    tables,
    bag: 'space',
    stores: {
      spaceStore: {
        mutedDids: [],
        offeredTaskStates: [
          { id: 's-todo', slug: 'todo', name: 'To do' },
          { id: 's-review', slug: 'review', name: 'In review' },
          { id: 's-done', slug: 'done', name: 'Done' },
        ],
      },
      ops: {
        run: async (name: string, params?: Record<string, unknown>) => {
          document.body.setAttribute('data-op', JSON.stringify([name, params]));
          tables.CollectionBlock.push({
            id: 'b-new',
            kind: 'board',
            title: params?.title,
            createdAt: new Date().toISOString(),
          });
          return 'b-new';
        },
      },
    },
  };
};

/** A Flux message card, from the Flux view itself, for an author whose name is a long DID. */
const fluxChannels = (): Scenario => {
  // The card: the Row that opens with the author's avatar.
  const find = (node: unknown): SchemaNode | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    const n = node as SchemaNode;
    if (n.type === 'Row' && (n.children?.[0] as SchemaNode | undefined)?.type === 'we-avatar') return n;
    for (const value of Object.values(node)) {
      const hit = find(value);
      if (hit) return hit;
    }
    return undefined;
  };
  return {
    node: {
      type: 'Column',
      props: { width: '100%', p: '300', bg: 'page' },
      children: [
        { type: '$each', props: { items: { $: 'flux.messages' }, as: 'message' }, children: [find(channelList)!] },
      ],
    },
    stores: {
      flux: {
        messages: [
          {
            author: 'did:key:z6MkhMzZpmfUkbkqbj6DTNMy8FZtZukr3LDoNVMEvMEB7Gzs',
            timestamp: '2026-11-24T09:00:00.000Z',
            body: '<p>Is the venue booked?</p>',
          },
        ],
      },
    },
    tables: {},
  };
};

/** The Coasys sidebar's own section: the space's header over its tree, in a lane as wide as the mount. */
const coasysTreeSection = (): Scenario => ({
  node: { type: 'Column', props: { width: '100%', height: '500px', bg: 'chrome' }, children: [treeSection] },
  stores: {
    routeStore: { params: {}, templateSegments: [], setParam: () => {}, navigate: () => {} },
    layoutStore: { collapsedLanes: [] },
    spaceStore: {
      currentSpace: { name: 'Community', description: 'A space for the people building it.', id: 'space-1' },
      activeModules: [],
      firstScreenOpen: true,
    },
  },
  tables: {},
});

/**
 * A view slot with views to choose from: the template's own, a view the reader chose in the address,
 * and one the community chose. `pick` says which rung should answer — see `viewSlots.ts`.
 */
const viewSlotScenario = (pick: 'own' | 'reader' | 'community' | 'unfit'): Scenario => {
  const text = (words: SchemaNode['children'], id: string): SchemaNode => ({
    type: 'we-text',
    props: { 'data-testid': id },
    children: words,
  });
  const view = (id: string, draws: unknown, body: SchemaNode): { id: string; schema: TemplateSchema } => ({
    id,
    schema: {
      schemaVersion: 1,
      meta: { name: id, description: '', icon: 'square', role: 'view', draws: draws as never },
      ...body,
    } as TemplateSchema,
  });
  const views = [
    // The subject is read, so the binding is proved as well as the choice.
    view(
      'flowchart',
      [{ subject: 'record', entity: 'Workflow' }],
      text(['Flowchart of ', { $: 'subject.id' }], 'flowchart'),
    ),
    view('kanban', [{ subject: 'record', entity: 'Workflow' }], text(['Kanban'], 'kanban')),
    view('globe', [{ subject: 'space' }], text(['Globe'], 'globe')),
  ];
  const slot: SchemaNode = {
    type: '$viewSlot',
    props: {
      id: 'flow',
      label: 'Flow',
      accepts: { subject: 'record', entity: 'Workflow' },
      subject: { $: "{ type: 'record', entity: 'Workflow', id: 'onboarding' }" },
      default: text(['The template’s own flow page'], 'own'),
    },
  };
  const params: Record<string, string> =
    pick === 'reader' ? { 'view-flow': 'flowchart' } : pick === 'unfit' ? { 'view-flow': 'globe' } : {};
  return {
    node: { type: 'Column', props: { p: '400' }, children: [expandViewSlots(slot, views)] },
    tables: {},
    stores: {
      routeStore: { params, templateSegments: [], setParam: () => {}, navigate: () => {} },
      spaceStore: {
        // The reader's case has a community choice too, which the reader's must win over.
        currentSpace: {
          id: 'space-1',
          root: 'root',
          ...(pick === 'community' || pick === 'reader' ? { slotViews: { flow: 'kanban' } } : {}),
        },
        spacePath: '/space/s1',
      },
    },
  };
};

/**
 * A shell overlay's box around a page taller than the window, as `TemplateLayout` draws it: the
 * overlay (absolute, the window's size, clipping) and inside it the surface, in the style the
 * layout gives it. On a phone, Settings was taller than the screen and could not be scrolled: the
 * surface is a size container, so what overflowed it was no part of the overlay's scrollable area.
 */
const overlayScroll = (): Scenario => ({
  node: {
    type: 'Column',
    props: { id: 'overlay-window', width: '100%', height: '100vh', position: 'relative', overflow: 'hidden' },
    children: [
      {
        type: 'Column',
        props: {
          display: 'block',
          position: 'absolute',
          top: '0',
          left: '0',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
        },
        children: [
          {
            type: 'Column',
            props: { id: 'overlay-surface', display: 'block', styles: overlaySurfaceStyle() },
            children: [
              {
                type: 'Column',
                props: { gap: '400', p: '400', minHeight: '100%' },
                children: [
                  ...Array.from({ length: 30 }, (_, i) => ({
                    type: 'we-text',
                    children: [`Row ${i + 1} of a settings page taller than a phone`],
                  })),
                  { type: 'we-badge', props: { id: 'overlay-end', tone: 'accent' }, children: ['The last row'] },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  tables: {},
  stores: {},
});

const executorLogSettings = (overflow = false, liveOnly = false): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme;
  if (!glow) throw new Error('Missing Coasys Glow theme');
  const line = (n: number) => `[2026-12-11T13:00:00.123Z INFO rust_executor] diagnostic record ${n}`;
  const [tail, setTail] = createSignal(
    overflow
      ? Array.from({ length: 250 }, (_, n) => line(n)).join('\n')
      : '[2026-12-11T13:00:00.123Z INFO rust_executor] Executor ready\n[2026-12-11T13:00:02.123Z DEBUG kitsune2] Network peer connected\n[2026-12-11T13:00:03.123Z WARN holochain_p2p] Retrying sync with peer\n[2026-12-11T13:00:04.123Z ERROR rust_executor] Connection timed out\n[2026-12-11T13:00:05.123Z TRACE runtime] Checking retry queue',
  );
  let polls = 0;
  const [filterError, setFilterError] = createSignal('');
  return {
    registry: 'chrome',
    node: {
      type: 'Column',
      theme: glow,
      props: { gap: '400', padding: '400', bg: 'page', width: '100%' },
      $localState: executorSettingsLocalState,
      children: [executorSettings],
    },
    tables: {},
    stores: {
      templateStore: { brand: { name: 'Coasys' } },
      runtimeStore: {
        canConfigureExecutor: true,
        executorConfigFile: liveOnly ? '' : '/accounts/demo/executor-config.json',
        executorConfigRows: [],
        executorOnServer: false,
        canManageExecutorLogs: true,
        canSetExecutorLogFilter: true,
        executorLogFilterStatus:
          'Reported live filter: debug. Automatically reverts at 2026-12-11T15:00:00Z to startup filter: info.',
        get executorLogFilterError() {
          return filterError();
        },
        loadExecutorLogFilter: () => setFilterError('Live filter status could not be read: method not found'),
        revertExecutorLogFilter: () => {},
        pending: [],
        get executorLogTail() {
          return tail();
        },
        executorLogError: '',
        setExecutorLogVisible: () => {},
        loadExecutorLogTail: async (count: number) => {
          if (overflow) setTail((old) => old + `\n${line(++polls)} requested ${count} lines poll ${polls}`);
        },
        openExecutorLogFolder: () => {},
        exportExecutorLogs: () => {},
        setLogPreset: () => {},
      },
    },
    actions: { append: () => setTail((old) => old + '\n' + line(999)), clearFilterError: () => setFilterError('') },
  };
};

const HOSTING_FIXTURE_MODELS = [
  { name: 'Local LLM', kind: 'LLM' },
  { name: 'Speech transcription', kind: 'TRANSCRIPTION' },
];
const HOSTING_FIXTURE_RATES = [
  { description: 'link write', price: 0 },
  { description: 'Local LLM', price: 0.05 },
  { description: 'Speech transcription', price: 0.01 },
];
const HOSTING_FIXTURE_TENANT_KEY = 'uhCAkTenantWalletKeyOfTheHostingFixture0000000000wxyz';
const HOSTING_FIXTURE_OWN_KEY = 'uhCAkLocalHostingAgentKeyOfTheHostingFixture00000abcd';
const HOSTING_FIXTURE_PAYOUT = 'uhCAkExampleOperatorPayoutKeyForTheHostingFixture0000';
/** The clock the fixture's "online" and "last seen" are read against, so screenshots do not drift. */
const HOSTING_FIXTURE_NOW = Date.parse('2026-12-14T18:30:00Z');
/** One metered user seen minutes ago and one free user seen two days ago. */
const HOSTING_FIXTURE_USERS = [
  {
    email: 'tenant@example.org',
    id: 'did:tenant',
    credits: '25.00',
    freeAccess: false,
    lastSeen: '2026-12-14T18:26:00Z',
    walletAddress: HOSTING_FIXTURE_TENANT_KEY,
    perspectiveCount: 3,
  },
  {
    email: null,
    id: 'did:key:z6MkGuestExampleAgentForTheHostingFixture',
    credits: '0.00',
    freeAccess: true,
    lastSeen: '2026-12-12T09:00:00Z',
    walletAddress: null,
    perspectiveCount: 1,
  },
];
/** Holochain timestamps are microseconds since the epoch. */
const microseconds = (iso: string) => Date.parse(iso) * 1000;
/**
 * A page of `get_history` in the shape a real Unyt cell answers (amounts as unit maps, `tx_type`,
 * nested `history`, µs timestamps): 1,000 HF received from the tenant, 0.50 HF sent to the payout
 * address (its proposal folds into the accept), and a 20 HF offer from another host still waiting.
 */
const HOSTING_FIXTURE_HISTORY = toHostingHistory([
  {
    id: 'uhCkkAcceptTenantPayment',
    tx_type: 'Accept',
    amount: { '0': 1000 },
    fee: {},
    counterparty: HOSTING_FIXTURE_TENANT_KEY,
    timestamp: microseconds('2026-12-14T18:05:00Z'),
    creator: HOSTING_FIXTURE_OWN_KEY,
    history: [{ id: 'uhCkkProposalTenantPayment', tx_type: 'Proposal', amount: { '0': 1000 } }],
    details: { Accept: {} },
  },
  {
    id: 'uhCkkAcceptPayout',
    tx_type: 'Accept',
    amount: { '0': '-0.5' },
    fee: { '0': '0.01' },
    counterparty: HOSTING_FIXTURE_PAYOUT,
    timestamp: microseconds('2026-12-13T10:15:00Z'),
    creator: HOSTING_FIXTURE_PAYOUT,
    history: [{ id: 'uhCkkProposalPayout', tx_type: 'Proposal', amount: { '0': '-0.5' } }],
    details: { Accept: {} },
  },
  {
    id: 'uhCkkProposalPayout',
    tx_type: 'Proposal',
    amount: { '0': '-0.5' },
    fee: {},
    counterparty: HOSTING_FIXTURE_PAYOUT,
    timestamp: microseconds('2026-12-13T10:14:00Z'),
    creator: HOSTING_FIXTURE_OWN_KEY,
    history: [],
    details: { Proposal: {} },
  },
  {
    id: 'uhCkkProposalFromAnotherHost',
    tx_type: 'Proposal',
    amount: { '0': 20 },
    fee: {},
    counterparty: 'uhCAkAnotherHostAgentKeyOfTheHostingFixture000000qrst',
    timestamp: microseconds('2026-12-14T17:40:00Z'),
    creator: 'uhCAkAnotherHostAgentKeyOfTheHostingFixture000000qrst',
    history: [],
    details: { Proposal: {} },
  },
]);
/** `get_ledger` as a real Unyt cell answers it. */
const HOSTING_FIXTURE_BALANCE = toHostingBalance({
  balance: { '0': 1020 },
  carry_forward_units: {},
  fees_owed: {},
  proposed_balance: {},
});
/** An AD4M node's own translations: how it reads an address, explains a refusal, guides setup. */
const AD4M_HOSTING = createAd4mHostingAdmin({ runtime: {} });
/** The fixtures are an AD4M node's, so its ledger carries the AD4M adapter's names. */
const HOSTING_FIXTURE_LEDGER = { currency: LEDGER_CURRENCY, unit: LEDGER_UNIT, addressHint: LEDGER_ADDRESS_HINT };

type HostingStep = 'off' | 'mode' | 'account' | 'verify' | 'join' | 'prices' | 'reachability' | 'dashboard';
const HOSTING_STEP_ORDER: HostingStep[] = ['mode', 'account', 'verify', 'join', 'prices', 'reachability', 'dashboard'];

/**
 * Real hosting settings with deterministic operator answers; no node or account is changed.
 * The wizard step, the on/off switch and free/paid mode are signals, so the case can press the
 * real controls and see the next step; every other action only records itself on <body>.
 */
const hostingSettings = (
  initial: HostingStep = 'account',
  {
    allowed = true,
    failed = false,
    free = false,
    rates = HOSTING_FIXTURE_RATES,
    unreachable = false,
  }: {
    allowed?: boolean;
    failed?: boolean;
    free?: boolean;
    rates?: typeof HOSTING_FIXTURE_RATES;
    unreachable?: boolean;
  } = {},
): Scenario => {
  // The account flag stays the account's own; the host's free mode is the view's business.
  const fixtureUsers = HOSTING_FIXTURE_USERS;
  const [payoutAddress, setPayoutAddress] = createSignal('');
  const [transferReview, setTransferReview] = createSignal('');
  // The review action's failure, reported where the fixture reports action failures.
  const [transferError, setTransferError] = createSignal('');
  const userRows = hostingUserRows(
    fixtureUsers,
    summarizeEarnings(HOSTING_FIXTURE_HISTORY, fixtureUsers, LEDGER_UNIT),
    HOSTING_FIXTURE_NOW,
    { hostFree: free },
  );
  const reached = (target: HostingStep) =>
    initial !== 'off' && HOSTING_STEP_ORDER.indexOf(initial) >= HOSTING_STEP_ORDER.indexOf(target);
  const [step, setStep] = createSignal<HostingStep>(initial);
  const [freeAccess, setFreeAccess] = createSignal(free);
  const accountStage = free ? 'signed-out' : reached('join') ? 'ready' : initial === 'verify' ? 'verify' : 'signed-out';
  const joined = reached('prices');
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      document.body.setAttribute(`data-hosting-${name}`, JSON.stringify(args));
  const next = (): HostingStep => {
    if (freeAccess() && step() === 'mode') return 'reachability';
    const at = HOSTING_STEP_ORDER.indexOf(step());
    return HOSTING_STEP_ORDER[Math.min(at + 1, HOSTING_STEP_ORDER.length - 1)];
  };
  // Exercise the real URL invalidation/probe state, not a second implementation of that gate.
  // The real AD4M probe, which invokes no operator RPC; the rate editor's memo asks what is billed,
  // which is nothing here.
  const connectivityPort = {
    meteredOperations: () => [],
    publicEndpoint: AD4M_HOSTING.publicEndpoint,
    checkReachable: AD4M_HOSTING.checkReachable,
  } as unknown as HostingAdminPort;
  // A finished setup has a saved public address; earlier steps start without one.
  const saved = new Map<string, string>(
    initial === 'dashboard' ? [[HOSTING_PUBLIC_URL_KEY, 'https://host.example:12001']] : [],
  );
  // No `now`: the clock it would start has no owner here — the scenario is built before the render
  // tree exists — and nothing this fixture exposes reads it.
  const connectivity = createHosting({
    reactivity: solidReactivity,
    desktop: true,
    timers: globalThis,
    port: () => connectivityPort,
    storage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => void saved.set(key, value),
      removeItem: (key) => void saved.delete(key),
    },
  });
  const runtimeStore = {
    get hostingReachability() {
      // The dashboard after a restart whose background re-check failed: still drawn, with a warning.
      if (unreachable && connectivity.hostingReachability().outcome === 'idle')
        return {
          publicUrl: 'https://host.example:12001',
          status: 'WSS did not answer within 10 s.',
          verified: false,
          private: false,
          outcome: 'failure' as const,
          settled: false,
        };
      return {
        publicUrl: connectivity.hostingReachability().publicUrl,
        status: connectivity.hostingReachability().status,
        verified: initial === 'dashboard' || connectivity.hostingReachability().verified,
        private: connectivity.hostingReachability().private,
        outcome: connectivity.hostingReachability().outcome,
        settled: initial === 'dashboard' || connectivity.hostingReachability().settled,
      };
    },
    hostingRecheckReachability: () => {
      record('recheck')();
      connectivity.hostingRecheckReachability();
    },
    hostingPublicUrlChanged: connectivity.hostingPublicUrlChanged,
    hostingVerifyReachability: connectivity.hostingVerifyReachability,
    canManageHosting: allowed,
    get hostingError() {
      return (
        transferError() || (failed ? 'Could not reach the hosting index. Check your connection and try again.' : '')
      );
    },
    get hostingErrorStep() {
      return transferError() ? 'dashboard' : failed ? initial : '';
    },
    get hostingWizard() {
      return {
        step: step(),
        stepErrors: transferError()
          ? { dashboard: transferError() }
          : failed
            ? { [initial]: 'Could not reach the hosting index. Check your connection and try again.' }
            : {},
        busy: connectivity.hostingWizard().busy,
        progress: '',
        blockReason: '',
        blockDetails: '',
        blockRemedy: '',
      };
    },
    get hostingEnabled() {
      return step() !== 'off';
    },
    get hostingFreeAccess() {
      return freeAccess();
    },
    hostingAccount: {
      stage: accountStage,
      email: accountStage === 'signed-out' ? '' : 'operator@example.org',
    },
    hostingSnapshot: {
      installedVersion: joined ? '0.5.0' : null,
      bundledVersion: '0.5.0',
      agentKey: joined ? HOSTING_FIXTURE_OWN_KEY : null,
      networkHash: joined ? 'uhC0kExampleUnytNetworkHash' : null,
      networkSeed: 'unyt-mainnet',
      joined,
      balance: joined ? HOSTING_FIXTURE_BALANCE : null,
      installError: null,
      balanceError: null,
    },
    hostingTerms:
      '# ADAM Executor Index — Beta Terms of Service\n\n**DRAFT — PENDING LEGAL REVIEW**\n\nThis software is provided as beta software for testing and evaluation purposes only.\n\n## No Warranty\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.\n\n## Financial Risk\n\nHoloFuel held within this application is held in a beta environment and may be\nlost through software bugs, network issues, or other failures. You are strongly\nadvised to:\n\n- Keep balances small and limited to testing amounts\n- Move HoloFuel to a separate wallet regularly\n- Do not rely on balances shown in the application as an accurate record of\n  your holdings\n\nBy using this software you acknowledge and accept these risks.',
    hostingRawRates: joined ? rates : [],
    hostingLedger: HOSTING_FIXTURE_LEDGER,
    hostingRates: (() => {
      const rows = meteredRateRows(joined ? rates : [], meteredOperations(HOSTING_FIXTURE_MODELS), LEDGER_UNIT);
      return {
        rows,
        unmetered: [],
        // Some metered operation has no saved rate — a sliced rates table leaves one, as the
        // store's own `ratesUnsaved` derives it; `!joined` hid it on every joined dashboard.
        unsaved: rows.some((row) => row.saved === null),
      };
    })(),
    hostingEarnings: summarizeEarnings(
      joined ? HOSTING_FIXTURE_HISTORY : { entries: [], readable: '' },
      HOSTING_FIXTURE_USERS,
      LEDGER_UNIT,
    ),
    get hostingTransferReview() {
      return transferReview();
    },
    hostingUsers: joined || free ? fixtureUsers : [],
    get hostingUsersRead() {
      return failed ? 'failed' : joined || free ? 'ok' : 'idle';
    },
    // The real views over the fixture's readings, as the store derives them.
    hostingUserRows: joined || free ? userRows : [],
    hostingUsersSummary: hostingUsersSummary(joined || free ? userRows : []),
    hostingWalletView: hostingWalletView(
      joined
        ? {
            agentKey: HOSTING_FIXTURE_OWN_KEY,
            balance: HOSTING_FIXTURE_BALANCE,
          }
        : null,
      joined ? HOSTING_FIXTURE_HISTORY : null,
      fixtureUsers,
      LEDGER_UNIT,
    ),
    get hostingPayoutAddress() {
      return payoutAddress();
    },
    hostingSetPayoutAddress: (address: string) => {
      record('payout')(address);
      setPayoutAddress(address.trim());
    },
    hostingSetUserFreeAccess: record('user-free'),
    hostingSetUserCredits: record('user-credits'),
    hostingSetEnabled: (on: boolean) => {
      record('enabled')(on);
      setStep(on ? 'mode' : 'off');
    },
    hostingSetFreeAccess: (on: boolean) => {
      record('free')(on);
      setFreeAccess(on);
      setStep(on ? 'reachability' : 'account');
    },
    hostingWizardContinue: () => {
      if (step() === 'reachability' && !connectivity.hostingReachability().verified) return;
      setStep(next());
    },
    hostingWizardEdit: (target: HostingStep) => setStep(target),
    hostingLoad: record('load'),
    hostingSignup: record('signup'),
    hostingLogin: record('login'),
    hostingSignOut: record('signout'),
    hostingVerify: record('verify'),
    hostingResend: record('resend'),
    hostingJoin: record('join'),
    hostingSetRate: record('rate'),
    hostingSaveSuggestedRates: record('suggested'),
    hostingLoadWallet: record('wallet'),
    hostingReviewTransfer: (to: string, amount: string) => {
      record('review')(to, amount);
      const review = reviewTransfer(to, amount, fixtureUsers, { ...HOSTING_FIXTURE_LEDGER, isAddress: isAgentKey });
      // A validation failure is an error where the action reports it — not a review to confirm.
      if (typeof review === 'string') {
        setTransferReview('');
        setTransferError(review);
      } else {
        setTransferError('');
        setTransferReview(describeTransfer(review, LEDGER_UNIT));
      }
    },
    hostingConfirmTransfer: record('confirm'),
    hostingCancelTransfer: () => {
      record('cancel')();
      setTransferError('');
      setTransferReview('');
    },
  };
  return {
    registry: 'chrome',
    // The actual Settings layout and route page, not a bare operator schema. The
    // outlet is filled exactly as buildRoutes does, with the hosting route's local state.
    node: (() => {
      const { routes, meta: _meta, ...settings } = settingsTemplate;
      const page = routes!.find((route) => route.path === '/hosting')!;
      const fill = (node: unknown): unknown => {
        if (Array.isArray(node)) return node.map(fill);
        if (!node || typeof node !== 'object') return node;
        if ((node as SchemaNode).type === '$routes') return page;
        return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, fill(value)]));
      };
      return {
        type: 'Column',
        theme: BUNDLE_LAB_THEMES.find((theme) => theme.label === 'coasys-glow')!.theme,
        props: { width: '100%', bg: 'chrome', minHeight: '100vh' },
        children: [{ type: '$surface', children: [fill(settings) as SchemaNode] }],
      };
    })(),
    tables: {},
    stores: {
      routeStore: { currentPath: '/hosting', segments: ['hosting'], templateSegments: [], params: {} },
      sessionStore: { devFeatures: false },
      runtimeStore,
    },
  };
};

/** Fixed "now" for host mode: one user seen a minute before it, one a day before. */
const HOST_MODE_NOW = Date.parse('2026-12-18T12:00:00Z');
const HOST_MODE_USERS = [
  { ...HOSTING_FIXTURE_USERS[0], lastSeen: '2026-12-18T11:59:00Z' },
  {
    email: 'out-of-credits@example.org',
    id: 'did:key:z6MkExampleOutOfCreditsUser',
    credits: '0',
    freeAccess: false,
    lastSeen: '2026-12-17T09:00:00Z',
    walletAddress: null,
  },
  {
    email: null,
    id: 'did:key:z6MkExampleAnonymousHostedAgent',
    credits: '4.00',
    freeAccess: false,
    lastSeen: '2026-12-18T11:58:30Z',
    walletAddress: null,
  },
];

/**
 * Host mode (`hostModeTemplate`) on one of its routes, over the hosting fixture's stores: three
 * users (two online, one out of credits), a balance, a rate with none saved, and automatic payout
 * either offered by the node or not.
 */
/** The Node page's public-address warnings: none saved, or saved but not verified since the restart. */
type HostReach = 'none' | 'unverified';
const HOST_REACH: Record<HostReach, object> = {
  none: { publicUrl: '', status: '', verified: false, private: false, outcome: 'idle', settled: false },
  unverified: {
    publicUrl: 'https://host.example:12001',
    status: '',
    verified: false,
    private: false,
    outcome: 'idle',
    settled: false,
  },
};

const hostMode = (
  path: '/' | '/users' | '/prices' | '/wallet' | '/node' | '/stop',
  { payout = true, reach, free = false }: { payout?: boolean; reach?: HostReach; free?: boolean } = {},
): Scenario => {
  const base = hostingSettings('dashboard', { free });
  const source = base.stores!.runtimeStore as Record<string, unknown>;
  const rates = meteredRateRows(HOSTING_FIXTURE_RATES.slice(1), meteredOperations(HOSTING_FIXTURE_MODELS), LEDGER_UNIT);
  const earnings = summarizeEarnings(HOSTING_FIXTURE_HISTORY, HOST_MODE_USERS, LEDGER_UNIT, 60);
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      document.body.setAttribute(`data-hosting-${name}`, JSON.stringify(args));
  const runtimeStore = Object.create(Object.getPrototypeOf(source), Object.getOwnPropertyDescriptors(source));
  if (reach) Object.defineProperty(runtimeStore, 'hostingReachability', { value: HOST_REACH[reach] });
  Object.assign(runtimeStore, {
    hostMode: true,
    hostFree: free,
    hostingUsers: HOST_MODE_USERS,
    hostingUserRows: hostingUserRows(HOST_MODE_USERS, earnings, HOST_MODE_NOW),
    hostingUsersSummary: hostingUsersSummary(hostingUserRows(HOST_MODE_USERS, earnings, HOST_MODE_NOW)),
    hostingRates: { rows: rates, unmetered: [], unsaved: false },
    hostingEarnings: earnings,
    hostingDashboard: deriveHostingDashboard({
      users: HOST_MODE_USERS,
      free,
      rates,
      reachable: true,
      earnings,
      balance: { amount: '12.50', unit: null, readable: '12.50 HF' },
      unit: LEDGER_UNIT,
      now: HOST_MODE_NOW,
      usersRead: true,
    }),
    hostingPayoutSupported: payout,
    hostingPayout: derivePayoutView({
      supported: payout,
      probeFailed: false,
      probeAnswered: true,
      revision: 0,
      configFresh: true,
      logRead: payout,
      config: payout
        ? {
            enabled: true,
            address: 'uhCAkExampleOperatorPayoutWalletKey',
            timesUtc: ['01:00'],
            keepBalance: '2.00',
            minAmount: '5.00',
            maxAmount: '',
            addressConfirmed: true,
          }
        : null,
      status: payout
        ? {
            phase: 'armed',
            nextRunAt: Date.parse('2026-12-19T01:00:00Z') / 1000,
            consecutiveFailures: 0,
            pausedReason: null,
            lastRun: null,
          }
        : null,
      log: payout
        ? [
            {
              id: 'run-1',
              at: Date.parse('2026-12-18T01:00:00Z') / 1000,
              trigger: 'schedule',
              outcome: 'sent',
              amount: '8.00',
              address: 'uhCAkExampleOperatorPayoutWalletKey',
              tx: 'uhCEkExampleTransaction',
              reason: null,
            },
          ]
        : [],
      busy: false,
      error: '',
      readError: '',
      progress: '',
      offset: () => 60,
    }),
    hostingPayoutSetAddress: record('payout-address'),
    hostingPayoutSetEnabled: record('payout-enabled'),
    hostingPayoutSetSchedule: record('payout-schedule'),
    hostingPayoutNow: record('payout-now'),
    hostingSetEnabled: record('enabled'),
  });
  const { routes, meta: _meta, ...frame } = hostModeTemplate as SchemaNode & { meta?: unknown; routes?: SchemaNode[] };
  const page = (routes as (SchemaNode & { path: string })[]).find((route) => route.path === path)!;
  const fill = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(fill);
    if (!node || typeof node !== 'object') return node;
    if ((node as SchemaNode).type === '$routes') {
      const { path: _path, ...rest } = page;
      return rest;
    }
    return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, fill(value)]));
  };
  const segments = path === '/' ? [] : [path.slice(1)];
  return {
    ...base,
    node: {
      type: 'Column',
      theme: (base.node as SchemaNode).theme,
      props: { width: '100%', bg: 'chrome', minHeight: '100vh' },
      children: [{ type: '$surface', children: [fill(frame) as SchemaNode] }],
    },
    stores: {
      ...base.stores,
      routeStore: { currentPath: path, segments, templateSegments: [], params: {} },
      runtimeStore,
    },
  };
};

/**
 * Host mode as the whole app: an app's own rail (the Coasys rail, or WE's sidebar) holding the host's
 * pages instead of the person's spaces, and the host view beside it on `path`. The person has spaces
 * in the store; none may show. `scale` is the window's width: on a phone the rail is a bar on top.
 */
const hostModeApp = (
  rail: 'coasys' | 'we',
  path: '/' | '/users' | '/prices' | '/wallet' | '/node' | '/stop',
  scale?: number,
  { payout = true, reach, free }: { payout?: boolean; reach?: HostReach; free?: boolean } = {},
): Scenario => {
  const windowWidth = scale ?? 1280;
  const narrow = windowWidth < 640;
  const inner = hostMode(path, { payout, reach, free });
  const view = ((inner.node.children![0] as SchemaNode).children as SchemaNode[])[0];
  const railNode =
    rail === 'coasys' ? (coasysBundle.app.children[0].props.then.children[0] as unknown as SchemaNode) : sidebar;
  const railWidth = rail === 'coasys' ? '72px' : '80px';
  return {
    ...inner,
    registry: 'chrome',
    node: {
      type: 'Column',
      theme: inner.node.theme,
      props: { width: '100%', height: '100vh', position: 'relative', overflow: 'hidden', bg: 'chrome' },
      children: [
        railNode,
        {
          type: 'Column',
          props: {
            id: 'host-frame',
            position: 'absolute',
            top: narrow ? '56px' : '0',
            left: narrow ? '0' : railWidth,
            right: '0',
            bottom: '0',
          },
          children: [{ type: '$surface', props: { height: '100%', overflow: 'auto' }, children: [view] }],
        },
      ],
    },
    stores: {
      ...inner.stores,
      sessionStore: { bootState: 'ready', devTools: false, devFeatures: false, isGuest: false },
      shellStore: {
        activeView: 'host',
        viewPath: path.split('?')[0],
        viewRoute: path,
        assistantOpen: false,
        assistantNotice: '',
      },
      layoutStore: { panelMaximised: false, narrowWindow: narrow, chromeCovered: false },
      templateStore: {
        brand: {
          ...coasysBundle.brand,
          mark: `data:image/svg+xml,${encodeURIComponent(coasysBundle.brand.mark)}`,
          active: true,
        },
      },
      appStore: { apps: [], appsWithWe: [], activeAppId: null },
      spaceStore: {
        mutedDids: [],
        members: [],
        spaces: [
          { id: 'space-1', name: 'Club Business', kind: 'shared', canAdminister: true },
          { id: 'space-2', name: 'Family', kind: 'personal', canAdminister: true },
        ],
      },
    },
  };
};

/**
 * The Coasys rail alone, drawn as the real app draws it: with the bag a built-in bundle's app gets
 * (`APP_TIER`), not WE's chrome bag. What the rail reads must be in that tier, or it shows spaces in
 * host mode — which is how the Coasys build looked while `hostMode` was a `runtime-admin` member.
 */
const hostModeCoasysRail = (scale?: number, free = false): Scenario => {
  const app = hostModeApp('coasys', '/', scale, { free });
  return { ...app, registry: undefined, bag: 'app', node: { ...app.node, children: [app.node.children![0]] } };
};

/** Real hosting store plus an executor that refuses the custody/multi-user combination. */
const hostingBlocked = (legacyRefusal = true): Scenario => {
  let hostingOn = false;
  const scenario = hostingSettings('off');
  const unexpected = async (): Promise<never> => {
    throw new Error('Unexpected executor call in custody fixture');
  };
  const port: HostingAdminPort = {
    hostingEnabled: async () => hostingOn,
    setHostingEnabled: async (on: boolean) => {
      if (!legacyRefusal) {
        hostingOn = on;
        return;
      }
      throw new Error(
        'RPC 403: Refusing the custody channel with multi-user mode: the channel gives a master key to the process that started the executor.',
      );
    },
    explainRefusal: AD4M_HOSTING.explainRefusal,
    publicEndpoint: AD4M_HOSTING.publicEndpoint,
    checkReachable: AD4M_HOSTING.checkReachable,
    freeAccess: unexpected,
    setFreeAccess: unexpected,
    rates: unexpected,
    setRates: unexpected,
    users: unexpected,
    setUserCredits: unexpected,
    setUserFreeAccess: unexpected,
    models: unexpected,
    meteredOperations,
    ledger: {
      ...HOSTING_FIXTURE_LEDGER,
      isAddress: isAgentKey,
      snapshot: unexpected,
      agentKey: unexpected,
      join: unexpected,
      wallet: unexpected,
      history: unexpected,
      send: unexpected,
    },
  };
  // Under a root the mount disposes: the clock `now` starts an interval, and a fixture built
  // outside the render tree would keep it running past the case that made it.
  let flow!: ReturnType<typeof createHosting>;
  const disposeFlow = solidReactivity.root(() => {
    flow = createHosting({
      reactivity: solidReactivity,
      desktop: true,
      timers: globalThis,
      now: () => Date.now(),
      port: () => port,
    });
  });
  const runtimeStore: Record<string, unknown> = { ...flow };
  // The host normally unwraps accessors for the schema. Keep actions callable, state reactive.
  for (const key of [
    'canManageHosting',
    'hostingWizard',
    'hostingReachability',
    'hostingEnabled',
    'hostingAccount',
    'hostingRates',
    'hostingError',
    'hostingErrorStep',
  ]) {
    Object.defineProperty(runtimeStore, key, {
      configurable: true,
      enumerable: true,
      get: () => (flow[key as keyof typeof flow] as () => unknown)(),
    });
  }
  return { ...scenario, stores: { ...scenario.stores, runtimeStore }, dispose: disposeFlow };
};

/** The Coasys cartridge's actual app rail beside the host Settings surface. */
const hostingShell = (): Scenario => {
  const shell = shellSettings(1280);
  // The app's first ready-state child is its rail; omit the independent agent-chat
  // sheet, which needs a live chat service and is not open in this fixture.
  shell.node.children![0] = coasysBundle.app.children[0].props.then.children[0] as unknown as SchemaNode;
  const frame = shell.node.children![1] as SchemaNode;
  frame.props = { ...frame.props, left: '72px' };
  const hosting = hostingSettings('dashboard');
  const place = (node: SchemaNode): SchemaNode =>
    node.type === 'AgentChatSheet'
      ? { type: 'Column' }
      : node.type === '$surface'
        ? { ...node, children: hosting.node.children }
        : {
            ...node,
            children: node.children?.map((child) =>
              typeof child === 'object' && child !== null ? place(child as SchemaNode) : child,
            ),
          };
  return {
    ...shell,
    registry: 'chrome',
    node: { ...place(shell.node), theme: hosting.node.theme, props: { ...shell.node.props, bg: 'chrome' } },
    stores: {
      ...shell.stores,
      ...hosting.stores,
      sessionStore: { bootState: 'ready', devFeatures: false },
      templateStore: {
        brand: {
          ...coasysBundle.brand,
          mark: `data:image/svg+xml,${encodeURIComponent(coasysBundle.brand.mark)}`,
          active: true,
        },
      },
      keyLogStore: { needsFirstRun: false },
    },
  };
};

/**
 * The account step inside the scrolling surface the app gives Settings (`overlaySurfaceStyle`),
 * so what opening the terms disclosure does to the page's scroll can be measured — the bare
 * settings mount has no scroller and the page cannot move at all. Terms land late, as the real
 * index's /terms answer does, so the disclosure can be open while the box is still empty.
 */
const hostingScrolled = (): Scenario => {
  const s = hostingSettings('account');
  const source = (s.stores?.runtimeStore ?? {}) as Record<string, unknown>;
  // The real index answers /terms over the network: the disclosure can open before they land.
  const [terms, setTerms] = createSignal('');
  setTimeout(() => setTerms(source.hostingTerms as string), 400);
  const runtimeStore: Record<string, unknown> = {};
  for (const key of Object.keys(source))
    Object.defineProperty(runtimeStore, key, Object.getOwnPropertyDescriptor(source, key)!);
  Object.defineProperty(runtimeStore, 'hostingTerms', { enumerable: true, get: () => terms() });
  // Filler below the card gives the page the scroll range a real settings page has.
  return {
    ...s,
    stores: { ...s.stores, runtimeStore },
    node: {
      type: 'Column',
      props: { width: '100%', height: '100vh', overflow: 'hidden' },
      children: [
        {
          type: 'Column',
          props: { display: 'block', styles: overlaySurfaceStyle() },
          children: [
            s.node,
            {
              type: 'Column',
              props: { gap: '200', p: '400' },
              children: Array.from({ length: 30 }, (_, i) => ({
                type: 'we-text',
                children: [`Filler row ${i + 1} giving the page scroll room`],
              })),
            },
          ],
        },
      ],
    },
  };
};

/** Real server-config store over a deterministic desktop supervisor/config RPC. */
/**
 * What the fixture host's `checkFiles` answers: files under /fixture/ are usable certificates and
 * keys; `privkey-eio.pem` opens but its read fails, as on a failing disk; anything else is missing.
 */
const fixtureFileCheck = async (files: { path: string; expect?: string }[]) =>
  files.map(({ path, expect }) =>
    path.startsWith('/fixture/')
      ? { path, exists: true, isFile: true, readable: true, ...(expect ? { contentOk: true } : {}) }
      : path.endsWith('privkey-eio.pem')
        ? { path, exists: true, isFile: true, readable: true, contentOk: false, error: 'EIO: i/o error, read' }
        : { path, exists: false, isFile: false, readable: false },
  );

const hostingServerSettings = (
  picks: [string, string] = ['/fixture/fullchain.pem', '/fixture/privkey.pem'],
): Scenario => {
  const scenario = hostingSettings('reachability', { free: true });
  const source = scenario.stores!.runtimeStore as Record<string, unknown>;
  let config: ExecutorConfig = {
    file: '/fixture/host/config.json',
    restartPending: false,
    entries: [
      {
        key: 'multi_user_config',
        kind: 'object',
        writableFrom: 'this-machine',
        pinned: false,
        value: {
          enabled: true,
          tls_config: { enabled: true, cert_file_path: '', key_file_path: '', tls_port: 12001 },
          smtp_config: null,
        },
      },
    ],
  };
  const port: RuntimeAdminPort = {
    onThisMachine: true,
    // The AD4M reading of the file, so the write the case checks is the one a real node gets.
    hosting: {
      serverSettingsFrom,
      serverSettingsWrite,
      publicEndpoint: AD4M_HOSTING.publicEndpoint,
      setupGuide: AD4M_HOSTING.setupGuide,
    } as unknown as HostingAdminPort,
    executorConfig: async () => config,
    setExecutorConfig: async (set) => {
      document.body.setAttribute('data-hosting-config-write', JSON.stringify(set));
      config = {
        ...config,
        restartPending: true,
        entries: config.entries.map((entry) => ({ ...entry, value: set[entry.key] ?? entry.value })),
      };
      return { restartPending: true, refused: [] };
    },
  };
  let selected = 0;
  const storage = new Map<string, string>();
  const server = createHostingServer({
    reactivity: solidReactivity,
    runtime: () => port,
    desktop: true,
    executorHost: () => ({
      chooseFile: async () => (++selected === 1 ? picks[0] : picks[1]),
      checkFiles: fixtureFileCheck,
      saveHostingSmtpPassword: async () => '/fixture/host/smtp-password',
      restart: async () => {
        document.body.setAttribute('data-hosting-node-restarted', 'true');
        config = { ...config, restartPending: false };
      },
    }),
    credential: smtpCredential,
    platformName: 'electron',
    copyText: async (text) => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },
    storage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        storage.set(key, value);
      },
      removeItem: (key) => {
        storage.delete(key);
      },
    },
    timers: globalThis,
    now: Date.now,
    verify: source.hostingVerifyReachability as (url: string) => Promise<void>,
    verified: () => (source.hostingReachability as { verified: boolean }).verified,
    reachabilityStatus: () => (source.hostingReachability as { status: string }).status,
    hostingBusy: () => (source.hostingWizard as { busy: boolean }).busy,
    retry: { attempts: 2, delayMs: 1, busyWaitMs: 100 },
  });
  const runtimeStore = Object.defineProperties({}, Object.getOwnPropertyDescriptors(source)) as Record<string, unknown>;
  const state = new Set(['hostingAgentInstructionsCopied', 'hostingServer']);
  for (const [key, member] of Object.entries(server)) {
    if (state.has(key))
      Object.defineProperty(runtimeStore, key, { enumerable: true, get: () => (member as () => unknown)() });
    else runtimeStore[key] = member;
  }
  void server.loadHostingServer();
  return { ...scenario, stores: { ...scenario.stores, runtimeStore } };
};

/*
  The call, the canvas and the tree under the root, as a space with one finished call has them.
  Test data only. The call "Weekly sync" found three records, which the interpretation filed in the
  space (children of its root collection, none placed on the space's canvas); one of the three was
  placed on the call's own canvas, and two connections relate them.
*/
const CALL_UX_LANDMARKS = [{ id: 'lm-1', name: 'canvas', node: 'space-canvas', createdAt: '2026-11-01T09:00' }];
const CALL_UX_FOUND = [
  { id: 'goal-beta', title: 'Ship the beta', parentId: 'root', extractedFrom: 'call-1' },
  { id: 'goal-docs', title: 'Write the guide', parentId: 'root', extractedFrom: 'call-1' },
  { id: 'goal-test', title: 'Test with a friend', parentId: 'root', extractedFrom: 'call-1' },
];
const CALL_UX_TABLES = {
  CollectionBlock: [
    { id: 'root', kind: 'space', title: 'Garden club' },
    { id: 'space-canvas', kind: 'canvas', title: 'Canvas' },
    { id: 'call-1', kind: 'call', title: 'Weekly sync', createdAt: '2026-11-20T09:00' },
    { id: 'canvas-plan', kind: 'canvas', title: 'Launch plan', createdAt: '2026-11-21T09:00' },
  ],
  SpaceLandmark: CALL_UX_LANDMARKS,
  GoalBlock: CALL_UX_FOUND,
  Placement: [{ id: 'pl-1', parentId: 'call-1', node: 'goal-beta', nodeType: 'GoalBlock', x: 80, y: 80 }],
  Relationship: [
    { id: 'rel-1', source: 'goal-beta', target: 'goal-docs', relationshipTypeId: '', createdAt: '2026-11-20T09:30' },
    { id: 'rel-2', source: 'goal-beta', target: 'goal-test', relationshipTypeId: '', createdAt: '2026-11-20T09:31' },
  ],
};

/** The space's own face for these: its name and path, the root and the kinds of record it lists. */
const callUxStores = (params: Record<string, string>): Scenario['stores'] => ({
  routeStore: { params, templateSegments: ['canvas'], setParam: () => {}, navigate: () => {} },
  layoutStore: { collapsedLanes: [] },
  spaceStore: {
    spacePath: '/space/s1',
    currentSpace: { id: 'space-1', name: 'Garden club', root: 'root', description: 'A club for gardeners.' },
    activeModules: [],
    firstScreenOpen: true,
  },
  recordStore: { interpretable: ['GoalBlock', 'TaskBlock', 'Question'] },
  // The kinds a call can hold: what Link all names for the write to read.
  recordTypes: { interpretable: ['GoalBlock', 'TaskBlock', 'Question', 'Relationship'] },
  modules: { call: { callRecordId: '' }, transcribe: { unconfirmedIds: [] } },
});

/**
 * The Coasys tree with a finished call and the records its interpretation filed in the space. With
 * `panes`, the call's page is the one open and the address names the panes that are on.
 */
const callUxTree = (panes?: string, view = '', inCall = false): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const stores = callUxStores(
    panes === undefined ? {} : { id: 'call-1', call: 'call-1', kind: 'call', panes, ...(view ? { view } : {}) },
  );
  if (panes !== undefined) (stores as Record<string, Record<string, unknown>>).routeStore.templateSegments = ['record'];
  // This agent is in the call, so it has media and the Canvas row is a choice between it and the canvas.
  if (inCall) (stores as { modules: { call: Record<string, unknown> } }).modules.call.callRecordId = 'call-1';
  return {
    node: {
      type: 'Column',
      theme: glow,
      props: { width: '320px', height: '760px', bg: 'chrome' },
      children: [treeSection],
    },
    tables: CALL_UX_TABLES,
    relations: {
      CollectionBlock: { children: { type: 'hasMany', target: 'GoalBlock', foreignKey: 'parentId' } },
    },
    stores,
  };
};

/**
 * The bar of the canvas page, as the canvas route draws it, with the graph under it left out (it needs a
 * graph host). `kind` is which canvas the address names. The store member that links to the space canvas
 * is a stand-in that records what it was asked to do: the write itself is the unit tests' and the
 * end-to-end suite's.
 */
const canvasBar = (kind: 'space' | 'made' | 'call'): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const bar = (function find(node: unknown): SchemaNode | undefined {
    if (!node || typeof node !== 'object') return undefined;
    const n = node as SchemaNode;
    if ((n.props as { minHeight?: string } | undefined)?.minHeight?.includes('56px')) return n;
    for (const value of Object.values(n)) {
      const found = Array.isArray(value) ? value.map(find).find(Boolean) : find(value);
      if (found) return found;
    }
    return undefined;
  })(canvasPane)!;
  // A call's canvas is a pane of the call's page: its header, with the graph under it left out.
  const callHeader = (function drop(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(drop).filter((n) => n !== null);
    if (!node || typeof node !== 'object') return node;
    const n = node as SchemaNode;
    if (n.type === 'GraphView') return null;
    return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, drop(v)]));
  })(callCanvasPane) as SchemaNode;
  const params: Record<string, string> =
    kind === 'call' ? { id: 'call-1', call: 'call-1' } : kind === 'made' ? { canvas: 'canvas-plan' } : {};
  const stores = callUxStores(params) as Record<string, Record<string, unknown>>;
  if (kind === 'call') (stores.routeStore as Record<string, unknown>).templateSegments = ['record'];
  stores.recordStore = {
    ...stores.recordStore,
    // Linking a whole call hands the write the call, never rows; it reads the call itself.
    linkCallToSpaceCanvas: (canvas: unknown, call: unknown) => {
      (globalThis as { __linked?: unknown }).__linked = { canvas, call };
    },
  };
  return {
    node: {
      type: 'Column',
      theme: glow,
      props: { width: '100%', bg: 'page' },
      $localState: kind === 'call' ? callHeader.$localState : canvasPane.$localState,
      $queries: kind === 'call' ? callHeader.$queries : canvasPane.$queries,
      children: [kind === 'call' ? callHeader : bar],
    },
    tables: CALL_UX_TABLES,
    relations: {
      CollectionBlock: {
        children: { type: 'hasMany', target: 'Placement', foreignKey: 'parentId' },
        extracted: { type: 'hasMany', target: 'GoalBlock', foreignKey: 'extractedFrom' },
      },
    },
    stores: stores as Scenario['stores'],
  };
};

/**
 * A call's canvas, with the graph's own gestures from the cartridge (`callEditing`: the card's actions, the
 * selection's, and what each one does) over a literal graph of three cards. The engine's own view draws it,
 * which reads no records, so the cards are the ones the call found. Selecting a card offers Link to space
 * canvas; pressing it hands the store that card's record, and nothing else.
 *
 * The store member that links is a stand-in that records what it was asked and raises the toast the real
 * one raises, in the same words for one card; the write and the real toast are the unit tests' and the
 * end-to-end suite's.
 */
const linkOne = (): Scenario => {
  const glow = BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};
  const at = (id: string) => `we-graph://entity/space-1/GoalBlock/${id}`;
  const stores = callUxStores({ call: 'call-1' }) as Record<string, Record<string, unknown>>;
  let toasts: HTMLElement | undefined;
  stores.recordStore = {
    ...stores.recordStore,
    linkToSpaceCanvas: (_canvas: unknown, records: unknown[]) => {
      (globalThis as { __linked?: unknown }).__linked = records;
      if (!toasts) {
        toasts = document.createElement('div');
        document.body.appendChild(toasts);
        render(() => createComponent(ToastContainer, {}), toasts);
      }
      toastService.success(
        records.length === 1
          ? 'Linked 1 card to the space canvas.'
          : `Linked ${records.length} cards to the space canvas.`,
      );
    },
  };
  return {
    node: {
      type: 'Column',
      theme: glow,
      props: { width: '100%', height: '520px', bg: 'page' },
      children: [
        {
          type: 'PlainGraphView',
          props: {
            width: '100%',
            height: '100%',
            seeds: {
              literal: true,
              nodes: CALL_UX_FOUND.map((f) => ({ id: at(f.id), kind: 'record', type: 'GoalBlock', label: f.title })),
              edges: [],
            },
            layout: { type: 'grid', options: { columns: 3, gap: 260 } },
            nodeStyle: [{ style: { shape: 'card', width: 200, height: 140 } }],
            behaviours: ['select', 'pan-zoom'],
            nodeActions: callEditing.nodeActions,
            onNodeAction: callEditing.onNodeAction,
            selectionActions: callEditing.selectionActions,
            onSelectionAction: callEditing.onSelectionAction,
          },
        },
      ],
    },
    tables: CALL_UX_TABLES,
    stores: stores as Scenario['stores'],
  };
};

/**
 * A platform page drawn from the real platform store over a platform that answers from a table, in
 * Coasys Glow, the theme the pages ship in. `answer` gets the method, the path and the body as sent and
 * returns the JSON to reply with, `{ status, body }` for a failure, or undefined for the answer of a
 * signed-in Pro account with no hosted executor (`platformDefault`). The calls it saw and the pages
 * the store opened are kept on `globalThis.__platformCalls` and `__platformOpened` for a case to read.
 */
const platformPageScenario = (
  page: SchemaNode,
  answer: (method: string, path: string, body: unknown) => unknown,
  search = '',
): Scenario => {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const opened: string[] = [];
  Object.assign(globalThis, { __platformCalls: calls, __platformOpened: opened });
  let platformStore!: ReturnType<typeof createPlatformStore>;
  solidReactivity.root(() => {
    platformStore = createPlatformStore({
      reactivity: solidReactivity,
      platform: {
        location: () => ({ pathname: '/', search, hash: '', origin: 'https://we.example', protocol: 'https:' }),
        now: () => Date.now(),
      } as never,
      sessionStore: {
        backendPorts: () => ({ platformSigner: { sign: async () => ({ statement: 's', signature: 'g' }) } }),
      },
      identityStore: { did: () => 'did:key:me' },
      origin: PLATFORM_ORIGIN,
      fetch: async (url, init) => {
        const path = url.replace(PLATFORM_ORIGIN, '');
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        const method = init?.method ?? 'GET';
        if (method !== 'GET') calls.push({ method, path, body });
        const reply = (answer(method, path, body) ?? platformDefault(path)) as
          { status?: number; body?: unknown } | undefined;
        const failed = typeof reply?.status === 'number' && reply.status >= 400;
        return { status: failed ? reply.status! : 200, json: async () => (failed ? reply.body : reply) };
      },
      openUrl: (url) => void opened.push(url),
    });
  });
  return {
    registry: 'chrome',
    node: {
      type: 'Column',
      theme: BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {},
      props: { gap: '400', p: '400', bg: 'page', width: '100%', minHeight: '100vh' },
      $localState: platformAccountLocalState,
      children: [page],
    },
    tables: {},
    stores: { platformStore },
  };
};

/** The sign-in and account answers every platform page scenario shares. */
const PLATFORM_ORIGIN = 'https://api.example.org';

/** What the platform answers a signed-in Pro account with no hosted executor, unless a scenario says otherwise. */
const platformDefault = (path: string): unknown => {
  if (path === '/v1/auth/challenge')
    return { nonce: 'n', audience: PLATFORM_ORIGIN, executor: 'did:key:exec', expiresAt: 1 };
  if (path === '/v1/auth/session') return { accessToken: 't', expiresIn: 600 };
  if (path === '/v1/accounts/me')
    return { accountId: 'a', did: 'did:key:me', plan: 'pro_monthly', status: 'active', emailVerified: true };
  if (path === '/v1/billing/catalog') return { unit: 'credit', termsVersion: '2026-12', plans: [], packs: [] };
  if (path === '/v1/billing/summary') return platformSummary(null);
  if (path.startsWith('/v1/billing/entries')) return { entries: [], next: null };
  return {};
};

/** A summary of a Pro account with a given hosted executor. */
const platformSummary = (executor: { host: string; state: string } | null) => ({
  plan: 'pro_monthly',
  status: 'active',
  balances: { planGrantMicro: 800_000_000, topUpMicro: 0 },
  balanceMicro: 800_000_000,
  debtMicro: 0,
  spendableMicro: 800_000_000,
  hasStripeCustomer: true,
  subscription: { status: 'active', currentPeriodEnd: 1_799_798_400, cancelAtPeriodEnd: false },
  executor,
});

const platformPlansScenario = (): Scenario => {
  const plan = (id: string, allowanceMicro: number, maxSpaces: number, executorTier: string) => ({
    id,
    allowanceMicro,
    usageLimitMicro: allowanceMicro,
    executorTier,
    maxSpaces,
    storageBytes: maxSpaces * 1e9,
  });
  return platformPageScenario(platformPlans, (method, path) => {
    if (path === '/v1/billing/catalog')
      return {
        unit: 'credit',
        termsVersion: '2026-12',
        // The catalog lists paid plans only: the platform refuses `free` as one (`BILLING_CATALOG`).
        plans: [plan('pro_monthly', 800_000_000, 20, 'shared'), plan('team_monthly', 4_000_000_000, 100, 'dedicated')],
        packs: [],
      };
    if (method === 'POST' && path === '/v1/billing/checkout') return { url: 'https://checkout.stripe.example/c/pay_1' };
    return undefined;
  });
};

/** Settings → Hosted executor: none held, or one the platform paused (`held`). */
const platformExecutorScenario = (held = false): Scenario => {
  let state = held ? 'held' : null;
  return platformPageScenario(executorPage, (method, path) => {
    if (method === 'POST' && path === '/v1/executors') {
      state = 'pending';
      return { host: 'eu1.example.org', state };
    }
    if (path === '/v1/billing/summary') return platformSummary(state ? { host: 'eu1.example.org', state } : null);
    return undefined;
  });
};

/** Settings → Coasys account: an identity with no account (it makes one), or one already signed in. */
const platformAccountScenario = (signedIn: boolean): Scenario => {
  let made = signedIn;
  return platformPageScenario(coasysAccountPage, (method, path) => {
    if (path === '/v1/auth/session' && !made)
      return { status: 404, body: { error: { code: 'account-not-found', message: 'none' } } };
    if (method === 'POST' && path === '/v1/accounts') {
      made = true;
      return { accessToken: 't', expiresIn: 600 };
    }
    return undefined;
  });
};

/**
 * Settings → Billing, drawn from the real platform store over a platform that answers from a table:
 * a past-due subscription, a paged entries list and a Stripe return after a canceled payment.
 */
const platformBilling = (): Scenario => {
  const entry = (id: number, deltaMicro: number, kind: string) => ({
    id,
    bucket: 'top_up',
    deltaMicro,
    kind,
    ref: '',
    createdAt: 1_799_798_400_000,
  });
  const reply = (path: string): unknown => {
    if (path === '/v1/billing/catalog')
      return {
        unit: 'credit',
        termsVersion: '2026-12',
        plans: [],
        packs: [{ id: 'pack_500', creditsMicro: 500_000_000 }],
      };
    if (path === '/v1/billing/summary')
      return {
        ...platformSummary(null),
        balances: { planGrantMicro: 800_000_000, topUpMicro: 250_000_000 },
        balanceMicro: 1_050_000_000,
        spendableMicro: 1_050_000_000,
        subscription: { status: 'past_due', currentPeriodEnd: 1_799_798_400, cancelAtPeriodEnd: false },
      };
    if (path.startsWith('/v1/billing/entries'))
      return path.includes('before=')
        ? { entries: [entry(7, 1_500_000, 'grant')], next: null }
        : { entries: [entry(9, -3_000_000, 'usage'), entry(8, 500_000_000, 'purchase')], next: 8 };
    return undefined;
  };
  return platformPageScenario(billingPage, (_method, path) => reply(path), '?checkout=canceled');
};

export const scenarios: Record<string, (scale?: number) => Scenario> = {
  'settings:platform-billing': () => platformBilling(),
  'settings:platform-plans': () => platformPlansScenario(),
  'settings:platform-executor': () => platformExecutorScenario(),
  'settings:platform-executor-held': () => platformExecutorScenario(true),
  'settings:platform-account': () => platformAccountScenario(false),
  'settings:platform-account-signed-in': () => platformAccountScenario(true),
  'settings:executor-log': () => executorLogSettings(),
  'settings:executor-log-overflow': () => executorLogSettings(true),
  'settings:executor-log-live-only': () => executorLogSettings(false, true),
  'coasys:call-ux-link-one': linkOne,
  'coasys:call-ux-tree': () => callUxTree(),
  // In the call: its media shows (the Canvas row is off), or with `?view=canvas` its canvas does (the row is lit).
  'coasys:call-ux-tree-panes': () => callUxTree('transcript,interpretation', '', true),
  'coasys:call-ux-tree-canvas': () => callUxTree('transcript,interpretation', 'canvas', true),
  'coasys:call-ux-bar-space': () => canvasBar('space'),
  'coasys:call-ux-bar-made': () => canvasBar('made'),
  'coasys:call-ux-bar-call': () => canvasBar('call'),
  'hosting:server-settings': () => hostingServerSettings(),
  'hosting:server-settings-file-error': () =>
    hostingServerSettings(['/srv/tls/fullchian.pem', '/srv/tls/privkey-eio.pem']),
  'hosting:reachability': () => hostingSettings('reachability'),
  'hosting:terms-scroll': hostingScrolled,
  'hosting:reachability-free': () => hostingSettings('reachability', { free: true }),
  'hosting:blocked': () => hostingBlocked(),
  'hosting:enable': () => hostingBlocked(false),
  'hosting:off': () => hostingSettings('off'),
  'hosting:mode': () => hostingSettings('mode'),
  'hosting:account': () => hostingSettings('account'),
  'hosting:verify': () => hostingSettings('verify'),
  'hosting:join': () => hostingSettings('join'),
  'hosting:prices': () => hostingSettings('prices'),
  'hosting:dashboard': () => hostingSettings('dashboard'),
  'hosting:free': () => hostingSettings('dashboard', { free: true }),
  // Paid dashboard with one operation left at the node's default rate, for the price table's badge.
  'hosting:settings': () => hostingSettings('dashboard', { rates: HOSTING_FIXTURE_RATES.slice(0, 2) }),
  'hosting:dashboard-unreachable': () => hostingSettings('dashboard', { unreachable: true }),
  'hosting:hidden': () => ({
    ...hostingSettings('account', { allowed: false }),
    node: { type: 'Column', children: [hostingSection] },
  }),
  // The users section on its own, as host mode's Users page embeds it: no page state around it.
  'hosting:users-alone': () => ({
    ...hostingSettings('dashboard'),
    node: {
      type: 'Column',
      theme: BUNDLE_LAB_THEMES.find((theme) => theme.label === 'coasys-glow')!.theme,
      props: { width: '100%', bg: 'surface', p: '400' },
      children: [hostedUsersSection],
    },
  }),
  'hosting:shell': hostingShell,
  'host-mode:dashboard': () => hostMode('/'),
  'host-mode:users': () => hostMode('/users'),
  'host-mode:prices': () => hostMode('/prices'),
  'host-mode:wallet': () => hostMode('/wallet'),
  'host-mode:wallet-no-payout': () => hostMode('/wallet', { payout: false }),
  'host-mode-app:dashboard': (scale) => hostModeApp('coasys', '/', scale),
  'host-mode-app:users': (scale) => hostModeApp('coasys', '/users', scale),
  'host-mode-app:prices': (scale) => hostModeApp('coasys', '/prices', scale),
  'host-mode-app:wallet': (scale) => hostModeApp('coasys', '/wallet', scale),
  'host-mode-app:wallet-no-payout': (scale) => hostModeApp('coasys', '/wallet', scale, { payout: false }),
  'host-mode-app:node': (scale) => hostModeApp('coasys', '/node', scale),
  'host-mode-app:stop': (scale) => hostModeApp('coasys', '/stop', scale),
  'host-mode-app:node-no-address': (scale) => hostModeApp('coasys', '/node', scale, { reach: 'none' }),
  'host-mode-app:node-unverified': (scale) => hostModeApp('coasys', '/node', scale, { reach: 'unverified' }),
  'host-mode-app:coasys-rail': (scale) => hostModeCoasysRail(scale),
  'host-mode-app:coasys-rail-free': (scale) => hostModeCoasysRail(scale, true),
  'host-mode-app:dashboard-free': (scale) => hostModeApp('coasys', '/', scale, { free: true }),
  'host-mode-app:we-dashboard': (scale) => hostModeApp('we', '/', scale),
  'hosting:error': () => hostingSettings('verify', { failed: true }),
  'overlay:scroll': overlayScroll,
  'devices:phone': devicesOnPhone,
  'coasys:about': coasysAbout,
  'feed:view': () => feedViewPage(),
  'feed:view-more': () => feedViewPage(true),
  'feed:rich': feedRichLines,
  'perf:feedLines': (scale) => feedLinesAt(scale ?? 50),
  'coasys:space-feed': coasysSpaceFeed,
  'coasys:bar': coasysBar,
  'coasys:call-bar': () => coasysCallBar(),
  'coasys:call-bar-ended': () => coasysCallBar(false),
  // In the call, the media showing, and with the canvas up (the same bar: mute and leave are the floating stage's).
  'coasys:call-bar-in-call': () => coasysCallBar(true, true),
  'coasys:call-bar-in-call-canvas': () => coasysCallBar(true, true, 'canvas'),
  'coasys:call-panes': () => coasysCallPanes(),
  // A live call nobody here is in: no media, so the canvas, with both side panes.
  'coasys:call-panes-all': () => coasysCallPanes('transcript,interpretation', true),
  // In the call: the media first, and the bar's switch to the canvas, the side panes beside either.
  'coasys:call-panes-stage': () => coasysCallPanes('transcript,interpretation', true, true),
  'coasys:calls-page': coasysCallsPage,
  'coasys:flows-page': () => coasysFlowsPage(),
  'coasys:flows-record': () => coasysFlowsPage('r2'),
  'coasys:spec-map': coasysSpecMap,
  'viewSlot:own': () => viewSlotScenario('own'),
  'viewSlot:reader': () => viewSlotScenario('reader'),
  'viewSlot:community': () => viewSlotScenario('community'),
  'viewSlot:unfit': () => viewSlotScenario('unfit'),
  'border:with-hover': borderWithHover,
  'state:group-current': groupAndCurrent,
  'card:theme': cardTheme,
  'look:theme-swatches': lookThemeSwatches,
  'space:picture-camera': spacePictureCamera,
  'grid:align': gridAlign,
  'library:part-previews': partPreviews,
  'library:previews-in-view': previewsInView,
  'hover:keeps-tier': hoverKeepsTier,
  'coasys:lockup': coasysLockup,
  'signIn:coasys': coasysSignIn,
  'signIn:we': signInScreen,
  'coasys:base-first-run': coasysBaseFirstRun,
  'coasys:session-first-run': () => coasysSessionFirstRun(),
  'coasys:session-first-run-error': () =>
    coasysSessionFirstRun('Couldn’t read your identity: the key log is unreadable.'),
  'spaceGate:join': () => spaceGateScenario('join'),
  'spaceGate:initialize': () => spaceGateScenario('initialize'),
  'spaceGate:coasys': () =>
    spaceGateScenario('join', BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {}),
  'coasys:tree-dna': coasysTreeDna,
  'profile:pages': profilePages,
  'settings:devices-enc-mismatch': devicesEncMismatch,
  'settings:devices-ended-holders': devicesEndedHolders,
  'tree:caret-end': treeCaretEnd,
  'rail:app': () => appRail(),
  'rail:full': () => appRail(16),
  'assistant:top': assistantTop,
  'shell:settings': shellSettings,
  'shell:space-settings': spaceSettingsPanelScenario,
  'shell:landing': shellLanding,
  'rail:quick-looks': railQuickLooks,
  'rail:spaces': railSpaces,
  'coasys:tree-top': coasysTreeTop,
  'coasys:tree-section': coasysTreeSection,
  'flux:channels': fluxChannels,
  'bundle:prompt': bundleInstallPrompt,
  'safe-mode:leaving': safeModeLeaving,
  'space:create-shared': createSpaceShared,
  'activity:rows': activityRows,
  'messages:open': messagesOpen,
  'phone:tabs': phoneTabs,
  'space:vocabulary-bundles': spaceVocabularyBundles,
  'coasys:tree-dna-plus': coasysTreeDnaPlus,
  'bundle:update-asks-more': bundleUpdatePrompt({
    capabilities: ['See who is in this space'],
    modules: ['Calls'],
    recordTypes: ['Survey'],
  }),
  'bundle:update-nothing-new': bundleUpdatePrompt({ capabilities: [], modules: [], recordTypes: [] }),
  'bundle:already-installed': bundleUpdatePrompt(null, { version: '1.0.0', unchanged: true, needsSpace: false }),
  'bundle:installed-usable': bundleUpdatePrompt(null, { version: '1.0.0', unchanged: true }),
  'ds:slider-marks': sliderMarks,
  'security:self-firing-events': selfFiringEvents,
  'space:picture': spacePicture,
  'security:code-in-template': codeInTemplate,
  'security:page-through-event': pageThroughEvent,
  'canvas:tree-strip': treeStripOverCanvas,
  'canvas:voices': voicesPopover,
  'perf:transcript': (scale) => transcriptAt(scale ?? 100),
  'discussion:thread': discussionThread,
  'signals:reaction': reactionControl,
  'cards:counts': countControls,
  'tooltip:rich': richTooltip,
  'tooltip:zoomed': zoomedTooltip,
  'signals:vocabulary': vocabulary,
  'signals:one-reactor': oneReactor,
  'inspector:provenance': provenanceLine,
  'ds:nested-interactive': nestedInteractive,
  'ds:tone': toned,
  'theme:lab': themeLab,
  'theme:lab-bundle': bundleThemeLab,
  'theme:marks': markThemes,
  'dialog:destructive': destructiveConfirm,
  'tone:held-accent': heldAccent,
  // Nothing of its own: for a case that mounts something else into the page, such as a panel.
  blank: () => ({ node: { type: 'Column' }, tables: {} }),
  // Mounted by the case itself, through `recordFormProbe`: three forms over one real composition.
  'perf:recordForm': () => ({ node: { type: 'Column' }, tables: {} }),
  'perf:theme-drag': themeLabPage,
  'ds:component-tier': componentTier,
  'ds:settings-reach': settingsReach,
  'ds:elevation': elevation,
  'ds:surface-images': surfaceImages,
  'ds:token-offsets': tokenOffsets,
  'ds:square-loading': squareLoading,
  'ds:animated-icons': animatedIcons,
  'arkhive:cards': arkhiveCards,
  'capture:bar': captureBarScenario,
  'interpret:targets': interpretTargetsScenario,
  'capture:uses': captureBarUses,
  'vis:charts': visCharts,
  'vis:library': visLibrary,
  'graph:library': graphLibrary,
  'ds:gradient-buttons': gradientButtons,
  'ds:crowded-square-row': crowdedSquareRow,
  'ds:tiers-turn': tiersTurn,
  'ds:pinned-page': pinnedPage(120),
  'ds:pinned-short': pinnedPage(20),
  'ds:pinned-empty': pinnedShortContent,
  'composer:compact': compactComposer,
  'composer:line': lineComposerScenario,
  'tree:rows': treeRowsScenario,
  'mention:card': mentionCard,
  'timeline:live-newest-bottom': timelineReading(false, 'newestBottom'),
  'timeline:live-newest-top': timelineReading(false, 'newestTop'),
  'timeline:start-newest-bottom': timelineReading(true, 'newestBottom'),
  'timeline:start-newest-top': timelineReading(true, 'newestTop'),
  'panel:sections': panelSections,
  'cards:collapse': collapsingCard,
  'ds:unshrinkable-box': unshrinkableBox,
  'ds:folding-section': foldingSection,
  'space:settings-rows': spaceSettingsRows,
  'space:people': spacePeople,
  'boards:landmark': () => boardsList(true),
  'boards:no-landmark': () => boardsList(false),
  'boards:create': boardsCreate,
};
