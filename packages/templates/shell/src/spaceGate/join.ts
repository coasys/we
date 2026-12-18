import type { SchemaNode } from '@we/schema-shared';
import { expr } from '@we/schema-shared';
import { gatePrompt } from '@we/template-kit';

// The join prompt body differs depending on whether this is the WE global discovery space
// or just a regular shared space the user hasn't joined yet.
const isGlobalSpace = { $: 'navigation.segments[1] == weApp.spaces.globalSpaceId' };

// Whether the join running right now is this route's. The store holds the id rather than a flag,
// so this is also what stops a join started elsewhere from spinning the button here.
const joiningThisSpace = { $: 'weApp.spaces.joiningSpace == navigation.segments[1]' };

/**
 * The join control, and the two things a join needs to be able to say.
 *
 * Joining a shared space is not a quick call. The backend has to fetch the space and install its
 * sync language before the thing exists anywhere, which on a first join runs past the transport's
 * own patience — so the button holds its loading state for as long as the *store* is still working,
 * not for as long as one network call lasts, and says so once that stops looking instant. A failure
 * is stated in place: this is a dead end, and a toast someone can miss would leave them looking at
 * a button that had quietly gone back to resting, having apparently done nothing at all.
 *
 * `joining` used to be `$localState` on the button. It could not be anything better while the store
 * swallowed the failure and resolved, which made every outcome look identical from out here.
 */
function joinControls(label: string): SchemaNode[] {
  return [
    {
      type: 'we-button',
      props: {
        text: label,
        variant: 'solid',
        loading: joiningThisSpace,
        disabled: joiningThisSpace,
        onClick: { $invoke: 'navigation.joinSpace', args: [{ $: 'navigation.segments[1]' }] },
      },
    },
    {
      type: '$if',
      props: {
        condition: expr`${joiningThisSpace} && weApp.spaces.joinSlow`,
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint', textAlign: 'center', maxWidth: '400px' },
          children: ['Still joining. A first join has to fetch and install the space, which can take a minute.'],
        },
      },
    },
    {
      type: '$if',
      props: {
        // The failure has to be *this* space's, not merely the most recent one anywhere.
        condition: { $: 'weApp.spaces.joinError.spaceId == navigation.segments[1]' },
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'danger-text', textAlign: 'center', maxWidth: '400px' },
          children: [{ $: 'weApp.spaces.joinError.message' }],
        },
      },
    },
  ];
}

const globalSpaceJoinPrompt: SchemaNode = gatePrompt({
  icon: 'globe-hemisphere-west',
  iconGradient: 'accent',
  title: 'Join the global discovery space',
  body: "This is the WE network's global discovery space — find communities and people from across the network. Join to explore spaces on the globe and connect with others.",
  children: joinControls('Join'),
});

const regularSpaceJoinPrompt: SchemaNode = gatePrompt({
  icon: 'lock',
  iconGradient: 'accent',
  title: 'Join this Space',
  body: "You haven't joined this space yet. Click below to connect and start collaborating.",
  children: joinControls('Join Space'),
});

/**
 * WE's part for a space this person has not joined — `host.spaceGate.join`. A seed without a global
 * space only changes which prompt the global one would get: `globalSpaceId` is null then, so no
 * route matches it and every unjoined space is offered the ordinary join.
 *
 * Drawn by the host with its own grants, so the press on its button is WE's own and joins with no
 * further question: the person asked, on WE's screen.
 */
export const spaceGateJoin: SchemaNode = {
  type: '$if',
  props: {
    condition: isGlobalSpace,
    then: globalSpaceJoinPrompt,
    else: regularSpaceJoinPrompt,
  },
};
