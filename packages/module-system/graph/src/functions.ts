/**
 * The functions the graph module lends to expressions, described here and answered by the host.
 *
 * Described here because they are the graph's vocabulary — how a canvas weighs voices, which spines
 * a tree can follow — and a template calling one names this module. Answered by the host, for the
 * reason `GraphView` is: what they read is the host's. A tree's spines are the relations the models
 * a space holds declare, merged by the same rule the host's graph binding merges them for the canvas,
 * and the spine's spelling is the one the host's record store reads when it arranges a tree. So the
 * host lends the implementations through `ModuleHost.functions` and this module hands them back as
 * its contribution, the same round trip as the component.
 */
import type { ModuleFunction, ModuleHost } from '@we/module-shared';

type Lent = ModuleHost['functions'];

/** Where the host lends no implementation, the function answers with the empty value of its kind. */
const lent = (functions: Lent, name: string, empty: () => unknown): ModuleFunction['fn'] => functions?.[name] ?? empty;

export function graphFunctions(functions: Lent): ModuleFunction[] {
  return [
    {
      name: 'graphVoices',
      options: [
        {
          name: 'summary',
          type: '{ type, voices }',
          doc: 'What a GraphView’s onSeedSummary reported: the canvas seed’s summary.',
        },
        {
          name: 'param',
          type: 'string',
          optional: true,
          doc: 'The weights as the address holds them, `did=50,did=0`.',
        },
        { name: 'profiles', type: 'Profile[]', doc: 'The members’ profiles.' },
        { name: 'me', type: 'string', optional: true, doc: 'The viewer’s DID.' },
      ],
      answers: '{ did, name, avatar, cards, mean, weight, share, mine, pretend }[]',
      doc: 'Whose reactions a weighted score was made from, as a list a reader turns voices up and down in, the busiest first. `weight` is how much the voice counts (0–100) and `share` its part of everybody’s say.',
      example:
        'graphVoices({ summary: local.voiceSummary, param: local.voices, profiles: identity.profiles, me: me.did })',
      fn: lent(functions, 'graphVoices', () => []),
    },
    {
      name: 'graphVoicesParam',
      options: [
        { name: 'param', type: 'string', optional: true, doc: 'The weights as the address holds them.' },
        { name: 'did', type: 'string', optional: true, doc: 'The voice to change.' },
        { name: 'weight', type: 'number', optional: true, doc: 'Its new weight, 0–100.' },
        {
          name: 'only',
          type: 'string',
          optional: true,
          doc: 'A DID to keep at full while every other voice is silenced.',
        },
        { name: 'voices', type: 'Voice[]', optional: true, doc: 'The listed voices, for `only`.' },
      ],
      answers: 'string',
      doc: 'The weights address form with one voice changed, or, with `only` and `voices`, every voice at nothing but that one. A voice back at full is left out, so putting everything back leaves a clean address.',
      example: 'graphVoicesParam({ param: local.voices, did: voice.did, weight: event.detail })',
      fn: lent(functions, 'graphVoicesParam', () => ''),
    },
    {
      name: 'graphTreeSpines',
      options: [
        { name: 'kinds', type: 'RelationshipType[]', doc: 'The space’s named connection kinds, from a query.' },
        { name: 'shapes', type: 'Shape[]', optional: true, doc: 'The models the space adopted.' },
        { name: 'foreign', type: 'Entity[]', optional: true, doc: 'The models of a foreign dataset.' },
      ],
      answers: '{ label, value, icon, group }[]',
      doc: 'The choices a tree-mode spine picker offers: the space’s named connection kinds, then every typed relation the models declare, grouped under "Model relations" and spelled rel:Class.prop, plus rel:* for all of them.',
      example:
        'graphTreeSpines({ kinds: local.relationshipKinds, shapes: weApp.recordTypes.spaceDefined, foreign: weApp.spaces.currentDatasetEntities })',
      fn: lent(functions, 'graphTreeSpines', () => []),
    },
    {
      name: 'graphTreeSpine',
      options: [{ name: 'value', type: 'string', doc: 'The picker’s value.' }],
      answers: '{ kind, value, selector, offSpine, relations }',
      doc: 'A tree spine as the tree reads it, from the picker’s value: its kind (any, relationship with id, or relation with class and prop for one, without for all), `selector` (the forest layout’s spine), `offSpine` (the `when` of a rule drawing the other lines faint; absent for any) and `relations` (whether the canvas seed should draw the models’ relations). The one reader of the spelling, so pass this rather than the value to anything that needs the spine.',
      example: 'graphTreeSpine({ value: local.spine }).selector',
      fn: lent(functions, 'graphTreeSpine', () => ({})),
    },
    {
      name: 'graphArrangeChildren',
      options: [
        { name: 'rows', type: 'OutlineRow[]', doc: 'What a GraphView’s onOutline reported, each row with its record.' },
        { name: 'root', type: 'string', doc: 'The card whose cards are arranged: the node id a card action reports.' },
        { name: 'x', type: 'number', doc: 'Where that card stands (a card action’s x).' },
        { name: 'y', type: 'number', doc: 'Where that card stands (a card action’s y).' },
        {
          name: 'sizes',
          type: 'Record<string, { width, height }>',
          optional: true,
          doc: 'The box each kind of card is drawn in, by kind, so the rows keep clear of one another. A row that carries its own `width` and `height` (a card resized, read by the outline’s `sizeFrom`) is kept clear of by those instead.',
        },
      ],
      answers: '{ node, nodeType, x, y }[]',
      doc: 'The cards under one card laid out as a tree below it, the card where it stands: a card listed under a second parent keeps the place its first listing gives it. Answers the placements `ops.core.placeCards` takes, none for the card itself.',
      example:
        'graphArrangeChildren({ rows: local.outlineRows, root: event.id, x: event.x, y: event.y, sizes: { Question: { width: 216, height: 108 } } })',
      fn: lent(functions, 'graphArrangeChildren', () => []),
    },
  ];
}
