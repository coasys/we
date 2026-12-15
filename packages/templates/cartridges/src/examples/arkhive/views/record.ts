/**
 * Putting something in: a new zome. The big sign fills as you speak — a sweep round the ring for
 * the current ninety seconds, a bead outside it for each one finished — and it is pressed to do what
 * it says: held to speak, tapped for a film, a photo or a file, as the kind in the address (`?kind=`)
 * says. The capture bar at the bottom takes the same, and words.
 * Its leading control is the Ask switch, which opens the terms an ask is put in on: what kinds of
 * answer, how long, and for how long it stays open.
 *
 * What is recorded lands first; you give it a name and keep it, and it is a draft — nothing goes
 * into the tale until you offer it, from its own page. Words are kept at once.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { CAPTURE_SUBMIT, FILES_SUBMIT, LANDED, landedCaptures } from '../capture.ts';
import { circumpunct } from '../marks.ts';
import { goTo, GUTTER, icon, MEASURE, pageTitle, pencil, textField } from '../ui.ts';
import { duration, WIDE_SURFACE } from '../zomes.ts';

const KIND = "(navigation.params.kind ?? 'voice')";
const MODE = `({ voice: 'voice', video: 'video', photo: 'photo', words: 'voice', file: 'photo' }[${KIND}] ?? 'voice')`;
const BAR_KINDS = `({ voice: ['text', 'voice', 'photo', 'video', 'file'], video: ['video', 'file'], photo: ['photo', 'file'], words: ['text', 'voice', 'photo', 'file'], file: ['file', 'photo', 'video'] }[${KIND}] ?? ['text', 'voice'])`;
/** What the sign takes when it is pressed. */
const PAD_KINDS = `({ video: ['video'], photo: ['photo'], words: ['voice'], file: ['file'] }[${KIND}] ?? ['voice', 'video'])`;
const PROMPT = `({ voice: 'Hold to speak · tap to film', video: 'Tap to film', photo: 'Tap to take a photo', words: 'Write it, then send', file: 'Pick one you already have' }[${KIND}] ?? 'Hold to speak')`;
const PLACEHOLDER = `local.ask ? 'Your question, or hold to speak' : 'Write, or hold to speak'`;

/** The ask's terms, as the zome's fields. */
const ASK_FIELDS =
  "local.ask ? merge({ ask: true }, local.askKind != 'any' ? { askKinds: [local.askKind] } : {}, local.askMs > 0 ? { askMaxMs: local.askMs } : {}, local.askOpen > 0 ? { askForMs: local.askOpen } : {}) : {}";
const TITLE = (fallback: string) => `trim(local.title ?? '') != '' ? trim(local.title) : ${fallback}`;

/** Each zome is opened on its own page once it is kept. */
const OPEN_IT = [{ $invoke: 'navigation.navigate', args: ['~/zome', { $: '{ query: { id: result.id ?? result } }' }] }];

/** One row of the ask sheet: a label, then chips of which one is chosen. */
const askRow = (label: string, key: string, options: Array<{ value: string | number; label: string }>): SchemaNode => ({
  type: 'Row',
  props: { gap: '200', ay: 'center', wrap: true, width: '100%' },
  children: [
    {
      type: 'we-text',
      props: { fontSize: '15px', fontWeight: '700', color: 'text-muted', width: '4.75rem' },
      children: [label],
    },
    ...options.map((o) => ({
      type: 'we-button',
      props: {
        variant: 'bare',
        onClick: { $setLocal: key, value: o.value },
        px: '16px',
        py: '8px',
        r: 'pill',
        border: '1.5px solid',
        borderColor: { $: `local.${key} == ${JSON.stringify(o.value)} ? 'text' : 'border-strong'` },
        bg: { $: `local.${key} == ${JSON.stringify(o.value)} ? 'text' : 'transparent'` },
        'aria-pressed': { $: `local.${key} == ${JSON.stringify(o.value)}` },
      },
      children: [
        {
          type: 'we-text',
          props: {
            tag: 'span',
            fontSize: '15px',
            fontWeight: '400',
            color: { $: `local.${key} == ${JSON.stringify(o.value)} ? 'surface' : 'text'` },
          },
          children: [o.label],
        },
      ],
    })),
  ],
});

const askSheet: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'local.ask' },
    then: {
      type: 'Column',
      props: { gap: '300', width: '100%', pt: '300' },
      children: [
        askRow('Answers', 'askKind', [
          { value: 'any', label: 'Any' },
          { value: 'words', label: 'Words' },
          { value: 'photo', label: 'Photo' },
          { value: 'voice', label: 'Voice' },
          { value: 'video', label: 'Video' },
        ]),
        askRow('Length', 'askMs', [
          { value: 90000, label: 'A moment, 90 s' },
          { value: 180000, label: '3 min' },
          { value: 0, label: 'No limit' },
        ]),
        askRow('Open', 'askOpen', [
          { value: 86400000, label: 'A day' },
          { value: 2419200000, label: 'Four weeks' },
          { value: 0, label: 'To the end of the tale' },
        ]),
      ],
    },
  },
};

/** The Ask switch, the bar's leading control: blue when on. */
const askSwitch: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    label: 'Ask for answers',
    'aria-pressed': { $: 'local.ask' },
    onClick: { $setLocal: 'ask', value: { $: '!local.ask' } },
    px: '16px',
    py: '10px',
    r: 'pill',
    bg: { $: "local.ask ? 'blue' : 'transparent'" },
  },
  children: [
    {
      type: 'we-text',
      props: { tag: 'span', fontSize: '18px', fontWeight: '800', color: { $: "local.ask ? 'white' : 'text-muted'" } },
      children: ['Ask'],
    },
  ],
};

