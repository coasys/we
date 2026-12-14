/**
 * A zome: its card large on the left, held in view as the page scrolls, and on the right when it
 * happened (in ordinary time and in the tale's), what it is called, who made it and where it stands,
 * what is said in it, where it happened, a change to ask for, who keeps it and who it opens for.
 * The answer bar floats over the bottom; under it, what happened around the same time. On a phone,
 * one column, the card first.
 *
 * The zome is named by the address (`?id=`). An answer is a zome in this one's `responses`, made by
 * the bar: words straight away, a recording or a photo through the capture module. An ask's terms
 * say which of those the bar offers and how long a recording may be.
 */
import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

import { CAPTURE_SUBMIT, FILES_SUBMIT, landedCaptures } from '../capture.ts';
import { circumpunct, makerSeal, STANDING_WORDS } from '../marks.ts';
import { goTo, icon, MEASURE, page, pageTitle, pencil, pill, sectionHead, WIDE } from '../ui.ts';
import {
  askUntil,
  cardItem,
  duration,
  endLine,
  firstName,
  lengthWord,
  mine,
  shown,
  standingOf,
  when,
  WIDE_SURFACE,
  withValue,
  Z,
  zomeCard,
  ZOMES_QUERY,
} from '../zomes.ts';

const H = 'here';
const HERE = `${Z}.find(z, z.id == navigation.params.id)`;
const CAL = 'spaceSettings.currentSpace.calendars.mementer';
const IS_TELLER = 'local.tellers.exists(g, g.agent in identity.ownDids)';
const EDIT_STATE = (e: string) =>
  `(first((workflows.byRecord[${e}.id] ?? []).filter(c, c.workflow == 'Edit')).state ?? 'proposed')`;

/** The six zomes nearest in time to this one, in the tale, nearest first. */
const AROUND = `slice(sortBy(${Z}.filter(z, z.id != ${H}.id && ${shown('z')}).map(z, { z: z, d: abs(time(${when('z')}) - time(${when(H)})) }), 'd'), 0, 6).map(x, x.z)`;

/** A link in the when line, underlined. */
const link = (label: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick },
  children: [
    {
      type: 'we-text',
      props: { tag: 'span', fontSize: '17px', textDecoration: 'underline', color: 'text-muted' },
      children: [{ $: label }],
    },
  ],
});

const t = (children: unknown[], props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: { tag: 'span', fontSize: '17px', ...props },
  children: children as SchemaNode['children'],
});

/** `Sun, 13 Dec 2026, 21:26 · Game 7 › Festival Spin › Play 11, Move 15` */
const whenLine: SchemaNode = {
  type: 'Row',
  props: { gap: '100', wrap: true, ay: 'baseline' },
  children: [
    {
      type: 'we-timestamp',
      props: {
        value: { $: when(H) },
        locale: 'en-GB',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        fontSize: '17px',
      },
    },
    withValue(
      `calendarPlace({ calendar: ${CAL}, at: ${when(H)} })`,
      'cal',
      t(['·'], { color: 'text-muted' }),
      link('cal.units.game.name', goTo('~/game', '{ year: cal.units.game.index }')),
      t(['›'], { color: 'text-muted' }),
      link('cal.units.spin.name', goTo('~/spin', '{ game: cal.units.game.index, spin: cal.units.spin.index }')),
      t(['›'], { color: 'text-muted' }),
      t([{ $: "cal.units.play.name + ', ' + cal.units.move.name" }], { color: 'text-muted' }),
    ),
  ],
};

const STANDING_TONE = "{ draft: 'act', offered: 'wait', intale: 'done', returned: 'warn', gone: 'plain' }";

/** The seal, `maker · 0:02 · voice`, and where it stands. */
const byline: SchemaNode = {
  type: 'Row',
  props: { gap: '300', ay: 'center', wrap: true },
  children: [
    {
      type: 'Column',
      props: { width: '52px', flex: '0 0 auto' },
      children: [makerSeal(`${H}.author`, { labelled: true })],
    },
    pencil(
      [
        {
          $: `${firstName(`${H}.author`)} + ' · ' + ${lengthWord(H)} + (${H}.kind == 'words' || ${H}.kind == 'photo' ? '' : ' · ' + ${H}.kind)`,
        },
      ],
      {
        fontSize: '17px',
      },
    ),
    {
      type: 'we-text',
      props: {
        tag: 'span',
        fontSize: '13px',
        fontWeight: '700',
        lineHeight: '1',
        px: '10px',
        py: '6px',
        r: 'pill',
        bg: {
          $: `{ act: 'accent-soft', wait: 'blue-soft', done: 'surface-sunken', warn: 'danger-soft', plain: 'control-surface' }[${STANDING_TONE}[${standingOf(H)}]]`,
        },
      },
      children: [{ $: `${JSON.stringify(STANDING_WORDS)}[${standingOf(H)}]` }],
    },
  ],
};

