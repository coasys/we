import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/**
 * The small pieces the Core app is drawn from: the ringed orb a space is, and a few text and row
 * shorthands. All WE's own components, the colours roles, so a theme restyles the lot.
 */

type Props = Record<string, SchemaProp>;

/** The bar's height, and so the band the app's frame declares. */
export const BAR = 60;

export const text = (children: SchemaProp, props: Props = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children: [children as string],
});

export const muted = (children: SchemaProp, props: Props = {}): SchemaNode =>
  text(children, { color: 'text-muted', ...props });

export const row = (props: Props, ...children: SchemaNode[]): SchemaNode => ({
  type: 'Row',
  props: { ay: 'center', ...props },
  children,
});

export const col = (props: Props, ...children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props,
  children,
});

export const icon = (name: string, props: Props = {}): SchemaNode => ({
  type: 'we-icon',
  props: { name, ...props },
});

/**
 * A panel: a floating card at one side of the space, scrolling inside itself. Here rather than in
 * `space/panels.ts` so the call's panels (`space/call.ts`) and the space's own share one.
 */
export const panel = (side: 'left' | 'right', ...children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: {
    position: 'absolute',
    top: '12px',
    bottom: '12px',
    [side]: '12px',
    zIndex: 7,
    bg: 'surface',
    border: '1px solid border',
    r: 'surface',
    shadow: 'lg',
    overflowY: 'auto',
    p: '400',
    gap: 'group',
    styles: { width: 'min(400px, calc(100% - 24px))' },
  },
  children,
});

/** A titled part of a panel: a small muted heading over its content. */
export const section = (title: string, ...children: SchemaNode[]): SchemaNode =>
  col({ gap: 'related' }, text(title, { variant: 'overline', color: 'text-muted' }), ...children);

/** The address params each of the three things the right side holds is named by. */
const RIGHT_PARAMS = { card: ['card', 'cardType'], settings: ['settings'], call: ['right'] } as const;

/**
 * One thing on the right at a time: what opening `open` does to the other two, by clearing the
 * address params they are named by. The card's panel, the settings panel and the call's panel each
 * clear the others as they open.
 */
export const clearRight = (open: keyof typeof RIGHT_PARAMS): SchemaProp[] =>
  Object.entries(RIGHT_PARAMS)
    .filter(([name]) => name !== open)
    .flatMap(([, params]) => params)
    .map((param) => ({ $invoke: 'navigation.setParam', args: [param, null] }));

export const iconButton = (name: string, label: string, onClick: SchemaProp, pressed?: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'ghost', square: true, label, onClick, ...(pressed === undefined ? {} : { pressed }) },
  children: [icon(name)],
});

/** A space's face: its picture, or the initials of its name on its own hue. */
export interface OrbFace {
  src: SchemaProp;
  name: SchemaProp;
  hash: SchemaProp;
}

/**
 * A space as an orb: its face in a disc, ringed in the accent and fading to the page. The ring is a
 * conic gradient on a padded disc (`ring` is a step of the space scale), so it is one element wherever it is drawn and takes the theme's
 * roles rather than colours of its own.
 */
export function orb(face: OrbFace, size: 'xs' | 'sm' | 'lg' | 'xl' = 'sm', ring = '50'): SchemaNode {
  return {
    type: 'Row',
    props: {
      p: ring,
      r: 'full',
      flexShrink: 0,
      styles: {
        background:
          'conic-gradient(from 210deg, var(--we-role-accent), var(--we-role-accent-text), var(--we-role-surface-sunken), var(--we-role-accent))',
      },
    },
    children: [
      {
        type: 'we-avatar',
        props: { src: face.src, name: face.name, hash: face.hash, size, shape: 'circle' },
      },
    ],
  };
}
