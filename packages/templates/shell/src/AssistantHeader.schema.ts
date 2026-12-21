/**
 * The top of the space's assistant: the space's picture, name and what it is for on one side, with
 * a pencil to change them for those who may; who is here and the call on the other.
 *
 * The assistant's rather than the space template's, so that a new space's template can start with
 * nothing in it at all. The assistant carries the space's name and its people into the middle of the
 * screen while the space is new, and into its panel once the space has a layout of its own, so this
 * reads the same in both places.
 */
import type { SchemaNode } from '@we/schema-shared';
import { peopleRow, spaceFace, spaceFaceEdit } from '@we/template-kit';

/** A call is running in this space. */
const CALL_HERE = 'count(modules.call.liveCalls) > 0';

/**
 * Talk, now: join the call that is running here, or start one about the space. One button, since on
 * a space this new there is at most one conversation worth having.
 */
const callButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'modules.call' },
    then: {
      type: 'we-button',
      props: {
        size: 'sm',
        variant: { $: `${CALL_HERE} ? 'primary' : 'ghost'` },
        gap: 'related',
        onClick: {
          $if: {
            condition: { $: CALL_HERE },
            then: { $invoke: 'modules.call.joinCall', args: [{ $: 'first(modules.call.liveCalls).id' }] },
            // `''` is "about the space": a press with no args would hand `startCall` the click.
            else: { $invoke: 'modules.call.startCall', args: [''] },
          },
        },
      },
      children: [
        { type: 'we-icon', props: { name: 'phone', size: 'sm' } },
        { $: `${CALL_HERE} ? 'Join the call' : 'Start a call'` },
      ],
    },
  },
};

export const assistantHeader: SchemaNode = {
  type: 'Row',
  props: { ax: 'between', ay: 'center', gap: 'peers', width: '100%', minWidth: '0' },
  children: [
    {
      type: 'Row',
      props: { ay: 'center', gap: 'peers', flex: '1', minWidth: '0' },
      // A long description is cut short of the middle of a wide screen, not run across it.
      children: [...spaceFace({ grow: false, maxWidth: '28rem' }), spaceFaceEdit()],
    },
    {
      type: 'Row',
      props: { ay: 'center', gap: 'peers', flexShrink: '0' },
      children: [
        peopleRow({ items: { $: 'presence.onlineHere' }, dids: true, max: 5, noun: 'here', nounPlural: 'here' }),
        callButton,
      ],
    },
  ],
};