const KIND_WORDS = "{ words: 'words', photo: 'a photo', voice: 'voice', video: 'video' }";

/** The ask's terms, on a blue rule: "You ask for an answer: voice · 90 s · until 10 January 2027." */
const askNote: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${H}.ask == true` },
    then: {
      type: 'Column',
      props: { px: '400', py: '300', bg: 'blue-soft', borderLeft: '4px solid blue-600', alignSelf: 'stretch' },
      children: [
        {
          type: 'we-text',
          props: { fontSize: '17px', lineHeight: '1.45' },
          children: [
            { type: 'strong', children: [{ $: `${mine(H)} ? 'You ask' : 'Asks you'` }] },
            {
              $: `' for an answer: ' + (count(${H}.askKinds ?? []) > 0 ? join(${H}.askKinds.map(k, ${KIND_WORDS}[k]), ' or ') : 'anything') + (${H}.askMaxMs ? ' · ' + round(${H}.askMaxMs / 1000) + ' s' : '') + (${askUntil(H)} != '' ? ' · until ' : '.')`,
            },
            {
              type: '$if',
              props: {
                condition: { $: `${askUntil(H)} != ''` },
                then: {
                  type: 'we-timestamp',
                  props: {
                    value: { $: askUntil(H) },
                    locale: 'en-GB',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                    display: 'inline',
                  },
                },
              },
            },
          ],
        },
      ],
    },
  },
};

/** A heading that folds what is under it. */
const fold = (
  title: string,
  open: string,
  children: SchemaNode[],
  props: Record<string, unknown> = {},
): SchemaNode => ({
  type: 'Column',
  props: { gap: '200' },
  children: [
    {
      type: 'we-button',
      props: { variant: 'bare', onClick: { $setLocal: open, value: { $: `!local.${open}` } }, alignSelf: 'start' },
      children: [
        {
          type: 'Row',
          props: { gap: '200', ay: 'center' },
          children: [
            t([{ $: `local.${open} ? '▼' : '▶'` }], { fontSize: '13px' }),
            t([title], { fontWeight: '700', ...props }),
          ],
        },
      ],
    },
    {
      type: '$if',
      props: { condition: { $: `local.${open}` }, then: { type: 'Column', props: { gap: '300' }, children } },
    },
  ],
});

const said = fold('What’s said', 'saidOpen', [
  t([{ $: `${H}.transcript ?? ${H}.description ?? ${H}.written ?? 'Nothing written down yet.'` }], {
    lineHeight: '1.5',
  }),
]);

/** Where: a street map with the spot, or the area it is somewhere in. */
const where: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${H}.latitude != null && ${H}.longitude != null` },
    then: {
      type: 'Column',
      props: { gap: '300', width: '100%' },
      children: [
        sectionHead(['Where']),
        {
          type: 'Column',
          props: { width: '100%', height: '210px', r: '8px', overflow: 'hidden', border: '1px solid border' },
          children: [
            {
              type: 'CesiumGlobe',
              props: {
                base: 'streets',
                controls: { zoom: true },
                view: {
                  $: `{ longitude: ${H}.longitude, latitude: ${H}.latitude, zoom: (${H}.placePrecision ?? 0) > 500 ? 13 : 15 }`,
                },
                planetLayers: [
                  {
                    factory: 'areasLayer',
                    id: 'zome-area',
                    options: {
                      data: { $: `(${H}.placePrecision ?? 0) > 0 ? [${H}] : []` },
                      radius: 'placePrecision',
                      style: [{ style: { color: 'accent', opacity: 0.18 } }],
                    },
                  },
                  {
                    factory: 'pointsLayer',
                    id: 'zome-spot',
                    options: {
                      data: { $: `[${H}]` },
                      latitude: 'latitude',
                      longitude: 'longitude',
                      style: [{ style: { color: 'accent', size: 14, borderColor: 'text' } }],
                    },
                  },
                ],
              },
            },
          ],
        },
        {
          type: 'Row',
          props: { gap: '100', wrap: true },
          children: [
            pencil(
              [
                {
                  $: `(${H}.placePrecision ?? 0) > 0 ? 'Somewhere within ' + ${H}.placePrecision + ' m of ' + (${H}.placeName ?? 'here') + '.' : 'Shown as the exact spot' + (${H}.placeName ? ', ' + ${H}.placeName : '') + '.'`,
                },
              ],
              { fontSize: '17px' },
            ),
            {
              type: 'we-button',
              props: { variant: 'bare', onClick: goTo('~/tale', `{ zome: ${H}.id }`) },
              children: [pencil(['See what else happened here'], { fontSize: '17px', textDecoration: 'underline' })],
            },
          ],
        },
      ],
    },
  },
};

