import { readFileSync } from 'node:fs';

import type { SchemaNode, SchemaProp } from '@we/schema-shared';

type Props = Record<string, SchemaProp>;

import { type Kind, KIND_LABEL } from './data.ts';
import type { Mode } from './graphs.ts';
import { barOrb } from './orbs.ts';
import { KIND_COLOURS } from './themes.ts';

/**
 * The pieces every screen is made of: the app bar, the floating panel and sheet, and the small
 * parts inside them. All of it WE's own components; the colours are roles, so a theme restyles it.
 */

const MARK = `data:image/svg+xml;base64,${readFileSync(new URL('../coasys/assets/mark.svg', import.meta.url)).toString('base64')}`;

export const text = (children: string, props: Props = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children: [children],
});

export const muted = (children: string, props: Props = {}): SchemaNode =>
  text(children, { color: 'text-muted', ...props });

export const eyebrow = (children: string): SchemaNode => text(children, { variant: 'overline' });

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

/** A pill: the primary one is the mint fill, the secondary a 1.5px outline. */
export const pill = (
  label: string,
  options: { primary?: boolean; icon?: string; size?: string; pressed?: boolean; soft?: boolean } = {},
): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: options.primary ? 'solid' : options.soft ? 'soft' : 'outline',
    size: options.size ?? 'md',
    ...(options.pressed ? { pressed: true } : {}),
  },
  children: [...(options.icon ? [icon(options.icon)] : []), label],
});

export const iconButton = (name: string, label: string, pressed = false): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'ghost', square: true, label, ...(pressed ? { pressed: true } : {}) },
  children: [icon(name)],
});

export const dot = (colour: string, size = '10px'): SchemaNode => ({
  type: 'Row',
  props: { width: size, height: size, r: 'full', bg: colour, flexShrink: 0 },
});

export const kindTag = (kind: Kind, mode: Mode, label: string = KIND_LABEL[kind]): SchemaNode =>
  row(
    { gap: '100' },
    dot(KIND_COLOURS[mode][kind]),
    text(label, { variant: 'overline', color: KIND_COLOURS[mode][kind] }),
  );

export const avatar = (initials: string, size = 'sm'): SchemaNode => ({
  type: 'we-avatar',
  props: { initials, size },
});

export interface BarOptions {
  /** The path, as parts; the last is where you are. */
  path: string[];
  /** The logo is pressed: the holarchy. */
  zoomedOut?: boolean;
  /** Which overlay button is lit. */
  active?: 'call' | 'dna';
  live?: boolean;
  /** The zoomed-out bar shows only the basics. */
  basicsOnly?: boolean;
  settingsOpen?: boolean;
  /** The space's own small ringed orb, at the start of the path: the canvas below came out of it. */
  orb?: Mode;
  /** Half way between the holarchy's bar and a space's: "Universe" fading out, the space's path fading in, Call and DNA half there. */
  midway?: boolean;
}

/** The one horizontal bar across the top. It replaces the sidebar. */
export function appBar(options: BarOptions): SchemaNode {
  const { path } = options;
  const crumbs: SchemaNode[] = path.flatMap((part, i) => [
    ...(i > 0 ? [muted('›', { color: 'text-faint' })] : []),
    text(part, {
      fontWeight: i === path.length - 1 ? 'semibold' : 'regular',
      color: i === path.length - 1 ? 'text' : 'text-muted',
    }),
  ]);
  return row(
    {
      position: 'absolute',
      top: '0',
      left: '0',
      right: '0',
      height: '60px',
      px: '400',
      gap: '300',
      bg: 'surface',
      borderBottom: '1px solid border',
      zIndex: 10,
    },
    {
      type: 'we-button',
      props: { variant: 'bare', label: 'Zoom out to all your spaces', ...(options.zoomedOut ? { pressed: true } : {}) },
      children: [{ type: 'we-image', props: { src: MARK, alt: 'Coasys', width: '30px', height: '30px' } }],
    },
    ...(options.midway
      ? [
          text('Universe', {
            fontWeight: 'semibold',
            position: 'absolute',
            left: '66px',
            styles: { opacity: 0.5 } as unknown as SchemaProp,
          }),
        ]
      : []),
    ...(options.orb
      ? [row({ ...(options.midway ? { ml: '80px' } : {}) }, barOrb(options.orb, options.midway ? 0.5 : 1))]
      : []),
    row(
      {
        gap: '150',
        ml: options.orb ? '0' : '200',
        ...(options.midway ? { styles: { opacity: 0.5 } as unknown as SchemaProp } : {}),
      },
      ...crumbs,
    ),
    ...(options.basicsOnly
      ? []
      : [
          row(
            { gap: '150', ml: '400', ...(options.midway ? { styles: { opacity: 0.5 } as unknown as SchemaProp } : {}) },
            options.live
              ? pill('Live', { icon: 'phone', soft: true, pressed: options.active === 'call' })
              : pill('Call', { icon: 'phone', pressed: options.active === 'call' }),
            pill('DNA', { icon: 'dna', pressed: options.active === 'dna' }),
          ),
        ]),
    { type: 'Row', props: { flex: '1' } },
    row(
      { gap: '100' },
      iconButton('magnifying-glass', 'Search'),
      iconButton('gear', 'Settings', options.settingsOpen),
      avatar('JO', 'sm'),
    ),
  );
}

/** A panel on one side of the window, over the canvas. */
export function panel(
  side: 'left' | 'right',
  width: number,
  title: string,
  aside: SchemaNode | undefined,
  ...body: SchemaNode[]
): SchemaNode {
  return col(
    {
      position: 'absolute',
      top: '76px',
      bottom: '16px',
      [side]: '16px',
      width: `${width}px`,
      bg: 'surface',
      r: 'surface',
      border: '1px solid border',
      zIndex: 5,
      overflow: 'hidden',
    },
    row(
      { px: '400', py: '300', gap: '200', borderBottom: '1px solid border', ax: 'between' },
      text(title, { variant: 'heading-sm', tag: 'h2' }),
      row({ gap: '100' }, ...(aside ? [aside] : []), iconButton('x', 'Close')),
    ),
    col({ p: '400', gap: '400', flex: '1', minHeight: '0', overflowY: 'auto' }, ...body),
  );
}

/** A sheet in the middle of the window, over a dimmed canvas. */
export function sheet(width: number, ...content: SchemaNode[]): SchemaNode {
  return {
    type: 'Row',
    props: {
      position: 'absolute',
      top: '60px',
      bottom: '0',
      left: '0',
      right: '0',
      ax: 'center',
      ay: 'center',
      bg: 'color-mix(in oklab, var(--we-role-page) 62%, transparent)',
      zIndex: 8,
    },
    children: [row({ width: `${width}px`, ay: 'start', gap: '400' }, ...content)],
  };
}

/** The floating card inside a sheet or over the canvas. */
export const card = (props: Props, ...children: SchemaNode[]): SchemaNode =>
  col({ bg: 'surface', r: 'surface', border: '1px solid border', p: '500', gap: '400', ...props }, ...children);

export const field = (label: string, value: string, placeholder = ''): SchemaNode => ({
  type: 'we-input',
  props: { label, value, placeholder, width: '100%' },
});

/** The screen: the canvas as the bottom layer, then whatever floats over it. */
export function screen(canvas: SchemaNode, ...over: SchemaNode[]): SchemaNode {
  return {
    type: 'Column',
    props: { position: 'relative', width: '100%', height: '100%', overflow: 'hidden', bg: 'page' },
    children: [canvas, ...over],
  };
}