/** What a recording says to the capture module, whether it is the sign or the bar that is pressed. */
const CAPTURES = {
  recording: { $: 'modules.capture.recording' },
  onVoiceStart: {
    $invoke: 'modules.capture.start',
    args: [{ $: `{ momentMs: 90000, submit: ${CAPTURE_SUBMIT} }` }],
  },
  onVoiceLock: { $invoke: 'modules.capture.lock' },
  onVoiceSend: { $invoke: 'modules.capture.send' },
  onVoiceCancel: { $invoke: 'modules.capture.cancel' },
  onFiles: { $invoke: 'modules.capture.attach', args: [{ $: 'event' }, { $: `{ submit: ${FILES_SUBMIT} }` }] },
};

const signMark: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${MODE} == 'video'` },
    then: circumpunct({ mode: 'video', sweep: 'modules.capture.lapProgress', laps: 'modules.capture.laps' }),
    else: {
      type: '$if',
      props: {
        condition: { $: `${MODE} == 'photo'` },
        then: circumpunct({ mode: 'photo' }),
        else: circumpunct({ mode: 'voice', sweep: 'modules.capture.lapProgress', laps: 'modules.capture.laps' }),
      },
    },
  },
};

const sign: SchemaNode = {
  type: 'Column',
  props: { width: 'min(52vw, 16rem)', alignSelf: 'center', py: '400' },
  children: [{ type: 'CapturePad', props: { kinds: { $: PAD_KINDS }, ...CAPTURES }, children: [signMark] }],
};

const status: SchemaNode = {
  type: 'Column',
  props: { gap: '200', ax: 'center', width: '100%' },
  children: [
    {
      type: 'we-text',
      props: { fontSize: '22px', textAlign: 'center' },
      children: [
        { $: `modules.capture.recording ? 'Recording · ' + ${duration('modules.capture.elapsedMs ?? 0')} : ${PROMPT}` },
      ],
    },
    {
      type: 'Row',
      props: { gap: '200', ay: 'center', ax: 'center' },
      children: [
        {
          type: 'we-checkbox',
          props: { disabled: true, checked: false, 'aria-label': 'Keep where I am (needs the device’s location)' },
        },
        icon('map-pin', { size: 'sm' }),
        { type: 'we-text', props: { fontSize: '17px' }, children: ['Keep where I am'] },
      ],
    },
    pencil(['When it’s kept, you give it a name.', { type: 'br' }, 'Nothing goes into the tale until you offer it.'], {
      fontSize: '19px',
      textAlign: 'center',
      lineHeight: '1.5',
    }),
  ],
};

/** What has landed, named and kept. */
const keep: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${LANDED}) > 0` },
    then: {
      type: 'Column',
      props: { gap: '300', width: '100%' },
      children: [
        textField('Its name', 'title', { placeholder: 'What happened?' }),
        landedCaptures({
          title: TITLE("'Untitled'"),
          extra: ASK_FIELDS,
          action: 'Keep it',
          then: OPEN_IT,
        }),
      ],
    },
  },
};

const bar: SchemaNode = {
  type: 'Column',
  props: {
    position: 'sticky',
    bottom: { $: `${WIDE_SURFACE} ? '24px' : '84px'` },
    zIndex: '30',
    width: '100%',
    gap: '200',
    bg: 'page',
    pt: '200',
  },
  children: [
    {
      type: 'CaptureBar',
      props: {
        label: 'New zome',
        kinds: { $: BAR_KINDS },
        placeholder: { $: PLACEHOLDER },
        momentMs: 90000,
        locked: { $: 'modules.capture.locked' },
        elapsedMs: { $: 'modules.capture.elapsedMs' },
        levels: { $: 'modules.capture.levels' },
        notice: { $: 'modules.capture.error' },
        onWords: {
          $invoke: 'record.create',
          args: [
            'Zome',
            {
              $: `merge({ title: ${TITLE("join(slice(split(event.text, ' '), 0, 8), ' ')")}, kind: 'words', written: event.text }, ${ASK_FIELDS})`,
            },
          ],
          onSuccess: [{ $invoke: 'workflows.start', args: ['Offer', { $: 'result.id ?? result' }] }, ...OPEN_IT],
        },
        ...CAPTURES,
      },
      children: [askSwitch],
    },
  ],
};

export const recordView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-record',
  meta: {
    name: 'Put something in',
    description: 'Record a voice, film, photograph or words — or bring one you already have — as a new zome',
    icon: 'microphone',
    role: 'view',
    segment: 'record',
    requires: {
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', 'view-state': '^0.3', workflows: '^0.3' },
      modules: ['capture'],
    },
  },
  type: 'Column',
  props: { width: '100%' },
  $localState: {
    title: { type: 'string', initial: '' },
    ask: { type: 'boolean', initial: false, syncParam: 'ask' },
    askKind: { type: 'string', initial: 'any' },
    askMs: { type: 'number', initial: 0 },
    askOpen: { type: 'number', initial: 2419200000 },
  },
  children: [
    {
      type: 'Column',
      props: {
        width: '100%',
        maxWidth: MEASURE,
        mx: 'auto',
        px: GUTTER,
        pt: '300',
        pb: '600',
        gap: '400',
        minHeight: 'calc(100vh - 10rem)',
      },
      children: [
        {
          type: 'we-button',
          props: { variant: 'bare', alignSelf: 'start', onClick: goTo('~/today') },
          children: [pencil(['‹ Today'], { fontWeight: '700', fontSize: '17px' })],
        },
        pageTitle(['New zome'], { fontSize: { $: `${WIDE_SURFACE} ? '56px' : '44px'` } }),
        sign,
        status,
        keep,
        { type: 'Column', props: { flex: '1 1 auto' } },
        askSheet,
        bar,
      ],
    },
  ],
};