const EDITABLE = [
  { value: 'title', label: 'Its name' },
  { value: 'description', label: 'What it says about itself' },
  { value: 'placeName', label: 'Where' },
];

/** Edit: a change asked for, as a ZomeEdit going through the Edit workflow. */
const edit: SchemaNode = {
  type: 'Column',
  props: { gap: '300', alignSelf: 'stretch', ax: 'start' },
  children: [
    {
      type: 'Row',
      children: [pill('Edit', { $setLocal: 'editing', value: { $: '!local.editing' } }, { icon: 'pencil-simple' })],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'local.editing' },
        then: {
          type: 'Column',
          props: { gap: '300', p: '400', border: '2px solid text', bg: 'surface' },
          children: [
            pencil(['Ask for a change. A teller takes it in, or sends it back.']),
            {
              type: 'we-select',
              props: {
                label: 'What to change',
                value: { $: 'local.editField' },
                options: EDITABLE,
                onChange: { $setLocal: 'editField', value: { $: 'event.value' } },
              },
            },
            pencil([{ $: `'It says: ' + (${H}[local.editField] ?? 'nothing yet')` }]),
            {
              type: 'we-input',
              props: {
                label: 'It should say',
                value: { $: 'local.editAfter' },
                onInput: { $setLocal: 'editAfter', value: { $: 'event.value' } },
              },
            },
            {
              type: 'we-input',
              props: {
                label: 'Why (optional)',
                value: { $: 'local.editNote' },
                onInput: { $setLocal: 'editNote', value: { $: 'event.value' } },
              },
            },
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                alignSelf: 'start',
                disabled: { $: "trim(local.editAfter ?? '') == ''" },
                onClick: {
                  $invoke: 'record.create',
                  args: [
                    'ZomeEdit',
                    {
                      $: `{ field: local.editField, before: '' + (${H}[local.editField] ?? ''), after: trim(local.editAfter), note: trim(local.editNote ?? ''), zome: ${H}.id }`,
                    },
                  ],
                  onSuccess: [
                    { $invoke: 'workflows.start', args: ['Edit', { $: 'result.id ?? result' }] },
                    { $setLocal: 'editing', value: false },
                    { $setLocal: 'editAfter', value: '' },
                    { $setLocal: 'editNote', value: '' },
                  ],
                },
              },
              children: ['Ask for the change'],
            },
          ],
        },
      },
    },
    {
      type: '$each',
      props: { items: { $: 'local.edits' }, as: 'e' },
      children: [
        pencil([
          {
            $: `({ proposed: 'Waiting for a teller: ', accepted: 'Taken in: ', returned: 'Sent back: ' }[${EDIT_STATE('e')}]) + e.field + ' → “' + e.after + '”'`,
          },
        ]),
      ],
    },
  ],
};

/** Who keeps it, and a way to keep it. */
const keepLine: SchemaNode = {
  type: 'Row',
  props: { gap: '300', ay: 'center', wrap: true },
  children: [
    pencil(
      [
        {
          $: `count(local.keeps) == 0 ? 'Nobody keeps it yet.' : 'Kept by ' + count(local.keeps) + (local.keeps.exists(k, k.author in identity.ownDids) ? ', you among them.' : '.')`,
        },
      ],
      { fontSize: '17px' },
    ),
    {
      type: '$if',
      props: {
        condition: { $: '!local.keeps.exists(k, k.author in identity.ownDids)' },
        then: {
          type: 'we-button',
          props: {
            variant: 'outline',
            size: 'sm',
            onClick: { $invoke: 'record.create', args: ['Keep', { $: `{ zome: ${H}.id }` }] },
          },
          children: ['Keep it'],
        },
      },
    },
  ],
};

