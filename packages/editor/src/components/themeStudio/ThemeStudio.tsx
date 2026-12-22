/**
 * The theme studio: the theme editor full screen.
 *
 * The same editor as the side panel (`ThemePanel`) — `createThemeEditor` over the session's draft, so
 * every write goes through the same sides, the same saves and the same history — laid out for a
 * window rather than a dock: a column of folding sections on the left, each saying where it stands,
 * and a large preview on the right that wears the side being edited and says, when something in it is
 * clicked, which roles paint it.
 *
 * What the panel's sections hold is all here, in the section it belongs to; the studio leads each
 * with the broad controls a person reaches for first (the accent's hue, how warm the neutrals are,
 * how much contrast the ramp spans) and keeps the panel's every control beneath them.
 */
import { Column, Row } from '@we/components/solid';
import type { ThemeRole, ThemeSideName } from '@we/schema-shared';
import { applyThemeVars, parseOverrides } from '@we/schema-shared';
import { capitalise, COLOR_FAMILIES, PALETTE_HUES } from '@we/tokens';
import { createEffect, createMemo, createSignal, For, type JSX, Match, Show, Switch } from 'solid-js';

import { useEditorHost } from '../../host';
import type { EditorTheme } from '../../hostTypes';
import { ROLE_GROUPS, shortfall } from '../../themeOptions';
import {
  ACCENT_SUGGESTIONS,
  colourSummary,
  componentsSummary,
  contrastLabel,
  contrastSpan,
  cssSummary,
  depthSummary,
  hueName,
  motionSummary,
  neutralTemperature,
  shapeSummary,
  SPAN_MAX,
  SPAN_MIN,
  spanPatch,
  temperatureLabel,
  temperaturePatch,
  textureSummary,
  typeSummary,
} from '../../themeStudio';
import { FoldingSection } from '../panelKit';
import { createThemeEditor, type ThemeEditor } from '../themeEditor';
import { ControlsSheet, PhoneSheet, TypeSheet } from './previews';
import { pinnedCount, RolesTable } from './RolesTable';
import { SampleSpace } from './SampleSpace';
import { ColourDot, Ends, Field, PaintedSlider, Segmented, StudioSection } from './studioKit';

type PreviewTab = 'space' | 'controls' | 'type' | 'phone';

const HUES = `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360].map((h) => `oklch(0.65 0.15 ${h})`).join(', ')})`;
const TEMPERATURE = 'linear-gradient(90deg, oklch(0.72 0.05 250), oklch(0.8 0 0), oklch(0.86 0.06 75))';

/** Each role's name as the side panel gives it, for the inspector's rows. */
const ROLE_LABELS = new Map<string, string>(ROLE_GROUPS.flatMap((g) => g.roles.map((r) => [r.role, r.label])));

/** Themes to start from: the built-in looks, not an app's own. */
const startable = (themes: EditorTheme[]) => themes.filter((t) => !t.id.includes('--')).slice(0, 5);

// ─── Click to inspect ────────────────────────────────────────────────────────────────────────────

interface Picked {
  roles: ThemeRole[];
  corners?: { family: string; radius: string };
  /** Where the popover opens and the ring is drawn, inside the stage. */
  at: { x: number; y: number };
  ring: { left: number; top: number; width: number; height: number };
}

function pick(event: MouseEvent, stage: HTMLElement): Picked | null {
  const path = event.composedPath();
  const el = path.find((node): node is HTMLElement => node instanceof HTMLElement && !!node.dataset.paints);
  if (!el || !stage.contains(el)) return null;
  const box = stage.getBoundingClientRect();
  const own = el.getBoundingClientRect();
  const family = el.dataset.corners;
  return {
    roles: el.dataset.paints!.split(' ').filter(Boolean) as ThemeRole[],
    corners: family ? { family, radius: getComputedStyle(el).borderTopLeftRadius } : undefined,
    at: {
      x: Math.min(Math.max(8, event.clientX - box.left + 12), box.width - 248),
      y: Math.min(Math.max(8, event.clientY - box.top + 12), box.height - 220),
    },
    ring: { left: own.left - box.left, top: own.top - box.top, width: own.width, height: own.height },
  };
}

