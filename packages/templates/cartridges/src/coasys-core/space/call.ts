import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { kindGlyph } from '@we/template-kit';

import { liveDot } from '../../coasys/space/marks.ts';
import { CALLS } from '../../coasys/space/tree.ts';
import { INTERPRETATION_SUBJECT } from '../../coasys/space/views.ts';
import { SPACES_OVER } from '../home.ts';
import { coreKindLabel } from '../labels.ts';
import { clearRight, col, icon, iconButton, muted, panel, row, text } from '../parts.ts';

/**
 * Calls, in the two side panels of the space. Nothing here is a new kind of call: the tiles, the
 * controls, the transcript, the suggestions and what starts and ends a call are the call and
 * transcribe modules' own, placed in the Core space's slots.
 *
 * Three things can be on screen, told apart by two facts: whether this agent is in a call
 * (`modules.call.active`) and which call the address names (`call`, which is also what the
 * transcribe module's own panel reads as its subject, so both name the same conversation).
 *
 * - Before a call: the right panel lists the call running here (Join), Start a call, and the earlier
 *   ones with their counts (Open). It is opened from the bar's Call button (`right=call`).
 * - In a call, or reading one that is over: the left panel holds the header, the video strip, the
 *   transcript and the controls; the right panel the suggestions. The canvas stays between them.
 * - Just after leaving: the right panel is a short summary, and closing it leaves the canvas.
 */

/** The right panel is asked for from the bar. */
export const CALL_PANEL_OPEN = "navigation.params.right == 'call'";

/**
 * One thing on the right at a time: the call's panel, the space's settings and the card panel give way to
 * one another. Opening one clears the others' address params (the Call button, `openSettings` and the
 * canvas's select do); this is the half an address cannot clear: a call this agent is in keeps its
 * panel only while no card and no settings are open, and has it back when they close.
 */
const RIGHT_FREE = "!navigation.params.card && (navigation.params.settings ?? '') == ''";

/** This agent is in a call. */
const ACTIVE = 'modules.call.active';

/** A call is named in the address: one being read, or the one just left. */
const NAMED = '(navigation.params.call ? true : false)';

/**
 * The call in the address is the one this agent just left. `callSummary` holds that call's id, so a call that
 * comes into the address another way (a link, Back) shows as itself, not as a summary.
 */
const JUST_LEFT = "(local.callSummary != '' && local.callSummary == navigation.params.call)";

/** The summary shown just after leaving, until closed: closing takes the call out of the address. */
const SUMMARY = `${JUST_LEFT} && !(${ACTIVE})`;

/** The call on screen: the one named in the address, else the one this agent is in. */
const CALL_ID = 'navigation.params.call ? navigation.params.call : modules.call.callRecordId';

/** What the suggestions are about: the transcribe module's own reading of the same call. */
const SUBJECT = INTERPRETATION_SUBJECT;

const WAITING_LIST = `modules.transcribe.proposalsFor[${SUBJECT}]`;
const WAITING = `count(${WAITING_LIST})`;

/** Records the call's reading wrote that nobody is still being asked about. */
const WRITTEN = 'first(local.thisCall).extracted.filter(r, !(r.id in modules.transcribe.unconfirmedIds))';

/** Of those, the ones this window did not keep: added by the pass, or kept by another participant or window. */
export const BY_ITSELF = `${WRITTEN}.filter(r, !(r.id in modules.transcribe.keptIds))`;

/**
 * Of those, the ones this window kept, which the transcribe module lists once the accept was written. A press
 * on Keep is only a request: it may be refused, or open a confirmation about a tied decision that is then
 * cancelled, and neither writes the record. Counted off the call's own records, so a Keep that came to
 * nothing is not a kept card, one confirmed later is, and one kept in another call is not this call's.
 */
export const KEPT_BY_HAND = `${WRITTEN}.filter(r, r.id in modules.transcribe.keptIds)`;

/** The state the panels keep on this device while open. */
export const CALL_LOCALS = {
  callSummary: { type: 'string', initial: '' },
} as const;

/**
 * The address param that holds what the reader chose for the suggestions panel in the call this agent is
 * in: 'open' or 'shut'. An address param because the bar's Call button, which is the app's, sets it.
 * Leaving the call clears it, so it is not the next call's. Absent, the panel follows the width of the window.
 */