/** Who it opens for: shown, not changed here — opening is the maker's, and never taken back. */
const openLine: SchemaNode = {
  type: 'Row',
  props: { gap: '200', ay: 'center' },
  children: [
    icon('users', { size: 'sm', color: 'text-muted' }),
    pencil(
      [
        {
          $: "count(local.openings) > 0 ? 'Opened to everyone: anybody with the link opens it.' : 'Everyone signed in opens it.'",
        },
      ],
      {
        fontSize: '17px',
      },
    ),
  ],
};

/** Take down, folded, for a teller or the maker. */
const takeDown: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `(${IS_TELLER} || ${mine(H)}) && ${standingOf(H)} == 'intale'` },
    then: fold(
      'Take down',
      'downOpen',
      [
        pencil(['It leaves the tale for everybody. Its answers stay.']),
        {
          type: 'we-button',
          props: {
            variant: 'outline',
            alignSelf: 'start',
            onClick: { $invoke: 'workflows.move', args: ['Offer', { $: `${H}.id` }, 'gone'] },
          },
          children: ['Take it down'],
        },
      ],
      { fontWeight: '500', color: 'text-muted' },
    ),
  },
};

const BAR_KINDS = "{ words: 'text', voice: 'voice', photo: 'photo', video: 'video' }";
const ANSWER_PARENT = `{ parent: { id: ${H}.id, relation: 'responses', entity: 'Zome' } }`;

/**
 * The answer bar. Words become a words zome at once. A recording or a photo lands as its block
 * first, and is put in as an answer from the line above the bar — a zome holding it by its relation.
 */
const answerBar: SchemaNode = {
  type: 'Row',
  props: {
    position: 'sticky',
    bottom: { $: `${WIDE_SURFACE} ? '24px' : '84px'` },
    zIndex: '30',
    width: '100%',
    ax: 'center',
    px: '200',
    pointerEvents: 'none',
  },
  children: [
    {
      type: 'Column',
      props: { width: '100%', maxWidth: '40rem', pointerEvents: 'auto', gap: '200' },
      children: [
        landedCaptures({
          parent: ANSWER_PARENT,
          title: `'An answer to ' + ${H}.title`,
          action: 'Put it in as an answer',
        }),
        {
          type: 'CaptureBar',
          props: {
            label: 'Answer',
            placeholder: {
              $: `${H}.ask && ${H}.askMaxMs ? 'Hold to speak, up to ' + ${duration(`${H}.askMaxMs`)} : 'Answer yourself, or hold to speak'`,
            },
            kinds: {
              $: `${H}.ask && count(${H}.askKinds ?? []) > 0 ? concat(['text'], ${H}.askKinds.map(k, ${BAR_KINDS}[k])).filter(k, k == 'text' ? 'words' in ${H}.askKinds : true) : ['text', 'voice', 'photo']`,
            },
            maxMs: { $: `${H}.ask ? ${H}.askMaxMs : null` },
            momentMs: 90000,
            recording: { $: 'modules.capture.recording' },
            locked: { $: 'modules.capture.locked' },
            elapsedMs: { $: 'modules.capture.elapsedMs' },
            levels: { $: 'modules.capture.levels' },
            notice: { $: 'modules.capture.error' },
            onWords: {
              $invoke: 'record.create',
              args: [
                'Zome',
                { $: "{ title: slice(event.text, 0, 60), kind: 'words', written: event.text }" },
                { $: ANSWER_PARENT },
              ],
              onSuccess: [{ $invoke: 'workflows.start', args: ['Offer', { $: 'result.id ?? result' }] }],
            },
            onVoiceStart: {
              $invoke: 'modules.capture.start',
              args: [{ $: `{ maxMs: ${H}.ask ? ${H}.askMaxMs : null, momentMs: 90000, submit: ${CAPTURE_SUBMIT} }` }],
            },
            onVoiceLock: { $invoke: 'modules.capture.lock' },
            onVoiceSend: { $invoke: 'modules.capture.send' },
            onVoiceCancel: { $invoke: 'modules.capture.cancel' },
            onFiles: {
              $invoke: 'modules.capture.attach',
              args: [{ $: 'event' }, { $: `{ submit: ${FILES_SUBMIT} }` }],
            },
          },
        },
      ],
    },
  ],
};

