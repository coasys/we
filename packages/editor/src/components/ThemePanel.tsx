import { Column } from '@we/components/solid';
import { tokenVar } from '@we/design-utils';
import { Show } from 'solid-js';

import { useEditorHost } from '../host';
import { FoldingSection, PanelScroll, PanelShell } from './panelKit';
import { createThemeEditor } from './themeEditor';

/**
 * The theme editor as a side panel: every section folded in one column, the preview pinned at the
 * top. The machinery and each section's controls are `createThemeEditor`'s, shared with the studio.
 */
export function ThemePanel() {
  const {
    editing,
    session,
    setDragging,
    previewOpen,
    setPreviewOpen,
    requestedRole,
    probe,
    nameSection,
    previewSection,
    basePresetSection,
    sidesSection,
    colourSection,
    rolesSection,
    shapeSection,
    typeSection,
    spacingSection,
    shadowsSection,
    surfaceEffectsSection,
    motionSection,
    componentsSection,
    cssSection,
  } = createThemeEditor({ session: useEditorHost().session });

  return (
    /*
      No background of its own: the dock frame paints the panel's surface — every dock is wrapped in
      a frame that sets `page` (see dockRegistry.ts).

      Any press inside the panel starts a gesture, not just one on a slider: the pickers, sliders and
      swatches are a mix of Lit primitives and native inputs, and a drag that begins on any of them
      has the same problem — see `dragging`. A press that turns out not to be a drag simply clears on
      the next pointerup.
    */
    <PanelShell title="Theme Editor" onPointerDown={() => setDragging(true)}>
      <Show
        when={editing()}
        fallback={
          <Column ax="center" ay="center" flex="1" gap="300" p="500">
            <we-icon name="paint-bucket" color="text-faint" size="xl" />
            <we-text fontSize="400" color="text-muted" textAlign="center">
              No theme selected for editing
            </we-text>
            <we-button variant="soft" size="sm" onClick={() => session.startEditing()}>
              Edit current theme
            </we-button>
          </Column>
        }
      >
        {probe()}

        <PanelScroll>
          {/*
            Sections spaced as the interpretation panel spaces its own — `500`, well clear of the `200`
            between a heading and its rows: closer, and the end of one open section and the start
            of the next read as one list.
          */}
          <Column gap="500" pb="400">
            {/* ── Name + icon ── */}
            {nameSection()}

            {/*
              ── Preview ──

              Sticky, and above every section rather than inside the Roles one.

              A theme is not a list of settings, it is a thing that looks like something, and the
              gap between the two is the whole difficulty of editing one: the panel occupies the
              side of the screen, so the app behind it is half-covered and the surface you are
              adjusting is often not on the route you happen to be on. Every control here benefits
              from somewhere to look — a hue slider and a radius slider and a shadow toggle all land
              in the same small gallery — which is why it belongs at the top rather than filed under
              the one section it was written for.

              Sticky because a preview you have scrolled past is a preview you do not have. Shape
              and Typography sit far enough down the panel that anchoring it to the top of the
              document would leave exactly the sections with the most visible effects looking at
              nothing.

              Collapsible, and remembered, because it costs real height on a narrow dock and
              somebody working on one number does not need it.
            */}
            <Column
              position="sticky"
              top="0"
              zIndex={2}
              /*
                Opaque, and the same material as the panel behind it.

                It cannot simply go transparent — being sticky, the sections scroll *under* it, and
                anything see-through would show them sliding past behind the preview. So it has to
                paint something, and the something has to be whatever the panel body is.

                **`page`, because that is what the dock frame paints** — see the note on `bg` in
                `dockRegistry.ts`. This said `surface-sunken`, which was right when it was written
                and stopped being right when the frame moved off that role; `surface-sunken` is
                `page` minus lightness, so the preview came out darker than every section under it
                and read as a well cut into the panel.

                That is the second time this drifted, and the last note here predicted it: the tie to
                the frame's choice is by hand and nothing enforces it. It still is — the frame is in
                `@we/app-shell`, which depends on this package, so the constant cannot be shared
                without inverting the dependency. Worth doing if it moves a third time.

                One case this does not follow: a *floating* panel's frame is translucent glass, and
                this band stays opaque over it. Matching that would mean reading the dock's floating
                state, which is the same import that is not available.
              */
              bg="page"
              /* A rule under it, since the sections scroll beneath it: the one divider left here. */
              borderBottom={`1px solid ${tokenVar('color', 'border')}`}
              pb="300"
            >
              <FoldingSection title="Preview" open={previewOpen} onToggle={setPreviewOpen}>
                {previewSection()}
              </FoldingSection>
            </Column>

            {/* ── Base preset ── */}
            <FoldingSection title="Base preset">{basePresetSection()}</FoldingSection>

            {/* ── Sides ── */}
            {/*
              One control for light and dark: what the theme is (light, dark), or that it carries
              both. With both, which side the panel is editing — and previewing, since a person's own
              light/dark setting is what decides which side they see.
            */}
            <FoldingSection title="Sides">{sidesSection()}</FoldingSection>

            {/* ── Colour ── */}
            {/*
              By family, the way the system is built: each family's hue, how vivid it is and where
              its fill sits, together — then the palette, then the whole theme. It was laid out by
              kind of control (every hue, then every saturation, then every lightness), which put
              one family's three settings in three places and called the accent "Brand".
            */}
            <FoldingSection title="Colour">{colourSection()}</FoldingSection>

            {/* ── Roles ── */}
            <FoldingSection title="Roles" openOn={requestedRole}>
              {rolesSection()}
            </FoldingSection>

            {/* ── Shape ── */}
            <FoldingSection title="Shape">{shapeSection()}</FoldingSection>

            {/* ── Type ── */}
            {/*
              Typefaces and how text is set, in one section: a face the theme carries only matters as a
              font choice, so it sits beside the choices it adds to.
            */}
            <FoldingSection title="Type">{typeSection()}</FoldingSection>

            {/* ── Spacing ── */}
            <FoldingSection title="Spacing">{spacingSection()}</FoldingSection>

            {/* ── Shadows ── */}
            <FoldingSection title="Shadows">{shadowsSection()}</FoldingSection>

            {/* ── Surface effects ── */}
            <FoldingSection title="Surface effects">{surfaceEffectsSection()}</FoldingSection>

            {/* ── Motion ── */}
            <FoldingSection title="Motion">{motionSection()}</FoldingSection>

            {/* ── Components ── */}
            {/*
              The narrow tier: one component set apart from its family, with the family's own keys.
              Per variant is a level further and lives in the theme's JSON (components.<name>.variants).
            */}
            <FoldingSection title="Components">{componentsSection()}</FoldingSection>

            {/* ── Custom CSS ── */}
            <FoldingSection title="Custom CSS">{cssSection()}</FoldingSection>
          </Column>
        </PanelScroll>
      </Show>
    </PanelShell>
  );
}