const SUGGEST = 'suggest';
const CHOICE = "(navigation.params.suggest ?? '')";

/** What leaving a call does: remember the call, so its summary and suggestions stay on screen. */
const LEAVE: SchemaProp = [
  { $setLocal: 'callSummary', value: { $: CALL_ID } },
  { $invoke: 'navigation.setParam', args: ['call', { $: CALL_ID }] },
  { $invoke: 'navigation.setParam', args: [SUGGEST, null] },
  { $invoke: 'modules.call.leave' },
];

/**
 * What closing the call's panels does: back to the canvas alone. The summary goes with the call's address.
 * A call this agent is in is not named by its address alone, so closing it says so: otherwise Suggestions
 * would stay on screen for as long as the call does.
 */
const CLOSE: SchemaProp = [
  {
    $if: { condition: { $: ACTIVE }, then: { $invoke: 'navigation.setParam', args: [SUGGEST, 'shut'] } },
  },
  { $invoke: 'navigation.setParam', args: ['call', null] },
  { $invoke: 'navigation.setParam', args: ['right', null] },
];

const openCall = (id: string): SchemaProp => [
  { $setLocal: 'callSummary', value: '' },
  { $invoke: 'navigation.setParam', args: ['call', { $: id }] },
];

const closeButton: SchemaNode = iconButton('x', 'Close', CLOSE);

/** The window is a phone's: the two side panels, each nearly its whole width, cannot both be on screen. */
const NARROW = 'weApp.layout.narrowWindow';

/**
 * Suggestions are wanted in the call this agent is in: what the reader chose for it, else where there is
 * room for them beside the call's panel. On a phone they are asked for (the Call button) and closed again.
 */
const SUGGEST_SHOWN = `(${CHOICE} == 'open' || (${CHOICE} != 'shut' && !${NARROW}))`;

/** The right panel is wanted: asked for from the bar, or a call that is being read or is running with room for it. */
export const RIGHT_WANTED = `(${CALL_PANEL_OPEN} || (${ACTIVE} ? ${SUGGEST_SHOWN} : ${NAMED}))`;

/** Nothing else has the left: the DNA panel and a placed view are named by `left`, and a record's page covers it. */
const LEFT_FREE = "(navigation.params.left ?? '') == '' && !navigation.templateSegments[0]";

const heading = (title: SchemaProp, ...after: SchemaNode[]): SchemaNode =>
  row(
    { gap: 'related', width: '100%' },
    text(title, { variant: 'heading', tag: 'h2' }),
    { type: 'Row', props: { flex: '1' } },
    ...after,
  );

const live = (id: string): string => `find(modules.call.liveCalls, { recordId: ${id} })`;

// ── The bar's button ────────────────────────────────────────────────────────

/** The bar's Call button: "Call", or "● Live" while a call runs in this space. Opens the right panel. */
export const callButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `navigation.segments[0] == 'space' && !${SPACES_OVER}` },
    then: {
      type: 'we-button',
      props: {
        variant: 'outline',
        label: { $: "count(modules.call.liveCalls) ? 'Call, live' : 'Call'" },
        pressed: { $: `${ACTIVE} ? (${RIGHT_WANTED} && ${RIGHT_FREE}) : (${CALL_PANEL_OPEN} || ${NAMED})` },
        onClick: {
          $if: {
            condition: { $: `!(${ACTIVE}) && !(${NAMED})` },
            then: [
              ...clearRight('call'),
              { $invoke: 'navigation.setParam', args: ['right', { $: `${CALL_PANEL_OPEN} ? null : 'call'` }] },
            ],
            else: {
              $if: {
                // In a call whose Suggestions are not showing — closed, or under a card or the settings, or not
                // asked for on a phone — the button brings them back; it closes them only while they are there.
                condition: { $: `${ACTIVE} && !(${RIGHT_WANTED} && ${RIGHT_FREE})` },
                then: [{ $invoke: 'navigation.setParam', args: [SUGGEST, 'open'] }, ...clearRight('call')],
                else: CLOSE,
              },
            },
          },
        },
      },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'count(modules.call.liveCalls)' },
            then: liveDot,
            else: icon('phone'),
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: '!weApp.layout.narrowWindow' },
            then: text({ $: "count(modules.call.liveCalls) ? 'Live' : 'Call'" }),
          },
        },
      ],
    },
  },
};