// ─── The studio ──────────────────────────────────────────────────────────────────────────────────

export function ThemeStudio() {
  const host = useEditorHost();
  const session = host.session;
  const ed = createThemeEditor({ session, followSide: false });

  const [open, setOpen] = createSignal<string>('Colour');
  const [tab, setTab] = createSignal<PreviewTab>('space');
  const [rolesOpen, setRolesOpen] = createSignal(false);
  const [focus, setFocus] = createSignal<ThemeRole | null>(null);
  const [picked, setPicked] = createSignal<Picked | null>(null);
  const [from, setFrom] = createSignal(session.editingTheme()?.name ?? '');
  const [naming, setNaming] = createSignal(false);
  const [saved, setSaved] = createSignal(false);

  const o = () => ed.overrides();
  const toggle = (name: string) => setOpen(open() === name ? '' : name);

  // A role the inspector asked for, from anywhere in the editor, lands in the roles table.
  createEffect(() => {
    const role = ed.requestedRole();
    if (!role) return;
    setRolesOpen(true);
    setFocus(role);
  });

  function goToRole(role: ThemeRole) {
    setPicked(null);
    setFocus(null);
    setRolesOpen(true);
    queueMicrotask(() => setFocus(role));
  }

  // ── The preview stage, wearing the side being edited ──
  const [stage, setStage] = createSignal<HTMLDivElement>();
  createEffect(() => {
    const el = stage();
    if (el) applyThemeVars(el, o(), { crossFade: false });
  });

  // ── Start from ──
  function startFrom(theme: EditorTheme) {
    const source = parseOverrides(theme.overrides);
    const cleared = Object.fromEntries(Object.keys(ed.stored()).map((key) => [key, undefined]));
    session.updateEditingOverrides({ ...cleared, ...source });
    session.updateEditingCss(theme.css ?? '');
    setFrom(theme.name);
    ed.saveThemeNow();
  }

  // ── The contrast check, live ──
  const findings = createMemo(() => ed.measureContrast());
  const elevation = createMemo(() => ed.measureElevation());

  async function useIt() {
    const kept = await session.saveEditingTheme();
    const id = kept?.id ?? session.editingTheme()?.id;
    session.exitThemeEditing();
    if (id) host.theme.setCurrentTheme(id);
  }

  async function saveLook() {
    await session.saveEditingTheme();
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  }

  function back() {
    session.exitThemeEditing();
    host.appearance?.open();
  }

  // ── Sides ──
  const sideOptions = () =>
    (['light', 'dark'] as ThemeSideName[]).map((side) => ({
      value: side,
      label: capitalise(side),
      icon: side === 'light' ? 'sun' : 'moon',
      title:
        ed.hasBoth() || side === ed.basePol()
          ? `Edit and preview the ${side} side`
          : `This theme has one side. Press to give it a ${side} side as well.`,
    }));
  function chooseSide(side: ThemeSideName) {
    if (ed.hasBoth()) ed.setChosenSide(side);
    else if (side !== ed.basePol()) ed.chooseSides('both');
  }

  // ── The accent ──
  const accentHue = () => o().accentHue ?? COLOR_FAMILIES.accent.hue;
  const accentFill = () => ed.familyColors().accent?.fill ?? '';

  return (
    <Show when={ed.editing()}>
      <Column
        width="100%"
        height="100%"
        bg="chrome"
        color="text"
        overflow="hidden"
        data-testid="theme-studio"
        onPointerDown={() => ed.setDragging(true)}
      >
        {ed.probe()}

        {/* ── The top bar ── */}
        <Row
          ay="center"
          gap="related"
          px="400"
          height="60px"
          flex="0 0 auto"
          borderBottom="1px solid border"
          width="100%"
        >
          <Show when={host.appearance}>
            {(appearance) => (
              <we-button variant="outline" size="sm" onClick={back}>
                <we-icon name="caret-left" />
                {appearance().label}
              </we-button>
            )}
          </Show>
          <we-icon-picker
            value={ed.editing()!.icon}
            size="sm"
            on:change={(e: CustomEvent<string>) => {
              session.updateEditingMeta({ icon: e.detail });
              ed.saveTheme();
            }}
          />
          <Show
            when={naming()}
            fallback={
              <we-button variant="bare" title="Rename this theme" onClick={() => setNaming(true)}>
                <Row ay="center" gap="tight">
                  <we-text fontSize="400" fontWeight="semibold">
                    {ed.editing()!.name}
                  </we-text>
                  <we-icon name="pencil-simple" size="xs" color="text-faint" />
                </Row>
              </we-button>
            }
          >
            <we-input
              size="sm"
              width="220px"
              value={ed.editing()!.name}
              placeholder="Theme name"
              autofocus
              on:input={(e: CustomEvent<string>) => session.updateEditingMeta({ name: e.detail })}
              on:blur={() => {
                setNaming(false);
                ed.saveTheme();
              }}
            />
          </Show>
          <we-text fontSize="150" color="text-faint">
            {ed.editing()!.isDirty ? 'Draft' : 'Saved'}
            {from() && from() !== ed.editing()!.name ? ` · from ${from()}` : ''}
          </we-text>
          <Row flex="1" />
          <we-button
            variant="ghost"
            square
            label="Undo"
            title={session.undoHint()}
            disabled={!session.canUndo()}
            onClick={() => void session.undo()}
          >
            <we-icon name="arrow-bend-up-left" />
          </we-button>
          <Segmented options={sideOptions()} value={ed.editedSide()} onChange={chooseSide} />
          <ContrastCheck editor={ed} findings={findings()} elevation={elevation()} />
          <we-button variant="outline" size="sm" onClick={() => void saveLook()}>
            {saved() ? 'Saved' : 'Save as a look'}
          </we-button>
          <we-button variant="solid" size="sm" onClick={() => void useIt()}>
            Use it
          </we-button>
          <we-button variant="ghost" square label="Close the studio" onClick={() => session.exitThemeEditing()}>
            <we-icon name="arrows-in-simple" />
          </we-button>
        </Row>

        <Row flex="1" minHeight="0" width="100%" ay="stretch">
          {/* ── The controls ── */}
          <Column width="360px" flex="0 0 auto" height="100%" borderRight="1px solid border" overflow="hidden">
            <we-scroll-area flex="1" minHeight="0" width="100%">
              <Column width="100%" gap="0">
                <Column gap="related" px="400" py="350" borderBottom="1px solid border">
                  <we-text variant="overline" color="text-muted">
                    Start from
                  </we-text>
                  <Row gap="related" wrap>
                    <For each={startable(host.theme.builtInThemes())}>
                      {(theme) => (
                        <we-button
                          size="sm"
                          r="pill"
                          variant={from() === theme.name ? 'soft' : 'outline'}
                          onClick={() => startFrom(theme)}
                        >
                          {theme.name}
                        </we-button>
                      )}
                    </For>
                    <Library themes={host.theme.allThemes()} onPick={startFrom} />
                  </Row>
                </Column>

                <StudioSection
                  title="Colour"
                  icon="palette"
                  summary={colourSummary(o())}
                  open={open() === 'Colour'}
                  onToggle={() => toggle('Colour')}
                >
                  <Field
                    label="Accent"
                    value={
                      <>
                        <Column width="12px" height="12px" r="full" styles={{ background: accentFill() }} />
                        <we-text fontSize="200" color="text-muted">
                          {hueName(accentHue())}
                        </we-text>
                      </>
                    }
                  >
                    <PaintedSlider
                      track={HUES}
                      label="Accent hue"
                      value={accentHue()}
                      min={0}
                      max={359}
                      onInput={(v) => ed.setOverride('accentHue', v)}
                      onChange={() => ed.saveTheme()}
                    />
                    <Row gap="related" ay="center">
                      <For each={ACCENT_SUGGESTIONS}>
                        {(hue) => (
                          <ColourDot
                            colour={`oklch(0.6 0.14 ${hue})`}
                            on={Math.abs(accentHue() - hue) < 8}
                            label={`${hueName(hue)} accent`}
                            onClick={() => ed.setOverrides({ accentHue: hue })}
                          />
                        )}
                      </For>
                      <we-color-picker
                        palette={[]}
                        styles={{ '--we-color-picker-swatch': '24px', '--we-color-picker-radius': '999px' }}
                        value={accentFill()}
                        title="Any colour"
                        on:preview={(e: CustomEvent) => ed.pickFamily('accent', e.detail as string, false)}
                        on:change={(e: CustomEvent) => ed.pickFamily('accent', e.detail as string, true)}
                      />
                    </Row>
                  </Field>
                  <Field
                    label="Neutrals"
                    value={
                      <we-text fontSize="200" color="text-muted">
                        {temperatureLabel(neutralTemperature(o()))}
                      </we-text>
                    }
                  >
                    <PaintedSlider
                      track={TEMPERATURE}
                      label="Neutrals, cool to warm"
                      value={Math.round(neutralTemperature(o()) * 100)}
                      min={-100}
                      max={100}
                      onInput={(v) => ed.write(temperaturePatch(v / 100))}
                      onChange={() => ed.saveTheme()}
                    />
                    <Ends start="Cool grey" end="Warm paper" />
                  </Field>
                  <Field
                    label="Contrast"
                    value={
                      <we-text fontSize="200" color="text-muted">
                        {contrastLabel(contrastSpan(o()))}
                      </we-text>
                    }
                  >
                    <we-slider
                      width="100%"
                      label="Contrast"
                      value={contrastSpan(o())}
                      min={SPAN_MIN}
                      max={SPAN_MAX}
                      on:input={(e: CustomEvent) => ed.write(spanPatch(o(), Number(e.detail)))}
                      on:change={() => ed.saveTheme()}
                    />
                    <Ends start="Soft" end="Crisp" />
                  </Field>
                  <Field
                    label="Palette"
                    value={
                      <we-text fontSize="200" color="text-muted">
                        For tags and people
                      </we-text>
                    }
                  >
                    <Row gap="tight" wrap>
                      <For each={[...PALETTE_HUES]}>
                        {(hue) => (
                          <we-color-picker
                            palette={[]}
                            styles={{ ...ed.editedPalette(), '--we-color-picker-swatch': '26px' }}
                            value={ed.familyColors()[hue]?.fill ?? ''}
                            title={capitalise(hue)}
                            on:preview={(e: CustomEvent) => ed.pickFamily(hue, e.detail as string, false)}
                            on:change={(e: CustomEvent) => ed.pickFamily(hue, e.detail as string, true)}
                          />
                        )}
                      </For>
                    </Row>
                  </Field>
                  <we-button
                    variant={rolesOpen() ? 'soft' : 'outline'}
                    width="100%"
                    onClick={() => setRolesOpen(!rolesOpen())}
                    data-testid="studio-roles-button"
                  >
                    <Row width="100%" ay="center" gap="related">
                      <we-icon name="sliders-horizontal" />
                      <we-text flex="1" textAlign="left" fontSize="200">
                        Fine-tune every colour role
                      </we-text>
                      <we-text fontSize="100" color="text-faint">
                        {pinnedCount(ed.stored()) ? `${pinnedCount(ed.stored())} changed · ` : ''}
                        {ROLE_LABELS.size}
                      </we-text>
                    </Row>
                  </we-button>
                  <FoldingSection title="Every colour family">{ed.colourSection()}</FoldingSection>
                  <FoldingSection title="Light, dark or both">{ed.sidesSection()}</FoldingSection>
                  <FoldingSection title="Base preset">{ed.basePresetSection()}</FoldingSection>
                </StudioSection>

                <Section open={open()} toggle={toggle} title="Type" icon="text-aa" summary={typeSummary(o())}>
                  {ed.typeSection()}
                </Section>
                <Section open={open()} toggle={toggle} title="Shape" icon="shapes" summary={shapeSummary(o())}>
                  <we-text variant="overline" color="text-muted">
                    Corners and strokes
                  </we-text>
                  {ed.shapeSection()}
                  <we-text variant="overline" color="text-muted" pt="300">
                    Spacing
                  </we-text>
                  {ed.spacingSection()}
                </Section>
                <Section open={open()} toggle={toggle} title="Depth" icon="stack" summary={depthSummary(o())}>
                  {ed.shadowsSection()}
                  {ed.surfaceLookSection()}
                </Section>
                <Section open={open()} toggle={toggle} title="Texture" icon="image" summary={textureSummary(o())}>
                  {ed.surfaceImagesSection()}
                </Section>
                <Section open={open()} toggle={toggle} title="Motion" icon="lightning" summary={motionSummary(o())}>
                  {ed.motionSection()}
                </Section>
                <Section
                  open={open()}
                  toggle={toggle}
                  title="Components"
                  icon="squares-four"
                  summary={componentsSummary(o())}
                >
                  {ed.componentsSection()}
                </Section>
                <Section
                  open={open()}
                  toggle={toggle}
                  title="Custom CSS"
                  icon="hash"
                  summary={cssSummary(ed.editing()?.css)}
                >
                  {ed.cssSection()}
                </Section>
              </Column>
            </we-scroll-area>
          </Column>

          {/* ── The preview ── */}
          <Column flex="1" minWidth="0" height="100%" bg="surface-sunken" px="500" pt="400" pb="500" gap="350">
            <Show
              when={!rolesOpen()}
              fallback={
                <RolesTable
                  editor={ed}
                  focus={focus()}
                  onClose={() => {
                    setRolesOpen(false);
                    setFocus(null);
                  }}
                />
              }
            >
              <Row ay="center" gap="related" width="100%">
                <Segmented<PreviewTab>
                  size="xs"
                  options={[
                    { value: 'space', label: 'Sample space' },
                    { value: 'controls', label: 'Controls' },
                    { value: 'type', label: 'Type' },
                    { value: 'phone', label: 'Phone' },
                  ]}
                  value={tab()}
                  onChange={(next) => {
                    setPicked(null);
                    setTab(next);
                  }}
                />
                <Row flex="1" />
                <we-text fontSize="150" color="text-faint">
                  {tab() === 'type'
                    ? 'Every size the theme sets text in, in order'
                    : 'Click anything to see what paints it'}
                </we-text>
              </Row>
              <Column
                flex="1"
                minHeight="0"
                width="100%"
                r="surface"
                border="1px solid border"
                shadow="lg"
                overflow="hidden"
                position="relative"
              >
                <div
                  ref={setStage}
                  data-testid="studio-stage"
                  style={{ width: '100%', height: '100%', position: 'relative' }}
                  onClick={(e) => {
                    const el = stage();
                    if (!el) return;
                    const hit = pick(e, el);
                    const now = picked();
                    // A second press on the same part puts the inspector away.
                    const same = !!hit && !!now && now.ring.top === hit.ring.top && now.ring.left === hit.ring.left;
                    setPicked(same ? null : hit);
                  }}
                >
                  <Switch>
                    <Match when={tab() === 'space'}>
                      <SampleSpace />
                    </Match>
                    <Match when={tab() === 'controls'}>
                      <ControlsSheet />
                    </Match>
                    <Match when={tab() === 'type'}>
                      <TypeSheet />
                    </Match>
                    <Match when={tab() === 'phone'}>
                      <Column width="100%" height="100%" bg="surface-sunken">
                        <PhoneSheet />
                      </Column>
                    </Match>
                  </Switch>
                  <Show when={picked()}>
                    {(p) => (
                      <Inspector
                        picked={p()}
                        colours={ed.roleColors()}
                        onRole={goToRole}
                        onCorners={() => {
                          setPicked(null);
                          setOpen('Shape');
                        }}
                      />
                    )}
                  </Show>
                </div>
              </Column>
            </Show>
          </Column>
        </Row>
      </Column>
    </Show>
  );
}

