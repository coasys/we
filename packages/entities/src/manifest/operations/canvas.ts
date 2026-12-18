import type { OperationDefinition, OperationParam, OperationStep } from '@we/backend-shared';

import { callSegment } from '../../operations/ids';
import { RELATIONS_PARAM, relationSteps } from './records';

/*
  The writes behind a canvas: where a card sits and how it looks (a Placement under the canvas), how
  a connection is drawn there (an EdgeRoute under the canvas), the connections themselves, and how a
  kind of record is coloured on a canvas or across the space (a TypeStyle).

  Which of several placements a canvas draws is decided here, by the rule the canvas's reader uses;
  a connection's key from the ends' titles the template passes. What stays with the host: a tree's
  ranks and its cycle check (pure kernels, in the graph module's function catalog) and replaying an
  undo. Placements are leaves, so the operations that make and take them away can be undone.
*/

const canvasChild = (id: string) => ({ id: { $: id }, relation: 'children', entity: 'CollectionBlock' });

/** A canvas's own children: where its placements, routes and styles are. */
const ON_CANVAS = { anchor: 'CollectionBlock', via: 'children', anchorId: { $: 'canvas' } };

/*
  What a canvas's style for a kind holds for "no colour of its own". An empty string cannot be
  stored, so a colour once given could never be taken away; the canvas drops this value as it drops
  an empty one (`PLACEMENT_UNSET` in the graph expanders, which must say the same).
*/
const PLACEMENT_UNSET_VALUE = 'we:unset';
const UNSET_IF_EMPTY = `color != '' ? color : '${PLACEMENT_UNSET_VALUE}'`;

/** Every field a placement says about its card, which taking it off keeps for an undo. */
const PLACEMENT_FIELDS = [
  'node',
  'nodeType',
  'x',
  'y',
  'width',
  'height',
  'contentScale',
  'rotation',
  'z',
  'color',
  'cardShape',
  'rank',
];

/**
 * The placement a canvas draws, of `rows` (one card's): a width-less row, written latest, the highest
 * id among equals, a row saying nothing about when it was written last. `sortBy` is stable and puts
 * a missing value last either way, so the second sort keeps the first's order among equal stamps.
 */
export const drawnPlacement = (rows: string) =>
  `first(sortBy(sortBy(${rows}.filter(p, (p.tier ?? '') == ''), 'id', 'desc'), 'updatedAt', 'desc'))`;

/** Delete every other width-less placement of the card beside the one drawn, as a checked duplicate. */
const healDuplicates = (rows: string): OperationStep => ({
  forEach: {
    in: { $: `${rows}.filter(p, (p.tier ?? '') == '' && p.id != ${drawnPlacement(rows)}.id)` },
    as: 'duplicate',
    steps: [
      {
        delete: {
          entity: 'Placement',
          id: { $: 'duplicate.id' },
          duplicateOf: { $: `${drawnPlacement(rows)}.id` },
          same: ['node'],
          under: ON_CANVAS,
        },
      },
    ],
  },
});

/**
 * Where `composeCard` calls `core.createPost` — its first step — as the path a block id derives
 * under (see `postBlockId`). Keep the two together.
 */
export const COMPOSE_CARD_POST: readonly string[] = ['0', callSegment('core.createPost')];

/**
 * A connection's dedup key from both ends' titles, which the caller passes, and its label (`label`
 * read where the expression says): "source → target", and ": label" when there is one. The
 * `connectionKey` kernel's rule, which the extraction hint asks a model to write too.
 */
const KEY = (label: string) =>
  `trim(sourceTitle ?? '') + ' → ' + trim(targetTitle ?? '') + (trim(${label} ?? '') != '' ? ': ' + trim(${label}) : '')`;

/** Whether the caller passed both ends' titles, without which no key is written. */
const HAS_TITLES = "trim(sourceTitle ?? '') != '' && trim(targetTitle ?? '') != ''";

const CONNECTION: OperationParam = { type: 'string', required: true, description: 'The Relationship.' };