// ── Left: the call you are in ───────────────────────────────────────────────

/** Live, with how long it has run. */
const liveTag: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: live(CALL_ID) },
    then: {
      type: 'we-badge',
      props: { tone: 'success', size: 'sm' },
      children: [
        liveDot,
        'Live ',
        { type: 'we-timestamp', props: { value: { $: 'first(local.thisCall).createdAt' }, elapsed: true } },
      ],
    },
  },
};

const header: SchemaNode = col(
  { gap: 'related', width: '100%' },
  row(
    { gap: 'related', width: '100%' },
    text(
      { $: "first(local.thisCall).title ? first(local.thisCall).title : 'Call'" },
      {
        variant: 'heading',
        tag: 'h2',
        truncate: true,
        minWidth: '0',
      },
    ),
    { type: 'Row', props: { flex: '1' } },
    liveTag,
    {
      type: '$if',
      props: {
        condition: { $: ACTIVE },
        then: {
          type: 'we-button',
          props: { variant: 'outline', size: 'sm', onClick: LEAVE },
          children: ['Leave'],
        },
        else: closeButton,
      },
    },
  ),
  // Reading a call that is over, or one running that this agent is not in: the way in.
  {
    type: '$if',
    props: {
      condition: { $: `!(${ACTIVE}) && modules.call.canCall` },
      then: {
        type: 'we-button',
        props: {
          variant: 'soft',
          size: 'sm',
          onClick: { $invoke: 'modules.call.continueCall', args: [{ $: CALL_ID }] },
        },
        children: [icon('phone'), { $: `${live(CALL_ID)} ? 'Join' : 'Pick it back up'` }],
      },
    },
  },
);