/** A studio section, folded by the one open name the studio holds. */
function Section(props: {
  open: string;
  toggle: (name: string) => void;
  title: string;
  icon: string;
  summary: string;
  children: JSX.Element;
}) {
  return (
    <StudioSection
      title={props.title}
      icon={props.icon}
      summary={props.summary}
      open={props.open === props.title}
      onToggle={() => props.toggle(props.title)}
    >
      {props.children}
    </StudioSection>
  );
}

/** Every theme the person has, to start from: the chips offer only the built-in looks. */
function Library(props: { themes: EditorTheme[]; onPick: (theme: EditorTheme) => void }) {
  let popover: (HTMLElement & { open: boolean }) | undefined;
  return (
    <we-popover
      placement="bottom-start"
      ref={((el: HTMLElement) => (popover = el as typeof popover)) as unknown as HTMLElement}
    >
      <we-button slot="trigger" size="sm" r="pill" variant="outline">
        <we-icon name="book-open" />
        Library…
      </we-button>
      <div slot="content">
        <Column
          bg="surface-raised"
          r="surface"
          p="150"
          gap="0"
          shadow="lg"
          minWidth="220px"
          maxHeight="360px"
          overflow="auto"
        >
          <For each={props.themes}>
            {(theme) => (
              <we-menu-item
                on:select={() => {
                  props.onPick(theme);
                  if (popover) popover.open = false;
                }}
              >
                <we-icon name={theme.icon || 'paint-bucket'} slot="start" />
                {theme.name}
              </we-menu-item>
            )}
          </For>
        </Column>
      </div>
    </we-popover>
  );
}

