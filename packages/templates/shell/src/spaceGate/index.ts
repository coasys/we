/**
 * What WE draws at a space's address while the space cannot be drawn: one this person has not
 * joined, or a dataset another app made that is not a WE space yet.
 *
 * The host draws it in place of the space's routes, so no space template is mounted and nothing is
 * asked of a dataset that is not there or not WE's (`spaceGateFor` in `@we/schema-shared`). This is
 * the `core:spaceGate` slot's node: it places WE's two parts, one for each case, so a deployment or
 * an app that redraws the gate keeps the steps that do the work by placing the same parts.
 */
import type { SchemaNode } from '@we/schema-shared';

export { spaceGateInitialize } from './initialize.ts';
export { spaceGateJoin } from './join.ts';
export { spaceGateVouches } from './vouches.ts';

import { spaceGateVouches } from './vouches.ts';

const part = (id: string): SchemaNode => ({ type: '$part', props: { id } });

/** The part for whichever case stands at the address, as the host settled it (`spaceStore.spaceGate`). */
export const spaceGate: SchemaNode = {
  type: 'Column',
  props: { flex: '1', width: '100%', height: '100%', bg: 'page' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: "weApp.spaces.spaceGate == 'join'" },
        then: part('host.spaceGate.join'),
        else: {
          type: '$if',
          props: {
            condition: { $: "weApp.spaces.spaceGate == 'initialize'" },
            then: part('host.spaceGate.initialize'),
            else: {
              type: '$if',
              props: {
                condition: { $: "weApp.spaces.spaceGate == 'vouches'" },
                then: spaceGateVouches,
              },
            },
          },
        },
      },
    },
  ],
};