/** The people in the call, as small tiles: the call module's own tile, one box each. */
const strip: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${ACTIVE} && count(modules.call.tiles)` },
    then: {
      type: 'Row',
      props: { gap: 'related', overflowX: 'auto', flexShrink: 0, py: '100' },
      children: [
        {
          type: '$each',
          props: { items: { $: 'modules.call.tiles' }, as: 'tile' },
          children: [
            {
              type: 'Column',
              props: {
                width: '104px',
                height: '78px',
                flexShrink: 0,
                overflow: 'hidden',
                r: 'surface',
                bg: 'surface-sunken',
                position: 'relative',
              },
              children: [{ type: '$part', props: { id: 'call.tile' } }],
            },
          ],
        },
      ],
    },
  },
};

/** The transcript: the transcribe module's own, scrolling as it is said. */
const transcript: SchemaNode = col(
  { gap: 'related', flex: '1', minHeight: '0' },
  text('Transcript', { variant: 'overline', color: 'text-muted' }),
  col(
    { flex: '1', minHeight: '0', overflowY: 'auto' },
    { type: '$part', props: { id: 'transcribe.transcriptFeed', subject: { $: CALL_ID } } },
  ),
);

/** One round control that flips, wearing the glyph of its state. */
const control = (
  on: string,
  off: string,
  enabled: string,
  action: string,
  tip: { on: string; off: string },
  words?: { on: string; off: string },
): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: { $: `${enabled} ? 'soft' : 'ghost'` },
    square: !words,
    label: { $: `${enabled} ? '${tip.on}' : '${tip.off}'` },
    onClick: { $invoke: action },
  },
  children: [
    { type: 'we-icon', props: { name: { $: `${enabled} ? '${on}' : '${off}'` } } },
    ...(words ? [{ $: `${enabled} ? '${words.on}' : '${words.off}'` } as unknown as SchemaNode] : []),
  ],
});

/** Mic, camera, share and transcription: the call's own switches. */
const controls: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: ACTIVE },
    then: row(
      { gap: 'related', ax: 'center', width: '100%', pt: 'item', borderTop: '1px solid border' },
      control('microphone', 'microphone-slash', 'modules.call.media.audioEnabled', 'modules.call.toggleAudio', {
        on: 'Mute',
        off: 'Unmute',
      }),
      control('video-camera', 'video-camera-slash', 'modules.call.media.videoEnabled', 'modules.call.toggleVideo', {
        on: 'Turn camera off',
        off: 'Turn camera on',
      }),
      control(
        'monitor-arrow-up',
        'monitor-arrow-up',
        'modules.call.media.screenShareEnabled',
        'modules.call.toggleScreenShare',
        { on: 'Stop sharing', off: 'Share your screen' },
      ),
      {
        type: '$if',
        props: {
          condition: { $: 'modules.transcribe.recordingCall.available' },
          then: control(
            'waveform',
            'waveform',
            'modules.transcribe.recordingCall.enabled',
            'modules.transcribe.toggle',
            {
              on: 'Stop transcribing',
              off: 'Transcribe this call',
            },
            { on: 'Transcription on', off: 'Transcription off' },
          ),
        },
      },
    ),
  },
};

const LEFT_ON = `${ACTIVE} || (${NAMED} && !${JUST_LEFT})`;

/**
 * The call's own panel has the left: nothing else is there, and on a phone Suggestions are not over it.
 * Otherwise the call is reached by its dock (`callDock`), so Leave and the controls are never covered.
 */
export const LEFT_SHOWN = `(${LEFT_ON}) && ${LEFT_FREE} && !(${ACTIVE} && ${NARROW} && ${RIGHT_WANTED} && ${RIGHT_FREE})`;

/** The left panel: the header, the faces, the transcript and the controls. */
export const callLeft: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: LEFT_SHOWN },
    then: {
      ...panel('left', header, strip, transcript, controls),
      $queries: {
        thisCall: { entity: 'CollectionBlock', where: { id: { $: CALL_ID } }, limit: 1, when: { $: CALL_ID } },
      },
    },
  },
};

/**
 * The call's controls on their own, over whatever covers its panel: the DNA panel or a placed view on the
 * left, a record's page over the canvas, or Suggestions across a phone. Drawn above the page slot and the
 * placed view's page, so a call this agent is in can always be left or muted.
 */
const dock = (
  condition: string,
  position: 'absolute' | 'fixed',
  zIndex: SchemaProp,
  leave: SchemaProp,
): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: condition },
    then: {
      type: 'Column',
      props: {
        position,
        bottom: '12px',
        left: '12px',
        zIndex,
        bg: 'surface',
        border: '1px solid border',
        r: 'surface',
        shadow: 'lg',
        p: '300',
        gap: 'related',
        styles: { width: 'min(400px, calc(100% - 24px))' },
      },
      children: [
        row(
          { gap: 'related', width: '100%' },
          liveDot,
          text(
            { $: "first(local.thisCall).title ? first(local.thisCall).title : 'Call'" },
            { fontWeight: 'semibold', truncate: true, minWidth: '0' },
          ),
          { type: 'Row', props: { flex: '1' } },
          { type: 'we-button', props: { variant: 'outline', size: 'sm', onClick: leave }, children: ['Leave'] },
        ),
        controls,
      ],
      $queries: {
        thisCall: { entity: 'CollectionBlock', where: { id: { $: CALL_ID } }, limit: 1, when: { $: CALL_ID } },
      },
    },
  },
});

/**
 * Where the dock shows over the canvas: the call is not in its own panel. The space cannot read whether the holarchy
 * is over it (that is the app's `shell.holarchy`); the picture covers this dock, and the one over it takes its place.
 */
export const DOCK_SHOWN = `${ACTIVE} && !(${LEFT_SHOWN})`;

/** Where the dock shows over the holarchy: the picture covers the space and the bar's Call button with it. */
export const DOCK_OVER_SPACES = `${ACTIVE} && ${SPACES_OVER}`;

export const callDock: SchemaNode = dock(DOCK_SHOWN, 'absolute', 9, LEAVE);

/**
 * The same dock over the holarchy (`SPACES_OVER`), which is drawn above the space at the bar's layer. Mounted by
 * the app beside the holarchy, above it, so a call this agent is in can be left or muted while the picture is up.
 */
export const callDockOverSpaces: SchemaNode = dock(DOCK_OVER_SPACES, 'fixed', 'modal', [
  // No summary to remember: the app holds no `callSummary`, and the person is on the picture, not the space.
  { $invoke: 'navigation.setParam', args: [SUGGEST, null] },
  { $invoke: 'modules.call.leave' },
]);

// ── Right: suggestions, summary, or the list of calls ───────────────────────

/** One interpretation overlay: its subject class, what it says, when it was heard, and Keep or Skip. */
const suggestion: SchemaNode = col(
  { gap: 'related', p: '300', r: 'surface', border: '1px dashed border' },
  row(
    { gap: 'tight' },
    icon('circle', { weight: 'fill', size: 'xs', color: { $: kindGlyph('proposal.entity') } }),
    text(
      { $: coreKindLabel('proposal.entity') },
      { variant: 'overline', fontWeight: 'semibold', color: { $: kindGlyph('proposal.entity') } },
    ),
  ),
  // What it says: the identifying field first, as the transcribe module lists a suggestion's values.
  text({ $: 'first(proposal.fields).value ?? proposal.summary' }, { fontWeight: 'semibold' }),
  // The rest of what it holds, quietly, and when it was heard.
  row(
    { gap: 'tight', wrap: true },
    {
      type: '$each',
      props: { items: { $: 'proposal.fields.filter(f, f.name != first(proposal.fields).name)' }, as: 'more' },
      children: [muted({ $: "more.label + ': ' + more.value" }, { variant: 'footnote' })],
    },
    // "Heard" alone when nothing comes before it: no stray leading separator. The proposal carries no
    // speaker or time of the line it came from (`ProposalView` has only `seenAt`, when it was first read),
    // so "From <name> at <time>" cannot be said yet.
    muted({ $: "count(proposal.fields) > 1 ? '· Heard' : 'Heard'" }, { variant: 'footnote' }),
    {
      type: 'we-timestamp',
      props: { value: { $: 'proposal.seenAt' }, relative: true, color: 'text-muted', fontSize: '100' },
    },
  ),
  row(
    { gap: 'related' },
    {
      type: 'we-button',
      props: {
        size: 'sm',
        variant: 'solid',
        onClick: { $invoke: 'modules.transcribe.acceptProposal', args: [{ $: 'proposal.id' }] },
      },
      children: ['Keep'],
    },
    {
      type: 'we-button',
      props: {
        size: 'sm',
        variant: 'ghost',
        onClick: { $invoke: 'modules.transcribe.rejectProposal', args: [{ $: 'proposal.id' }] },
      },
      children: ['Skip'],
    },
  ),
);

/** What the pass added without asking, as one quiet line. */
const byItself: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${BY_ITSELF})` },
    then: muted(
      { $: `'Added: ' + count(${BY_ITSELF}) + plural(count(${BY_ITSELF}), ' card', ' cards')` },
      { variant: 'footnote' },
    ),
  },
};