/** The contrast check in the top bar: whether every declared pair clears, and the findings on a press. */
function ContrastCheck(props: {
  editor: ThemeEditor;
  findings: ReturnType<ThemeEditor['measureContrast']>;
  elevation: string[];
}) {
  const ok = () => props.findings.length === 0;
  return (
    <we-popover placement="bottom-end">
      <we-button
        slot="trigger"
        size="sm"
        variant="soft"
        tone={ok() ? 'success' : 'warning'}
        r="pill"
        data-testid="studio-contrast"
      >
        <we-icon name={ok() ? 'check-circle' : 'warning'} />
        {ok()
          ? 'All text passes AA'
          : `${props.findings.length} contrast ${props.findings.length === 1 ? 'issue' : 'issues'}`}
      </we-button>
      <div slot="content">
        <Column bg="surface-raised" r="surface" p="surface" gap="peers" shadow="lg" width="340px">
          <we-text fontSize="200" fontWeight="semibold">
            {capitalise(props.editor.editedSide())} side
          </we-text>
          <Show
            when={props.findings.length}
            fallback={
              <we-text fontSize="200" color="text-muted">
                Every declared pair clears its threshold, on WCAG 2 and on APCA.
              </we-text>
            }
          >
            <For each={props.findings}>
              {(f) => (
                <we-text fontSize="150" color="text-muted" lineHeight="snug">
                  {f.what} —{' '}
                  {f.apcaOnly
                    ? `Lc ${shortfall(f.lc)}, needs Lc ${f.lcRequired}`
                    : `${shortfall(f.ratio, 1)}:1, needs ${f.required}:1`}
                </we-text>
              )}
            </For>
          </Show>
          <Show when={props.elevation.length}>
            <we-text fontSize="200" fontWeight="semibold" color="warning-text">
              Elevation is inverted
            </we-text>
            <For each={props.elevation}>
              {(line) => (
                <we-text fontSize="150" color="text-muted">
                  {line}
                </we-text>
              )}
            </For>
          </Show>
          <Show when={props.editor.statusCollapse() !== null}>
            <we-text fontSize="150" color="text-faint">
              Danger and success read alike to a red-green viewer.
            </we-text>
          </Show>
          {/* A preview of the person's own contrast setting, as the side panel offers; nothing in the theme changes. */}
          <Row ay="center" gap="related">
            <we-text flex="1" fontSize="200" color="text-muted">
              Preview with
            </we-text>
            <we-select
              size="sm"
              value={props.editor.contrastPreview() ?? ''}
              options={[
                { value: '', label: 'My contrast' },
                { value: 'standard', label: 'Standard' },
                { value: 'more', label: 'More' },
              ]}
              on:change={(e: CustomEvent) =>
                props.editor.setContrastPreview(((e.detail as string) || null) as 'standard' | 'more' | null)
              }
            />
          </Row>
        </Column>
      </div>
    </we-popover>
  );
}

