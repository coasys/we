/**
 * Every colour role, as a table: each role on the light side and on the dark, what it measures
 * against what it sits on, and what it paints. Pinning a colour in a column writes that side — the
 * base or its block, through `writePatch` as the side panel's controls do — and a pin can be put back
 * to what the hues and lightness give.
 */
import { Column, Row } from '@we/components/solid';
import type { ThemeOverrides, ThemeRole, ThemeSideName } from '@we/schema-shared';
import { applyThemeVars, roleVar, withThemeSide } from '@we/schema-shared';
import { capitalise } from '@we/tokens';
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';

import { roleContrast } from '../../themeAudit';
import { ROLE_GROUPS } from '../../themeOptions';
import { nextRoles } from '../../themeRoles';
import { writePatch } from '../../themeSides';
import type { ThemeEditor } from '../themeEditor';
import { Segmented } from './studioKit';

const SIDES: ThemeSideName[] = ['light', 'dark'];
const ALL_ROLES = ROLE_GROUPS.flatMap((group) => group.roles.map((r) => r.role));

/** How many roles the theme pins, on either side. */
export function pinnedCount(theme: ThemeOverrides): number {
  const pinned = new Set(Object.keys(theme.roles ?? {}));
  for (const side of SIDES) for (const role of Object.keys(theme[side]?.roles ?? {})) pinned.add(`${side}:${role}`);
  return pinned.size;
}

/** What each role resolves to on an element wearing a theme, read in one pass. */
function sampleRoles(probe: HTMLElement, theme: ThemeOverrides): Record<string, string> {
  applyThemeVars(probe, theme, { crossFade: false });
  const cells = ALL_ROLES.map((role) => {
    const cell = document.createElement('div');
    cell.style.color = `var(${roleVar(role)})`;
    probe.appendChild(cell);
    return cell;
  });
  const out: Record<string, string> = {};
  cells.forEach((cell, i) => (out[ALL_ROLES[i]] = getComputedStyle(cell).color));
  for (const cell of cells) cell.remove();
  return out;
}

let pixel: CanvasRenderingContext2D | null | undefined;

/**
 * A colour as the table prints it: hex, with alpha when it is see-through. Browsers hand computed
 * colours back in whatever space they were written in (oklch, srgb), which reads as noise in a
 * table; painting one pixel turns any of them into the same short form. A value the canvas cannot
 * paint (a role name somebody pinned) prints as written.
 */