/** The right panel in a call: what the conversation suggested, and what waits on you. */
const suggestions: SchemaNode = {
  ...panel(
    'right',
    heading(
      'Suggestions',
      {
        type: '$if',
        props: {
          condition: { $: 'modules.transcribe.passRunning' },
          then: { type: 'we-animated-icon', props: { name: 'spinner' } },
        },
      },
      {
        type: '$if',
        props: {
          condition: { $: WAITING },
          then: {
            type: 'we-badge',
            props: { tone: 'accent', variant: 'solid', size: 'sm' },
            children: [{ $: `${WAITING} + ' waiting'` }],
          },
        },
      },
      // In a call it is the Call button that closes this, as it opens it — and on a phone, where Suggestions
      // cover the call's own panel, here too, so the way back to the controls is on the panel in the way.
      { type: '$if', props: { condition: { $: `!(${ACTIVE}) || ${NARROW}` }, then: closeButton } },
    ),
    {
      type: '$if',
      props: {
        condition: { $: WAITING },
        then: col(
          { gap: 'peers' },
          { type: '$each', props: { items: { $: WAITING_LIST }, as: 'proposal' }, children: [suggestion] },
        ),
        else: muted('Nothing waiting. What the conversation suggests will show up here, to keep or skip.'),
      },
    },
    byItself,
  ),
  $queries: {
    thisCall: {
      entity: 'CollectionBlock',
      where: { id: { $: CALL_ID } },
      limit: 1,
      include: { extracted: true },
      when: { $: CALL_ID },
    },
  },
};