/** What paints the part clicked: each role with its colour, and its corners, each a way to change it. */
function Inspector(props: {
  picked: Picked;
  colours: Record<string, string>;
  onRole: (role: ThemeRole) => void;
  onCorners: () => void;
}) {
  return (
    <>
      <Column
        position="absolute"
        left={`${props.picked.ring.left - 3}px`}
        top={`${props.picked.ring.top - 3}px`}
        width={`${props.picked.ring.width + 6}px`}
        height={`${props.picked.ring.height + 6}px`}
        r="surface"
        border="2px solid accent"
        pointerEvents="none"
      />
      <Column
        position="absolute"
        left={`${props.picked.at.x}px`}
        top={`${props.picked.at.y}px`}
        width="240px"
        bg="surface-raised"
        border="1px solid border"
        r="surface"
        p="200"
        gap="lines"
        shadow="lg"
        zIndex={3}
        data-testid="studio-inspector"
        onClick={(e: MouseEvent) => e.stopPropagation()}
      >
        <we-text variant="overline" color="text-muted" px="150" py="100">
          Painted by
        </we-text>
        <For each={props.picked.roles}>
          {(role) => (
            <we-button variant="ghost" size="sm" width="100%" onClick={() => props.onRole(role)}>
              <Row width="100%" ay="center" gap="related">
                <Column
                  width="18px"
                  height="18px"
                  r="100"
                  border="1px solid border"
                  // role-audit: palette — the swatch is the role's colour in the theme being edited.
                  styles={{ background: props.colours[role] ?? 'transparent' }}
                />
                <we-text flex="1" textAlign="left" fontSize="200">
                  {ROLE_LABELS.get(role) ?? role}
                </we-text>
                <we-icon name="caret-right" size="xs" color="text-faint" />
              </Row>
            </we-button>
          )}
        </For>
        <Show when={props.picked.corners}>
          {(corners) => (
            <we-button variant="ghost" size="sm" width="100%" onClick={() => props.onCorners()}>
              <Row width="100%" ay="center" gap="related">
                <we-icon name="corners-out" size="sm" color="text-muted" />
                <we-text flex="1" textAlign="left" fontSize="200">
                  Corners · {corners().radius}
                </we-text>
                <we-icon name="caret-right" size="xs" color="text-faint" />
              </Row>
            </we-button>
          )}
        </Show>
      </Column>
    </>
  );
}
