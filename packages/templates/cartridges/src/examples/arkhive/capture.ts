/**
 * Putting a recording, a film or a photograph in: the capture module records it and lands it as its
 * block (an `AudioBlock`, `VideoBlock` or `ImageBlock`, on its own); the person then puts it in, and a
 * zome is made that holds the block by the relation for its kind. Two steps rather than one because a
 * capture lands as one record and a zome is the record around it: the module never decides what a
 * capture becomes, the template does, here.
 */
import type { SchemaNode } from '@we/schema-shared';

import { duration } from './zomes.ts';

/** A voice recording lands on its own, to be put in afterwards. */
export const CAPTURE_SUBMIT = '{ topLevel: true }';
/** Files from the bar: a film as a `VideoBlock`, so a zome's `film` can hold it. */
export const FILES_SUBMIT = "(event.kind == 'video' ? { entity: 'VideoBlock', topLevel: true } : { topLevel: true })";

const ZOME_KIND = "{ voice: 'voice', audio: 'voice', photo: 'photo', video: 'video' }";
const RELATION = "{ voice: 'voice', audio: 'voice', photo: 'photo', video: 'film' }";
const SAID = "{ voice: 'Your recording', audio: 'Your recording', photo: 'Your photo', video: 'Your film' }";

/** The zome for a landed capture `i`: its kind, the block by relation, and when and where it was taken. */
export const zomeFieldsFor = (i: string, title: string, extra = '{}') =>
  `merge(put({ title: ${title}, kind: ${ZOME_KIND}[${i}.kind], durationMs: ${i}.durationMs ?? 0 }, ${RELATION}[${i}.kind], ${i}.recordId), ${i}.takenAt ? { eventAt: ${i}.takenAt, eventAtAuto: true } : {}, ${i}.place ? { latitude: ${i}.place.lat, longitude: ${i}.place.lng, placeSource: 'recording' } : {}, ${extra})`;

/** The captures that have landed and are not yet in a zome. */
export const LANDED = `(modules.capture.items ?? []).filter(i, i.status == 'landed' && i.recordId && ${ZOME_KIND}[i.kind])`;

/**
 * A landed photograph, small, beside the words that say it is ready: what is kept should be seen
 * first. Read from the block it landed as, like any other picture, so it is drawn wherever the
 * space keeps its files. Nothing for a recording or a film.
 */
export const landedPicture = (i = 'landed'): SchemaNode => ({
  type: 'Column',
  $queries: {
    picture: {
      entity: 'ImageBlock',
      where: { id: { $: `${i}.recordId` } },
      limit: 1,
      when: { $: `${i}.kind == 'photo'` },
    },
  },
  props: { flexShrink: '0', display: { $: `${i}.kind == 'photo' ? 'flex' : 'none'` } },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: 'first(local.picture).src' },
        then: {
          type: 'we-image',
          props: {
            src: { $: 'first(local.picture).src' },
            alt: 'The photo to keep',
            fit: 'cover',
            width: '72px',
            height: '72px',
          },
        },
      },
    },
  ],
});

export interface LandedOptions {
  /** The create's options: `{ parent: … }` for an answer, `{}` for a zome of its own. */
  parent?: string;
  /** The new zome's title, an expression. */
  title: string;
  /** More fields, an expression answering an object. */
  extra?: string;
  /** The button's words. */
  action: string;
  /** What to do with the new zome's id (`result`) once it is made, after it is offered. */
  then?: unknown[];
}

/**
 * A line per landed capture — "Your recording, 0:12" — with the button that puts it in, and one
 * for anything still on its way or failed.
 */
export function landedCaptures(o: LandedOptions): SchemaNode {
  return {
    type: 'Column',
    props: { gap: '200', width: '100%' },
    children: [
      {
        type: '$each',
        props: { items: { $: LANDED }, as: 'landed' },
        children: [
          {
            type: 'Row',
            props: {
              gap: '300',
              ay: 'center',
              ax: 'between',
              px: '400',
              py: '200',
              bg: 'surface',
              border: '2px solid text',
              r: '600',
            },
            children: [
              landedPicture(),
              {
                type: 'we-text',
                props: { fontSize: '15px', fontWeight: '600', flex: '1' },
                children: [
                  { $: `${SAID}[landed.kind] + (landed.durationMs ? ', ' + ${duration('landed.durationMs')} : '')` },
                ],
              },
              {
                type: 'we-button',
                props: {
                  variant: 'solid',
                  size: 'sm',
                  onClick: {
                    $invoke: 'record.create',
                    args: [
                      'Zome',
                      { $: zomeFieldsFor('landed', o.title, o.extra) },
                      ...(o.parent ? [{ $: o.parent }] : []),
                    ],
                    onSuccess: [
                      { $invoke: 'workflows.start', args: ['Offer', { $: 'result.id ?? result' }] },
                      { $invoke: 'modules.capture.discard', args: [{ $: 'landed.id' }] },
                      ...(o.then ?? []),
                    ],
                  },
                },
                children: [o.action],
              },
            ],
          },
        ],
      },
      {
        type: '$each',
        props: {
          items: {
            $: "(modules.capture.items ?? []).filter(i, i.status == 'queued' || i.status == 'uploading' || i.status == 'failed')",
          },
          as: 'going',
        },
        children: [
          {
            type: 'Row',
            props: { gap: '300', ay: 'center', px: '400', py: '200', bg: 'surface', r: 'pill' },
            children: [
              {
                type: 'we-text',
                props: { fontSize: '15px', color: 'text-muted' },
                children: [
                  { $: "going.status == 'failed' ? 'Not sent: ' + (going.error ?? 'it failed') : 'Sending…'" },
                ],
              },
              {
                type: '$if',
                props: {
                  condition: { $: "going.status == 'failed'" },
                  then: {
                    type: 'we-button',
                    props: {
                      variant: 'outline',
                      size: 'sm',
                      onClick: { $invoke: 'modules.capture.retry', args: [{ $: 'going.id' }] },
                    },
                    children: ['Try again'],
                  },
                },
              },
            ],
          },
        ],
      },
    ],
  };
}
