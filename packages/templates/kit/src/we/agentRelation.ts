import type { SchemaNode } from '@we/schema-shared';

import { MEMBERS } from './members.ts';

export interface AgentRelationPickerOptions {
  /** The record's entity: `WorkItem`. */
  entity: string;
  /** The expression that is the record, read for its `id` and for the relation: `item`. */
  record: string;
  /** The relation, declared `target: ''` (a bag of agent DIDs, as `WeNode.participants`): `owners`. */
  relation: string;
  /** What the control says it is for, as its name and tooltip: "Who has it". */
  title?: string;
}

/**
 * The people a record's agent relation can hold, as `DropdownMenu` entries: each human member once,
 * the viewer marked "(you)", the ticked ones those the relation holds.
 *
 * A bot (a profile with `kind: 'bot'`) is never offered. Somebody the relation holds who is no longer
 * a member, or a member whose profile has not arrived, is still listed, ticked, so the pick can take
 * them off again; a DID with no profile is
 * "Someone", never the DID. Members are listed once because `identity.memberDids` is one DID per
 * person.
 */
const agentRelationItems = (held: string): string => {
  const entry = (person: string, checked: string): string =>
    `{ type: 'toggle', id: ${person}.did, label: (${person}.name ? ${person}.name : 'Someone') + (${person}.did in identity.ownDids ? ' (you)' : ''), checked: ${checked}, avatar: { image: ${person}.avatar, hash: ${person}.did, tone: '' } }`;
  const members = `${MEMBERS}.filter(m, m.kind != 'bot').map(m, ${entry('m', `m.did in ${held}`)})`;
  const gone = `${held}.filter(d, !(d in ${MEMBERS}.map(m, m.did)) && find(identity.profiles, { did: d }).kind != 'bot').map(d, ${entry('(find(identity.profiles, { did: d }) ?? { did: d })', 'true')})`;
  return `sortBy(concat(${members}, ${gone}), 'label')`;
};

/**
 * Who a record has, picked from the space's members: a menu of the people, a tick for each one the
 * record's agent relation holds, and a press that writes the whole list back through `record.update`.
 *
 * The one control for any relation declared `target: ''`, so a bundle with an owner, a reviewer or a
 * participant relation places this and does not write the menu again. The press reports the tick
 * the entry had, so a ticked person is taken off the list and an unticked one added to it; DIDs the
 * relation holds that are not the one pressed (a bot, a member who left) stay.
 */
export function agentRelationPicker(options: AgentRelationPickerOptions): SchemaNode {
  const { entity, record, relation, title = 'Who has it' } = options;
  const held = `${record}.${relation}`;
  return {
    type: 'DropdownMenu',
    props: {
      triggerIcon: 'user-plus',
      triggerTitle: title,
      triggerVariant: 'ghost',
      size: 'xs',
      itemSize: 'sm',
      placement: 'bottom-end',
      searchable: true,
      searchPlaceholder: 'Find a member',
      items: { $: agentRelationItems(held) },
      onSelect: {
        $invoke: 'record.update',
        args: [
          entity,
          { $: `${record}.id` },
          { [relation]: { $: `arg.checked ? without(${held}, arg.id) : distinct(${held}, [arg.id])` } },
        ],
      },
    },
  };
}