/** After leaving: what was kept and what still waits. */
const summary: SchemaNode = {
  ...panel(
    'right',
    heading('Call ended', closeButton),
    col(
      { gap: 'peers' },
      row(
        { gap: 'related' },
        icon('check-circle', { color: 'success' }),
        text({ $: `count(${KEPT_BY_HAND}) + ' kept'` }),
      ),
      row(
        { gap: 'related' },
        icon('hourglass-medium', { color: 'text-muted' }),
        text({ $: `${WAITING} + ' still waiting'` }),
      ),
      {
        type: '$if',
        props: {
          condition: { $: `count(${BY_ITSELF})` },
          then: muted({ $: `'Added: ' + count(${BY_ITSELF})` }, { variant: 'footnote' }),
        },
      },
    ),
    row(
      { gap: 'related', mt: 'auto' },
      {
        type: '$if',
        props: {
          condition: { $: WAITING },
          then: {
            type: 'we-button',
            props: { variant: 'solid', onClick: { $setLocal: 'callSummary', value: '' } },
            children: ['Review suggestions'],
          },
        },
      },
      { type: 'we-button', props: { variant: 'outline', onClick: CLOSE }, children: ['Close'] },
    ),
  ),
  $queries: suggestions.$queries!,
};

/** One earlier call: its name and when, how many cards it gave and how many wait, and Open or Join. */
const earlier: SchemaNode = col(
  { gap: 'related', p: '300', r: 'surface', bg: 'surface-sunken' },
  row(
    { gap: 'related', width: '100%' },
    text({ $: "call.title ? call.title : 'Call'" }, { fontWeight: 'semibold', truncate: true, minWidth: '0' }),
    { type: 'Row', props: { flex: '1' } },
    {
      type: 'we-timestamp',
      props: { value: { $: 'call.createdAt' }, relative: true, color: 'text-faint', fontSize: '100' },
    },
  ),
  row(
    { gap: 'related', width: '100%' },
    muted(
      {
        $: `count(call.extracted.filter(r, !(r.id in modules.transcribe.unconfirmedIds))) + ' kept · ' + count(modules.transcribe.proposalsFor[call.id]) + ' waiting'`,
      },
      { variant: 'footnote' },
    ),
    { type: 'Row', props: { flex: '1' } },
    {
      type: 'we-button',
      props: { size: 'sm', variant: 'outline', onClick: openCall('call.id') },
      children: ['Open'],
    },
  ),
);

/** The call running here, to join. */
const running: SchemaNode = {
  type: '$each',
  props: { items: { $: 'modules.call.liveCalls' }, as: 'running' },
  children: [
    col(
      { gap: 'related', p: '300', r: 'surface', bg: 'surface-sunken' },
      row({ gap: 'related' }, liveDot, text('Live now', { fontWeight: 'semibold', color: 'success' })),
      row(
        { gap: 'related', width: '100%' },
        text({ $: "running.label ? running.label : 'Call'" }, { truncate: true, minWidth: '0' }),
        muted({ $: "running.count + plural(running.count, ' person', ' people')" }, { variant: 'footnote' }),
        { type: 'Row', props: { flex: '1' } },
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'solid',
            onClick: { $invoke: 'modules.call.continueCall', args: [{ $: 'running.recordId' }] },
          },
          children: ['Join'],
        },
      ),
    ),
  ],
};

/** The right panel before a call: start one, join the one running, or open an earlier one. */
const list: SchemaNode = {
  ...panel(
    'right',
    heading('Calls', closeButton),
    {
      type: '$if',
      props: {
        condition: { $: 'modules.call.canCall && !count(modules.call.liveCalls)' },
        then: {
          type: 'we-button',
          props: { variant: 'solid', onClick: { $invoke: 'modules.call.startCall' } },
          children: [icon('phone'), 'Start a call'],
        },
      },
    },
    running,
    col({ gap: 'related' }, text('Earlier', { variant: 'overline', color: 'text-muted' }), {
      type: '$if',
      props: {
        condition: { $: 'count(local.calls)' },
        then: col(
          { gap: 'related' },
          { type: '$each', props: { items: { $: 'local.calls' }, as: 'call' }, children: [earlier] },
        ),
        else: muted('No earlier calls. Start one and what is said is written down here.'),
      },
    }),
  ),
  $queries: { calls: { ...CALLS, limit: 8, include: { extracted: true }, when: { $: CALL_PANEL_OPEN } } },
};

/** The right panel: suggestions in a call, the summary after one, else the calls here. */
export const callRight: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${RIGHT_WANTED} && ${RIGHT_FREE}` },
    then: {
      type: '$if',
      props: {
        condition: { $: SUMMARY },
        then: summary,
        else: {
          type: '$if',
          props: { condition: { $: `${ACTIVE} || ${NAMED}` }, then: suggestions, else: list },
        },
      },
    },
  },
};