/** The voice player on the card: the sign, a play control and the tick scrubber. */
const voiceFace: SchemaNode = {
  type: 'Column',
  props: { position: 'absolute', top: '0', right: '0', bottom: '0', left: '0', ax: 'center', ay: 'center' },
  children: [
    circumpunct({ width: '42%' }),
    {
      type: 'Row',
      props: {
        position: 'absolute',
        left: '6cqw',
        right: '36cqw',
        bottom: '9cqw',
        gap: '4cqw',
        ay: 'center',
        zIndex: '2',
      },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            label: { $: "local.playing ? 'Stop' : 'Play'" },
            onClick: { $setLocal: 'playing', value: { $: '!local.playing' } },
            width: '12.5cqw',
            height: '12.5cqw',
            r: 'full',
            bg: 'blue-600',
            ax: 'center',
            ay: 'center',
            border: '2px solid text',
          },
          children: [icon('play', { weight: 'fill', color: 'white', name: { $: "local.playing ? 'stop' : 'play'" } })],
        },
        {
          type: 'Column',
          props: { flex: '1 1 0', gap: '1cqw', ax: 'center' },
          children: [
            {
              type: 'we-shape',
              props: {
                viewBox: '0 0 100 10',
                fit: 'stretch',
                width: '100%',
                height: '4cqw',
                marks: [
                  { d: 'M0 5H100', stroke: 'text', strokeWidth: 0.6, dash: '0.6 0.6' },
                  { d: 'M25 0V10M50 0V10M75 0V10M99.5 0V10', stroke: 'text', strokeWidth: 0.8 },
                ],
              },
            },
            pencil([{ $: `'0:00 / ' + ${duration(`${H}.durationMs ?? 0`)}` }], { fontSize: '2.6cqw' }),
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `local.playing && ${H}.voice.audioUrl` },
        then: { type: 'we-audio', props: { src: { $: `${H}.voice.audioUrl` }, autoplay: true } },
      },
    },
  ],
};