function printed(colour: string): string {
  if (!colour) return '';
  pixel ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!pixel) return colour;
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = '#000000';
  pixel.fillStyle = colour;
  if (
    pixel.fillStyle === '#000000' &&
    !/^(#000(000)?|black)$/i.test(colour.trim()) &&
    !/^(oklch|srgb|rgb|color)/i.test(colour)
  )
    return colour;
  pixel.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}${a < 255 ? hex(a) : ''}`;
}

export function RolesTable(props: { editor: ThemeEditor; focus: ThemeRole | null; onClose: () => void }) {
  // eslint-disable-next-line solid/reactivity -- the editor is made once per studio and never replaced
  const ed = props.editor;
  const [query, setQuery] = createSignal('');
  const [only, setOnly] = createSignal<'all' | 'changed'>('all');
  const probes: Partial<Record<ThemeSideName, HTMLDivElement>> = {};
  const [colours, setColours] = createSignal<Partial<Record<ThemeSideName, Record<string, string>>>>({});

  /** The block a side is written to: none for the base's own side. */
  const blockOf = (side: ThemeSideName): ThemeSideName | null => (side === ed.basePol() ? null : side);
  const hasSide = (side: ThemeSideName) => side === ed.basePol() || ed.hasBoth();
  const onSide = (side: ThemeSideName) => withThemeSide(ed.stored(), blockOf(side) ?? undefined);

  createEffect(() => {
    const next: Partial<Record<ThemeSideName, Record<string, string>>> = {};
    for (const side of SIDES) {
      const probe = probes[side];
      if (probe && hasSide(side)) next[side] = sampleRoles(probe, onSide(side));
    }
    setColours(next);
  });

  function setRoleOn(side: ThemeSideName, role: ThemeRole, value: string | undefined) {
    const block = blockOf(side);
    ed.session.updateEditingOverrides(
      writePatch(ed.stored(), block, { roles: nextRoles(onSide(side).roles, role, value) }),
    );
    ed.saveTheme();
  }

  const pinnedOn = (side: ThemeSideName, role: ThemeRole) => (hasSide(side) ? onSide(side).roles?.[role] : undefined);
  const changed = (role: ThemeRole) => SIDES.some((side) => pinnedOn(side, role) !== undefined);

  const groups = createMemo(() => {
    const q = query().trim().toLowerCase();
    return ROLE_GROUPS.map((group) => ({
      ...group,
      roles: group.roles.filter(
        (r) =>
          (only() === 'all' || changed(r.role)) && (!q || `${r.label} ${r.hint} ${r.role}`.toLowerCase().includes(q)),
      ),
    })).filter((group) => group.roles.length);
  });

  // Arriving at a role somebody pointed at: in view, and ringed for a moment.
  const rows = new Map<ThemeRole, HTMLElement>();
  const [ringed, setRinged] = createSignal<ThemeRole | null>(null);
  createEffect(() => {
    const role = props.focus;
    if (!role) return;
    setQuery('');
    setOnly('all');
    requestAnimationFrame(() => {
      rows.get(role)?.firstElementChild?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setRinged(role);
    });
    const clear = setTimeout(() => setRinged(null), 2200);
    onCleanup(() => clearTimeout(clear));
  });

  const sideCell = (side: ThemeSideName, role: ThemeRole) => (
    <Row width="26%" ay="center" gap="related" minWidth="0">
      <Show
        when={hasSide(side)}
        fallback={
          <we-text fontSize="150" color="text-faint">
            —
          </we-text>
        }
      >
        <we-color-picker
          tokens
          alpha
          styles={{ ...ed.editedPalette(), '--we-color-picker-swatch': '22px' }}
          value={pinnedOn(side, role) ?? colours()[side]?.[role] ?? '#000000'}
          on:change={(e: CustomEvent) => setRoleOn(side, role, e.detail as string)}
        />
        <we-text fontSize="100" fontFamily="var(--we-font-family-mono)" color="text-muted" truncate>
          {printed(pinnedOn(side, role) ?? colours()[side]?.[role] ?? '')}
        </we-text>
        <Show when={pinnedOn(side, role)}>
          <we-button
            size="xs"
            variant="ghost"
            square
            label={`Put ${side} back`}
            title="Back to what the hues and lightness give"
            onClick={() => setRoleOn(side, role, undefined)}
          >
            <we-icon name="arrow-counter-clockwise" />
          </we-button>
        </Show>
      </Show>
    </Row>
  );

  return (
    <Column
      width="100%"
      height="100%"
      bg="page"
      border="1px solid border"
      r="surface"
      shadow="lg"
      overflow="hidden"
      data-testid="studio-roles"
    >
      {/* One hidden element per side, each wearing that side, to read the roles off. */}
      <For each={SIDES}>
        {(side) => (
          <div
            ref={(el) => (probes[side] = el)}
            aria-hidden="true"
            style={{ position: 'absolute', width: '0', height: '0', visibility: 'hidden' }}
          />
        )}
      </For>
      <Row ay="center" gap="related" px="500" py="400" borderBottom="1px solid border" width="100%" flex="0 0 auto">
        <Column flex="1" gap="lines" minWidth="0">
          <we-text fontSize="400" fontWeight="semibold">
            Every colour role
          </we-text>
          <we-text fontSize="150" color="text-muted">
            {ALL_ROLES.length} roles · {pinnedCount(ed.stored())} changed by you · the rest follow the accent, the
            neutrals and the contrast
          </we-text>
        </Column>
        <we-input
          size="sm"
          width="220px"
          placeholder="Find a role"
          value={query()}
          on:input={(e: CustomEvent<string>) => setQuery(e.detail)}
        >
          <we-icon name="magnifying-glass" slot="start" />
        </we-input>
        <Segmented
          options={[
            { value: 'all', label: 'All' },
            { value: 'changed', label: 'Changed' },
          ]}
          value={only()}
          onChange={setOnly}
        />
        <we-button variant="ghost" square label="Close the roles" onClick={() => props.onClose()}>
          <we-icon name="x" />
        </we-button>
      </Row>
      <we-scroll-area flex="1" minHeight="0" width="100%">
        <Column px="500" pb="500" width="100%" gap="0">
          <Row
            gap="related"
            px="200"
            py="300"
            width="100%"
            position="sticky"
            top="0"
            bg="page"
            zIndex={1}
            color="text-faint"
          >
            <we-text width="22%" fontSize="150">
              Role
            </we-text>
            <For each={SIDES}>
              {(side) => (
                <Row width="26%" ay="center" gap="tight">
                  <we-icon name={side === 'light' ? 'sun' : 'moon'} size="xs" />
                  <we-text fontSize="150">{capitalise(side)}</we-text>
                  <Show when={!hasSide(side)}>
                    <we-button size="xs" variant="ghost" onClick={() => ed.chooseSides('both')}>
                      Add this side
                    </we-button>
                  </Show>
                </Row>
              )}
            </For>
            <we-text width="10%" fontSize="150">
              Contrast
            </we-text>
            <we-text flex="1" fontSize="150">
              Paints
            </we-text>
          </Row>
          <For each={groups()}>
            {(group) => (
              <Column gap="0" width="100%">
                <we-text variant="overline" color="text-muted" px="200" pt="400" pb="100">
                  {group.label}
                </we-text>
                <For each={group.roles}>
                  {(entry) => {
                    const contrast = () => roleContrast(colours()[ed.editedSide()] ?? {}, entry.role);
                    return (
                      <div
                        ref={(el) => {
                          rows.set(entry.role, el);
                          onCleanup(() => rows.delete(entry.role));
                        }}
                        style={{ display: 'contents' }}
                      >
                        <Row
                          gap="related"
                          ay="center"
                          px="200"
                          py="150"
                          r="item"
                          width="100%"
                          bg={changed(entry.role) ? 'selected' : undefined}
                          transition="box-shadow 400 ease-out"
                          styles={{ 'box-shadow': ringed() === entry.role ? '0 0 0 2px var(--we-role-focus)' : 'none' }}
                          data-role={entry.role}
                        >
                          <Column width="22%" gap="0" minWidth="0">
                            <we-text fontSize="200" color={changed(entry.role) ? 'on-selected' : 'text'} truncate>
                              {entry.label}
                            </we-text>
                            <we-text fontSize="100" color={changed(entry.role) ? 'accent-text' : 'text-faint'}>
                              {changed(entry.role) ? 'Changed' : 'Follows'}
                            </we-text>
                          </Column>
                          {sideCell('light', entry.role)}
                          {sideCell('dark', entry.role)}
                          <Row width="10%">
                            <Show
                              when={contrast()}
                              fallback={
                                <we-text fontSize="150" color="text-faint">
                                  —
                                </we-text>
                              }
                            >
                              {(c) => (
                                <we-badge
                                  size="sm"
                                  tone={c().passes ? 'success' : 'danger'}
                                  title={`Against ${c().against}`}
                                >
                                  {c().ratio.toFixed(1)} · {c().passes ? 'AA' : 'fails'}
                                </we-badge>
                              )}
                            </Show>
                          </Row>
                          <we-text flex="1" minWidth="0" fontSize="150" color="text-muted" lineHeight="snug">
                            {entry.hint}
                          </we-text>
                        </Row>
                      </div>
                    );
                  }}
                </For>
              </Column>
            )}
          </For>
        </Column>
      </we-scroll-area>
    </Column>
  );
}
