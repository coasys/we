/**
 * The pieces WE's settings areas are drawn from, so every area reads as one panel: an area's title
 * and the line under it, a group's small heading, a card's row with its glyph tile, a small button,
 * a status badge and a usage meter.
 *
 * WE's own: the Settings page an app places (`settingsTemplate`) keeps its own bodies and look. An
 * area here reads the same stores and calls the same actions as that page does, so nothing a setting
 * does is defined twice, only how it is drawn.
 */
import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';
import type { Content } from '@we/template-kit';

import type { SettingsPage } from '../Settings.schema.ts';
import { words } from '../spaces/panelParts.ts';

/** An area's title, at the top of what it draws, with the line under it that says what it is for. */
export function areaTitle(title: string, sub?: Content): SchemaNode {
  return {
    type: 'Column',
    props: { gap: 'lines', width: '100%' },
    children: [
      words([title], { variant: 'title', tag: 'h1', fontSize: '450', fontWeight: 'medium' }),
      ...(sub ? [words([sub], { fontSize: '100', color: 'text-muted', lineHeight: '1.5' })] : []),
    ],
  };
}

/**
 * The line under an area's title. The panel draws the title itself (from the area's label), so an
 * area says only what it is for; drawn close under the title rather than a group's gap below it.
 */
export function areaLine(line: Content): SchemaNode {
  return words([line], { fontSize: '100', color: 'text-muted', lineHeight: '1.5', mt: '-300' });
}

/** A small heading over a group of cards: "PROFILE", "SECURITY". */
export function groupHead(label: string): SchemaNode {
  return words([label], { variant: 'overline', color: 'text-muted', tag: 'h2' });
}

/** A glyph on a soft square, leading a row. */
export function rowTile(icon: SchemaProp, tone: SchemaProp = ''): SchemaNode {
  return { type: 'we-icon-tile', props: { name: icon, size: 'sm', ...(tone ? { tone } : {}) } };
}

export interface SettingRowOptions {
  /** The glyph on its tile, leading the row. */
  icon?: SchemaProp;
  /** The line under the name. */
  sub?: Content;
  /** What ends the row: a switch, a button, a badge and a button. */
  end?: SchemaNode | SchemaNode[];
  /** The hairline above it: every row but a card's first. An expression inside an `$each`. */
  divided?: SchemaProp;
}

/** A row of a settings card: its tile, its name and the line under it, and what ends it. */
export function settingRow(name: Content, opts: SettingRowOptions = {}): SchemaNode {
  const end = opts.end === undefined ? [] : Array.isArray(opts.end) ? opts.end : [opts.end];
  const divided = opts.divided ?? true;
  return {
    type: 'Row',
    props: {
      gap: 'peers',
      ay: 'center',
      wrap: true,
      width: '100%',
      minWidth: '0',
      py: 'item',
      borderTop:
        typeof divided === 'boolean'
          ? divided
            ? '1px solid border'
            : '0'
          : { $: `(${String((divided as { $: string }).$)}) ? '1px solid border' : '0'` },
    },
    children: [
      ...(opts.icon ? [rowTile(opts.icon)] : []),
      {
        type: 'Column',
        props: { gap: '0', flex: '1 1 12rem', minWidth: '0' },
        children: [
          words([name], { fontSize: '200', fontWeight: 'medium' }),
          ...(opts.sub ? [words([opts.sub], { fontSize: '100', color: 'text-muted', lineHeight: '1.45' })] : []),
        ],
      },
      ...(end.length ? [{ type: 'Row', props: { gap: 'related', ay: 'center', flexShrink: '0' }, children: end }] : []),
    ],
  };
}

/** A small button for a row or a card's head: outlined unless `variant` says otherwise. */
export function smallButton(
  label: Content,
  onClick: SchemaProp,
  opts: { icon?: string; variant?: string; tone?: string } = {},
): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant: opts.variant ?? 'outline',
      size: 'sm',
      gap: '150',
      flexShrink: '0',
      onClick,
      ...(opts.tone ? { tone: opts.tone } : {}),
    },
    children: [
      ...(opts.icon ? [{ type: 'we-icon', props: { name: opts.icon, size: 'xs' } } as SchemaNode] : []),
      label,
    ],
  };
}

/** A short state in its tone: "Backed up", "Ready", "Up to date". */
export function statusBadge(label: Content, tone: SchemaProp = 'success', icon?: string): SchemaNode {
  return {
    type: 'we-badge',
    props: { size: 'xs', tone },
    children: [...(icon ? [{ type: 'we-icon', props: { name: icon, size: 'xs' } } as SchemaNode] : []), label],
  };
}

/** How much of something is used, as a bar. `value` and `max` are expressions or numbers. */
export function usageMeter(value: SchemaProp, max: SchemaProp, label: Content): SchemaNode {
  return { type: 'we-progress-bar', props: { value, max, label, size: 'sm' } };
}

/** A route body drawn while `condition` holds; always where there is none. */
export const when = (condition: string | undefined, node: SchemaNode): SchemaNode =>
  condition ? { type: '$if', props: { condition: { $: condition }, then: node } } : node;

/** A page of Settings, drawn in an area as it is: under a condition when it is only sometimes there. */
export interface Part {
  page: SettingsPage;
  when?: string;
}

/** An area's route body: Settings' pages' sections one after another, with the local state they need. */
export function sharedArea(parts: Part[]): Omit<RouteSchema, 'path'> {
  const $localState: NonNullable<SchemaNode['$localState']> = {};
  for (const p of parts) Object.assign($localState, p.page.$localState ?? {});
  return {
    type: 'Column',
    props: { gap: '600', width: '100%' },
    ...(Object.keys($localState).length ? { $localState } : {}),
    children: parts.flatMap((p) => {
      const body: SchemaNode = { type: 'Column', props: { gap: '600', width: '100%' }, children: p.page.sections };
      return [when(p.when, body)];
    }),
  };
}

/** An area of WE's own: its title and line, then its cards, with the local state they need. */
export function weArea(children: SchemaNode[], $localState?: SchemaNode['$localState']): Omit<RouteSchema, 'path'> {
  return {
    type: 'Column',
    props: { gap: 'group', width: '100%' },
    ...($localState && Object.keys($localState).length ? { $localState } : {}),
    children,
  };
}