/** The large card's middle: the player, the film fitted, the photo whole, or the words. */
const bigFace: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${H}.kind == 'voice'` },
    then: voiceFace,
    else: {
      type: '$if',
      props: {
        condition: { $: `${H}.kind == 'video' && ${H}.film.url` },
        then: {
          type: 'Column',
          props: {
            position: 'absolute',
            top: '0',
            right: '0',
            bottom: '0',
            left: '0',
            ax: 'center',
            ay: 'center',
            bg: 'text',
          },
          children: [
            {
              type: 'we-video',
              props: {
                src: { $: `${H}.film.url` },
                poster: { $: `${H}.film.thumbnail` },
                controls: true,
                playsinline: true,
                fit: 'contain',
                width: '100%',
                height: '100%',
              },
            },
          ],
        },
        else: {
          type: '$if',
          props: {
            condition: { $: `${H}.kind == 'photo' && ${H}.photo.src` },
            then: {
              type: 'Column',
              props: {
                position: 'absolute',
                top: '0',
                right: '0',
                bottom: '0',
                left: '0',
                ax: 'center',
                ay: 'center',
                bg: 'surface-sunken',
              },
              children: [
                {
                  type: 'we-image',
                  props: {
                    src: { $: `${H}.photo.src` },
                    alt: { $: `${H}.photo.altText ?? ''` },
                    fit: 'contain',
                    width: '100%',
                    height: '100%',
                  },
                },
              ],
            },
            else: {
              type: 'Column',
              props: {
                position: 'absolute',
                top: '0',
                right: '0',
                bottom: '0',
                left: '0',
                pt: '14cqw',
                px: '10cqw',
                pb: '26cqw',
              },
              children: [
                t([{ $: `${H}.written ?? ${H}.title` }], { fontSize: '6.4cqw', fontWeight: '500', lineHeight: '1.34' }),
              ],
            },
          },
        },
      },
    },
  },
};

/** The card, as tall as the window allows on a laptop, held in view. */
const bigCard: SchemaNode = {
  type: 'Column',
  props: {
    width: '100%',
    maxWidth: { $: `${WIDE_SURFACE} ? 'calc((100vh - 9rem) / 1.4142)' : '100%'` },
    position: { $: `${WIDE_SURFACE} ? 'sticky' : 'relative'` },
    top: { $: `${WIDE_SURFACE} ? '1.5rem' : 'auto'` },
    alignSelf: 'start',
  },
  children: [zomeCard(H, { face: bigFace, depth: 3 })],
};

const words: SchemaNode = {
  type: 'Column',
  props: { gap: '500', minWidth: '0', ax: 'start' },
  children: [
    pageTitle([{ $: `${H}.title` }], { fontSize: { $: `${WIDE_SURFACE} ? '36px' : '32px'` }, lineHeight: '1.05' }),
    byline,
    askNote,
    pill('Find it on the tale', goTo('~/tale', `{ zome: ${H}.id }`)),
    said,
    where,
    edit,
    keepLine,
    openLine,
    takeDown,
  ],
};

const back: SchemaNode = {
  type: 'we-button',
  props: { variant: 'bare', onClick: goTo('~/tale'), alignSelf: 'start' },
  children: [pencil(['‹ The tale'], { fontWeight: '700' })],
};

const around: SchemaNode = {
  type: 'Column',
  props: { gap: '400', width: '100%', pt: '600' },
  children: [
    sectionHead(['Around the same time']),
    {
      type: 'Grid',
      props: {
        template: { $: `${WIDE_SURFACE} ? 'repeat(6, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))'` },
        gap: '500',
        ay: 'start',
        width: '100%',
      },
      children: [
        { type: '$each', props: { items: { $: AROUND }, as: 'near' }, children: [cardItem('near', { depth: 1 })] },
      ],
    },
    endLine({
      $: `count(${AROUND}) == 0 ? 'Nothing else happened near it yet.' : 'That’s what happened nearest to it. The rest is on the tale.'`,
    }),
  ],
};

const missing: SchemaNode = page(
  [
    pageTitle(['Not here']),
    pencil(['This zome is not in the tale, or not yours to see.'], { fontSize: '17px' }),
    pill('Back to the tale', goTo('~/tale')),
  ],
  MEASURE,
);

export const zomeView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-zome',
  meta: {
    name: 'A zome',
    description: 'One zome: its card, its words, its answers and what happened around the same time',
    icon: 'dot-outline',
    role: 'view',
    segment: 'zome',
    requires: {
      catalogs: { core: '^1' },
      functions: ['calendar'],
      modules: ['capture'],
      contracts: {
        navigation: '^0.5',
        'view-state': '^0.3',
        'space-settings': '^0.5',
        identity: '^0.5',
        workflows: '^0.3',
      },
    },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: {
    zomes: ZOMES_QUERY,
    keeps: {
      entity: 'Keep',
      where: { zome: { $: 'navigation.params.id' } },
      limit: 500,
      when: { $: 'navigation.params.id' },
    },
    openings: {
      entity: 'Opening',
      where: { zome: { $: 'navigation.params.id' } },
      limit: 5,
      when: { $: 'navigation.params.id' },
    },
    edits: {
      entity: 'ZomeEdit',
      where: { zome: { $: 'navigation.params.id' } },
      order: { createdAt: 'desc' },
      limit: 20,
      when: { $: 'navigation.params.id' },
    },
    tellers: { entity: 'RoleGrant', where: { role: 'teller' }, limit: 50 },
  },
  $localState: {
    playing: { type: 'boolean', initial: false },
    saidOpen: { type: 'boolean', initial: true },
    downOpen: { type: 'boolean', initial: false },
    editing: { type: 'boolean', initial: false },
    editField: { type: 'string', initial: 'title' },
    editAfter: { type: 'string', initial: '' },
    editNote: { type: 'string', initial: '' },
  },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `${HERE} && ${shown(HERE)}` },
        then: withValue(
          HERE,
          H,
          {
            type: 'Column',
            props: {
              width: '100%',
              maxWidth: WIDE,
              mx: 'auto',
              px: 'clamp(1.25rem, 5vw, 2.5rem)',
              pt: '300',
              pb: '600',
              gap: '500',
            },
            children: [
              {
                type: 'Grid',
                props: {
                  template: { $: `${WIDE_SURFACE} ? 'minmax(0, 1fr) minmax(0, 1.14fr)' : '1fr'` },
                  gap: { $: `${WIDE_SURFACE} ? '3.6rem' : '1.25rem'` },
                  ay: 'start',
                  width: '100%',
                },
                children: [
                  { type: '$if', props: { condition: { $: WIDE_SURFACE }, then: bigCard } },
                  {
                    type: 'Column',
                    props: { gap: '300', minWidth: '0' },
                    children: [
                      back,
                      whenLine,
                      { type: '$if', props: { condition: { $: `!${WIDE_SURFACE}` }, then: bigCard } },
                      words,
                    ],
                  },
                ],
              },
              around,
            ],
          },
          answerBar,
        ),
        else: { type: '$if', props: { condition: { $: `count(${Z}) > 0` }, then: missing } },
      },
    },
  ],
};