/** Whether a colouring takes the colour away rather than giving one. */
const CLEARS_COLOR = "trim(color ?? '') == ''";

/** A kind's styles that say how the kind is laid out, beyond its colour. */
const LAID_OUT = "styles.filter(s, (s.display ?? '') != '' || (s.controls ?? '') != '' || (s.authoring ?? '') != '')";

export const CANVAS_OPERATIONS: Record<string, OperationDefinition> = {
  /*
    A card composed on a canvas: a post (`core.createPost`, called) made wherever the canvas's
    content lives, and where it sits on the canvas, in one write — so the canvas never sees a card
    that exists and is nowhere. The host plans the post as for any other (`planPost`, with
    `COMPOSE_CARD_POST` as where its blocks' ids derive).
  */
  composeCard: {
    description:
      'Compose a card onto a canvas: the post, kept wherever the canvas’s content lives, and its placement on the canvas where a point is given.',
    params: {
      root: { type: 'object', required: true, description: 'The post’s own fields, as core.createPost takes them.' },
      blocks: { type: 'list', required: true, description: 'Its blocks, as core.createPost takes them.' },
      mentions: { type: 'list', description: 'The DIDs it mentions.' },
      home: { type: 'string', required: true, description: 'The collection the card is kept in.' },
      canvas: { type: 'string', required: true, description: 'The canvas it is placed on.' },
      at: { type: 'object', description: 'Where on the canvas, { x, y }. Without one it is unplaced, in the tray.' },
    },
    steps: [
      {
        call: {
          as: 'card',
          operation: 'core.createPost',
          args: { root: { $: 'root' }, blocks: { $: 'blocks' }, mentions: { $: 'mentions' }, container: { $: 'home' } },
        },
      },
      {
        create: {
          entity: 'Placement',
          fields: { nodeType: 'CollectionBlock', x: { $: 'at.x' }, y: { $: 'at.y' }, node: { $: 'card' } },
          parent: canvasChild('canvas'),
        },
        when: { $: 'at' },
      },
    ],
    returns: { $: 'card' },
  },

  /*
    Where a card sits on a canvas, or how it looks there. The placement the canvas draws is found here,
    by the rule the canvas's reader uses (`resolvePlacement` in the graph expanders, pinned by the
    shared `placement-drawn.json`): latest written first, the highest id among equals, rows saying
    nothing about when they were written last. Any other placement of the card beside it is a
    duplicate, deleted as one — the run checks it is — so healing them asks nothing.
  */
  placeCard: {
    description:
      'Write where a card sits on a canvas, or how it looks there: the placement the canvas draws is edited, or one made where there is none, and duplicates beside it removed. Answers { from, to }: what the fields held before, and what they hold now.',
    params: {
      canvas: { type: 'string', required: true, description: 'The canvas.' },
      node: { type: 'string', required: true, description: 'The record the card is.' },
      nodeType: { type: 'string', description: 'Its entity, for a placement made here.' },
      fields: {
        type: 'object',
        required: true,
        description: 'Placement fields — x and y, a size, a colour, a rank …',
      },
      create: {
        type: 'boolean',
        description: 'Whether a card with no placement may be given one. False for a style, which needs a position.',
      },
    },
    errors: {
      notPlaced: 'Drag this onto the canvas first — how a card looks is saved with where it sits.',
    },
    steps: [
      { find: { as: 'mine', entity: 'Placement', scope: ON_CANVAS, where: { node: { $: 'node' } } } },
      healDuplicates('mine'),
      { check: { condition: { $: `${drawnPlacement('mine')} || create != false` }, error: 'notPlaced' } },
      {
        update: { entity: 'Placement', id: { $: `${drawnPlacement('mine')}.id` }, fields: { $: 'fields' } },
        when: { $: drawnPlacement('mine') },
      },
      {
        create: {
          entity: 'Placement',
          fields: { $: 'merge(fields, { nodeType: nodeType, node: node })' },
          parent: canvasChild('canvas'),
          inverse: true,
        },
        when: { $: `!${drawnPlacement('mine')}` },
      },
    ],
    returns: {
      from: { $: `${drawnPlacement('mine')} ? pick(${drawnPlacement('mine')}, keys(fields)) : null` },
      to: { $: 'fields' },
    },
  },

  /*
    Several cards moved in one gesture: one read of the canvas, then each card as `placeCard` places
    one. One invocation, so one undo puts them all back, or none.

    `onlyNew` makes it add-only: a card the canvas already draws is left where it is, decided here against
    the canvas as this run reads it, so a placement somebody wrote since the caller last looked stays.
    What it answers is how many cards it put there.
  */
  placeCards: {
    description:
      'Write where several cards sit on a canvas at once: each card’s drawn placement moved, or one made where it has none, and duplicates removed. With onlyNew a card already placed is left alone. Answers { added }: how many cards had no placement and were given one.',
    params: {
      canvas: { type: 'string', required: true, description: 'The canvas.' },
      cards: {
        type: 'list',
        required: true,
        description: 'Each { node, nodeType, x, y }: the record, its entity, and where it now sits.',
      },
      onlyNew: {
        type: 'boolean',
        description: 'Leave a card the canvas already draws where it is, rather than moving it: add the missing ones.',
      },
    },
    steps: [
      { find: { as: 'all', entity: 'Placement', scope: ON_CANVAS, where: { node: { $: 'cards.map(c, c.node)' } } } },
      {
        forEach: {
          in: { $: 'cards' },
          as: 'card',
          key: { $: 'card.node' },
          steps: [
            { ...healDuplicates('all.filter(p, p.node == card.node)'), when: { $: '!onlyNew' } },
            {
              update: {
                entity: 'Placement',
                id: { $: `${drawnPlacement('all.filter(p, p.node == card.node)')}.id` },
                fields: { x: { $: 'card.x' }, y: { $: 'card.y' } },
              },
              when: { $: `!onlyNew && ${drawnPlacement('all.filter(p, p.node == card.node)')}` },
            },
            {
              create: {
                entity: 'Placement',
                fields: {
                  nodeType: { $: 'card.nodeType' },
                  node: { $: 'card.node' },
                  x: { $: 'card.x' },
                  y: { $: 'card.y' },
                },
                parent: canvasChild('canvas'),
                inverse: true,
              },
              when: { $: `!${drawnPlacement('all.filter(p, p.node == card.node)')}` },
            },
          ],
        },
      },
    ],
    returns: {
      added: { $: `count(cards.filter(c, !${drawnPlacement('all.filter(p, p.node == c.node)')}))` },
    },
  },

  /* How cards look on a canvas — a colour, a shape, a size — for one card or a selection. */
  styleCards: {
    description:
      'Write how cards look on a canvas — a colour, a shape, a size — on the placement the canvas draws for each. A card not on the canvas is refused: how it looks is saved with where it sits.',
    params: {
      canvas: { type: 'string', required: true, description: 'The canvas.' },
      nodes: { type: 'list', required: true, description: 'The records the cards are.' },
      fields: { type: 'object', required: true, description: 'Placement fields: color, cardShape, width …' },
    },
    errors: {
      notPlaced: 'Drag this onto the canvas first — how a card looks is saved with where it sits.',
    },
    steps: [
      { find: { as: 'all', entity: 'Placement', scope: ON_CANVAS, where: { node: { $: 'nodes' } } } },
      {
        forEach: {
          in: { $: 'nodes' },
          as: 'node',
          key: { $: 'node' },
          steps: [
            { check: { condition: { $: drawnPlacement('all.filter(p, p.node == node)') }, error: 'notPlaced' } },
            {
              update: {
                entity: 'Placement',
                id: { $: `${drawnPlacement('all.filter(p, p.node == node)')}.id` },
                fields: { $: 'fields' },
              },
            },
          ],
        },
      },
    ],
  },

  rankCards: {
    description:
      'Write the ranks that order cards among their siblings in a tree read as arranged, all at once, so the tree never reads a half-written row.',
    params: {
      ranks: {
        type: 'list',
        required: true,
        description: 'Each { placement, rank }: the placement the canvas draws for a card, and its new rank.',
      },
    },
    steps: [
      {
        forEach: {
          in: { $: 'ranks' },
          as: 'entry',
          key: { $: 'entry.placement' },
          steps: [
            { update: { entity: 'Placement', id: { $: 'entry.placement' }, fields: { rank: { $: 'entry.rank' } } } },
          ],
        },
      },
    ],
  },

  /*
    Taking cards off a canvas leaves the records alone, and keeps how each card looked so an undo
    puts it back as it was — unless the card is back on the canvas by then.
  */
  clearPlacements: {
    description:
      'Take cards off a canvas: every placement each has there, so no duplicate puts one back. The records stay, and an undo puts the cards back as they were.',
    params: {
      canvas: { type: 'string', required: true, description: 'The canvas.' },
      nodes: { type: 'list', required: true, description: 'The records the cards are.' },
    },
    steps: [
      { find: { as: 'all', entity: 'Placement', scope: ON_CANVAS, where: { node: { $: 'nodes' } } } },
      {
        forEach: {
          in: { $: 'all' },
          as: 'placement',
          steps: [
            {
              delete: {
                entity: 'Placement',
                id: { $: 'placement.id' },
                inverse: {
                  fields: PLACEMENT_FIELDS,
                  parent: canvasChild('canvas'),
                  unless: { node: { $: 'placement.node' } },
                },
              },
            },
          ],
        },
      },
    ],
  },

  writeEdgeRoute: {
    description:
      'Write how a connection is drawn on one canvas — its pinned sides and its bends — editing the route, replacing it, making one, or deleting one that says nothing any more.',
    params: {
      canvas: { type: 'string', required: true, description: 'The canvas.' },
      connection: CONNECTION,
      route: { type: 'string', description: 'The connection’s route on this canvas, where it has one.' },
      action: { type: 'string', required: true, description: 'update, replace, create or delete.' },
      fields: { type: 'object', description: 'sourceAnchor, targetAnchor, points — what the route says.' },
    },
    steps: [
      {
        update: { entity: 'EdgeRoute', id: { $: 'route' }, fields: { $: 'fields ?? {}' } },
        when: { $: "action == 'update' && route" },
      },
      {
        delete: { entity: 'EdgeRoute', id: { $: 'route' } },
        when: { $: "(action == 'replace' || action == 'delete') && route" },
      },
      {
        create: {
          entity: 'EdgeRoute',
          fields: { $: 'merge(fields ?? {}, { connection: connection })' },
          parent: canvasChild('canvas'),
        },
        when: { $: "action == 'replace' || action == 'create'" },
      },
    ],
  },

  connectRecords: {
    description:
      'Connect two records with a Relationship — of a community-named kind where one is given, with its relations and any records made inline for them — and answer with its id.',
    params: {
      source: { type: 'string', required: true, description: 'The record the connection runs from.' },
      sourceType: { type: 'string', description: 'Its entity.' },
      target: { type: 'string', required: true, description: 'The record it runs to.' },
      targetType: { type: 'string', description: 'Its entity.' },
      sourceTitle: { type: 'string', description: 'How the source is titled, for the connection’s key.' },
      targetTitle: { type: 'string', description: 'How the target is titled, for the connection’s key.' },
      kind: { type: 'string', description: 'The RelationshipType it is one of.' },
      fields: { type: 'object', description: 'Anything else it says — a label, a description.' },
      home: { type: 'string', description: 'A collection to make it inside.' },
      relations: RELATIONS_PARAM,
    },
    steps: [
      {
        create: {
          as: 'housed',
          entity: 'Relationship',
          fields: {
            $: `merge(fields ?? {}, { sourceType: sourceType, targetType: targetType, connection: ${HAS_TITLES} ? ${KEY('fields.label')} : null, relationshipTypeId: kind, source: source, target: target })`,
          },
          parent: { id: { $: 'home' }, relation: 'children', entity: 'CollectionBlock' },
        },
        when: { $: 'home' },
      },
      {
        create: {
          as: 'loose',
          entity: 'Relationship',
          fields: {
            $: `merge(fields ?? {}, { sourceType: sourceType, targetType: targetType, connection: ${HAS_TITLES} ? ${KEY('fields.label')} : null, relationshipTypeId: kind, source: source, target: target })`,
          },
        },
        when: { $: '!home' },
      },
      relationSteps('Relationship', { $: '(housed ?? loose).id' }),
    ],
    returns: { $: '(housed ?? loose).id' },
  },

  retargetConnection: {
    description:
      'Move one end of a connection onto a different record — the claim changes, on every canvas — with its key kept in step with the ends.',
    params: {
      connection: CONNECTION,
      end: { type: 'string', required: true, description: 'source or target.' },
      node: { type: 'string', required: true, description: 'The record the end moves to.' },
      nodeType: { type: 'string', required: true, description: 'Its entity.' },
      sourceTitle: { type: 'string', description: 'How the source is titled once the end has moved.' },
      targetTitle: { type: 'string', description: 'How the target is titled once the end has moved.' },
    },
    steps: [
      { find: { as: 'found', entity: 'Relationship', where: { id: { $: 'connection' } }, one: true } },
      {
        update: {
          entity: 'Relationship',
          id: { $: 'connection' },
          fields: {
            $: `merge(end == 'source' ? { sourceType: nodeType, source: node } : { targetType: nodeType, target: node }, ${HAS_TITLES} ? { connection: ${KEY('found.label')} } : {})`,
          },
        },
      },
    ],
  },

  /*
    Not destructive, so a drag out of a tree asks nothing: the run deletes the connection only while it
    holds nothing at all — no reply, no reaction, nothing it was part of — and otherwise fails with
    precondition `answered`, which is the caller's cue to ask before deleting it (`core.deleteRecords`).
  */
  detachConnection: {
    description:
      'Delete a connection nobody has answered or reacted to. One somebody has is refused as answered — delete it deliberately instead.',
    params: { connection: CONNECTION },
    steps: [
      { find: { as: 'found', entity: 'Relationship', where: { id: { $: 'connection' } }, one: true } },
      {
        delete: {
          entity: 'Relationship',
          id: { $: 'connection' },
          unanswered: ['responses', 'thread', 'runs', 'signals', 'participants', 'mentions'],
        },
      },
    ],
  },

  rekeyConnection: {
    description: 'Bring a connection’s dedup key back in line with its ends’ titles and its label.',
    params: {
      connection: CONNECTION,
      sourceTitle: { type: 'string', required: true, description: 'How the source is titled.' },
      targetTitle: { type: 'string', required: true, description: 'How the target is titled.' },
    },
    steps: [
      { find: { as: 'found', entity: 'Relationship', where: { id: { $: 'connection' } } } },
      {
        update: {
          entity: 'Relationship',
          id: { $: 'connection' },
          fields: { connection: { $: KEY('first(found).label') } },
        },
        when: { $: `count(found) > 0 && first(found).connection != ${KEY('first(found).label')}` },
      },
    ],
  },

  colorCanvasType: {
    description:
      'Colour every card of one kind on a canvas: the canvas’s style for the kind edited, or made where there is none. An empty colour takes the colour away, and makes no style where there is none.',
    params: {
      canvas: { type: 'string', required: true, description: 'The canvas.' },
      nodeType: { type: 'string', required: true, description: 'The kind of record.' },
      color: { type: 'string', required: true, description: 'The colour; empty for none.' },
      create: { type: 'boolean', description: 'Whether to make a style where there is none. False when clearing.' },
    },
    steps: [
      {
        find: {
          as: 'styles',
          entity: 'TypeStyle',
          scope: { anchor: 'CollectionBlock', via: 'children', anchorId: { $: 'canvas' } },
          where: { nodeType: { $: 'nodeType' } },
        },
      },
      {
        update: { entity: 'TypeStyle', id: { $: 'first(styles)' }, fields: { color: { $: UNSET_IF_EMPTY } } },
        when: { $: 'count(styles) > 0' },
      },
      {
        create: {
          entity: 'TypeStyle',
          fields: { nodeType: { $: 'nodeType' }, color: { $: UNSET_IF_EMPTY } },
          parent: canvasChild('canvas'),
        },
        when: { $: `count(styles) == 0 && create != false && color != '' && color != '${PLACEMENT_UNSET_VALUE}'` },
      },
    ],
  },

  colorSpaceType: {
    description:
      'Colour one kind of record in the space’s key: its style edited, or made where there is none, and any duplicate removed. An empty colour takes the colour away, keeping what else the style says of how the kind is laid out — and the style itself only where it says something.',
    params: {
      space: { type: 'string', required: true, description: 'The Space record.' },
      nodeType: { type: 'string', required: true, description: 'The kind of record.' },
      color: { type: 'string', description: 'The colour; empty or absent takes it away.' },
    },
    steps: [
      {
        find: {
          as: 'styles',
          entity: 'TypeStyle',
          scope: { anchor: 'Space', via: 'typeStyles', anchorId: { $: 'space' } },
          where: { nodeType: { $: 'nodeType' } },
        },
      },
      {
        forEach: {
          in: { $: 'slice(styles, 1)' },
          as: 'duplicate',
          steps: [{ delete: { entity: 'TypeStyle', id: { $: 'duplicate' } } }],
        },
        when: { $: `!(${CLEARS_COLOR})` },
      },
      {
        update: { entity: 'TypeStyle', id: { $: 'first(styles)' }, fields: { color: { $: 'color' } } },
        when: { $: `!(${CLEARS_COLOR}) && count(styles) > 0` },
      },
      {
        create: {
          entity: 'TypeStyle',
          fields: { nodeType: { $: 'nodeType' }, color: { $: 'color' } },
          parent: { id: { $: 'space' }, relation: 'typeStyles', entity: 'Space' },
        },
        when: { $: `!(${CLEARS_COLOR}) && count(styles) == 0` },
      },
      /*
        Taken away: a colour cannot be emptied in place, so the styles go and one is made again with
        what the first that said anything else of the kind's layout said — none where none did.
      */
      {
        forEach: {
          in: { $: 'styles' },
          as: 'style',
          steps: [{ delete: { entity: 'TypeStyle', id: { $: 'style' } } }],
        },
        when: { $: CLEARS_COLOR },
      },
      {
        create: {
          entity: 'TypeStyle',
          fields: {
            $: `merge(pick(first(${LAID_OUT}), ['display', 'controls', 'authoring']), { nodeType: nodeType })`,
          },
          parent: { id: { $: 'space' }, relation: 'typeStyles', entity: 'Space' },
        },
        when: { $: `(${CLEARS_COLOR}) && count(${LAID_OUT}) > 0` },
      },
    ],
  },

  restyleSpaceType: {
    description:
      'Say how the space presents one kind of record, whole: its styles removed and one made holding exactly the fields given — none, where nothing is left to say.',
    params: {
      space: { type: 'string', required: true, description: 'The Space record.' },
      nodeType: { type: 'string', required: true, description: 'The kind of record.' },
      fields: { type: 'object', required: true, description: 'color, display, controls, authoring — what it says.' },
    },
    steps: [
      {
        find: {
          as: 'styles',
          entity: 'TypeStyle',
          scope: { anchor: 'Space', via: 'typeStyles', anchorId: { $: 'space' } },
          where: { nodeType: { $: 'nodeType' } },
        },
      },
      {
        forEach: {
          in: { $: 'styles' },
          as: 'style',
          steps: [{ delete: { entity: 'TypeStyle', id: { $: 'style' } } }],
        },
      },
      {
        create: {
          entity: 'TypeStyle',
          fields: { $: 'merge(fields, { nodeType: nodeType })' },
          parent: { id: { $: 'space' }, relation: 'typeStyles', entity: 'Space' },
        },
        // A field given as null or '' is a clear, which says nothing about how the kind looks.
        when: { $: "values(fields).exists(v, v != null && v != '')" },
      },
    ],
  },
};
