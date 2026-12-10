/**
 * The space's face: its picture, its name, and what it is for under the name.
 *
 * Shared by the places that introduce the space you are in — the top of the Coasys sidebar, and the
 * top of the assistant, over a new space and in its panel — so the space looks like itself in each.
 * The picture is a rounded square: the space's, where people's avatars are circles.
 *
 * Answers the pieces rather than a row, so a caller lays them out beside its own buttons.
 */
import type { SchemaNode } from '@we/schema-shared';

export interface SpaceFaceOptions {
  /** The picture's size. Default `md`. */
  size?: string;
  /** The picture's corner radius. Default `400`, a rounded square at `md`. */
  r?: string;
  /** The name's text variant. Default `subheading`. */
  nameVariant?: string;
  /** How many lines the description may take before it is cut. Default 1. */
  lines?: number;
  /** The widest the name and description run, so a wide screen does not stretch a long one. */
  maxWidth?: string;
  /**
   * The narrowest they go before the row wraps, in a row that wraps. Default `0`: they shrink and
   * truncate instead.
   */
  minWidth?: string;
  /**
   * Whether the name and description take the row's spare room, pushing what follows to the far
   * end. Default true. False keeps what follows — an edit button — right after them.
   */
  grow?: boolean;
}

const CURRENT = 'spaceSettings.currentSpace';

export function spaceFace(options: SpaceFaceOptions = {}): SchemaNode[] {
  const lines = options.lines ?? 1;
  return [
    {
      type: 'we-avatar',
      props: {
        size: options.size ?? 'md',
        r: options.r ?? '400',
        image: { $: `${CURRENT}.avatar` },
        initials: { $: `${CURRENT}.name` },
        hash: { $: `${CURRENT}.uuid` },
        flexShrink: '0',
      },
    },
    {
      type: 'Column',
      props: {
        flex: options.grow === false ? '0 1 auto' : '1',
        minWidth: options.minWidth ?? '0',
        ...(options.maxWidth ? { maxWidth: options.maxWidth } : {}),
      },
      children: [
        {
          type: 'we-text',
          props: { variant: options.nameVariant ?? 'subheading', fontWeight: 'semibold', truncate: true },
          children: [{ $: `${CURRENT}.name` }],
        },
        {
          type: '$if',
          props: {
            condition: { $: `${CURRENT}.description` },
            then: {
              type: 'we-text',
              props: {
                variant: 'footnote',
                fontSize: '200',
                color: 'text-muted',
                // One line truncates with an ellipsis; more clamp at that many lines.
                ...(lines === 1 ? { truncate: true } : { lines }),
              },
              children: [{ $: `${CURRENT}.description` }],
            },
          },
        },
      ],
    },
  ];
}

/**
 * A pencil that opens the space's settings at its name, picture and description — for those who may
 * change them. Nothing for anyone else.
 */
export function spaceFaceEdit(options: { size?: string } = {}): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: 'spaceSettings.canAdministerCurrentSpace' },
      then: {
        type: 'we-tooltip',
        props: { content: 'Edit the space', placement: 'bottom' },
        children: [
          {
            type: 'we-button',
            props: {
              variant: 'ghost',
              size: options.size ?? 'sm',
              square: true,
              color: 'text-muted',
              label: 'Edit the space',
              onClick: { $invoke: 'shell.openSpaceSettings', args: ['about'] },
            },
            children: [{ type: 'we-icon', props: { name: 'pencil-simple', size: 'sm' } }],
          },
        ],
      },
    },
  };
}
