import type { SchemaNode } from '@we/schema-shared';

const ITEMS = 'modules.capture.items';

/** How an item's status reads, in a word or two. */
const STATUS =
  "row.status == 'draft' ? 'Interrupted — kept as a draft' : row.status == 'queued' ? 'Waiting to send' : row.status == 'uploading' ? 'Sending' : row.status == 'landed' ? 'Sent' : row.status == 'failed' ? row.error : 'Recording'";

/**
 * The outbox: what this device has captured and not yet sent, and what was sent this session.
 *
 * A draft — a recording the page closed on — waits here for somebody to send it or let it go; a
 * failure waits with its reason and a way to try again. Everything else sends by itself.
 */
export const panel: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', p: '400' },
  children: [
    { type: 'we-text', props: { variant: 'heading-sm' }, children: ['Outbox'] },
    {
      type: '$if',
      props: {
        condition: { $: `!count(${ITEMS})` },
        then: {
          type: 'we-text',
          props: { color: 'text-faint' },
          children: ['Nothing waiting. What you record or attach shows here until it is sent.'],
        },
      },
    },
    {
      type: '$each',
      props: { items: { $: ITEMS }, as: 'row' },
      children: [{ type: '$part', props: { id: 'capture.item' } }],
    },
  ],
};

/** One outbox item, bound as `row`: its name, where it is, and what can be done with it. */
export const item: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', p: '300', bg: 'surface', r: 'surface', border: '1px solid border' },
  children: [
    {
      type: 'we-icon',
      props: {
        name: {
          $: "row.kind == 'voice' || row.kind == 'audio' ? 'microphone' : row.kind == 'photo' ? 'image' : row.kind == 'video' ? 'video-camera' : 'paperclip'",
        },
      },
    },
    {
      type: 'Column',
      props: { gap: 'tight', flex: '1', minWidth: '0' },
      children: [
        { type: 'we-text', props: { truncate: true }, children: [{ $: 'row.name' }] },
        { type: 'we-text', props: { size: 'sm', color: 'text-muted' }, children: [{ $: STATUS }] },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: "row.status == 'draft' || row.status == 'failed'" },
        then: {
          type: 'Row',
          props: { gap: 'related' },
          children: [
            {
              type: 'we-button',
              props: { size: 'sm', onClick: { $invoke: 'modules.capture.retry', args: [{ $: 'row.id' }] } },
              children: ['Send'],
            },
            {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'subtle',
                onClick: { $invoke: 'modules.capture.discard', args: [{ $: 'row.id' }] },
              },
              children: ['Discard'],
            },
          ],
        },
      },
    },
  ],
};
