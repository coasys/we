/**
 * The studio's small parts: a segmented choice, a labelled field, a folding section with its summary,
 * and a slider over a painted track. Design-system primitives throughout, sized by the theme's own
 * steps, so the studio's chrome follows the theme the person wears.
 */
import { Column, Row } from '@we/components/solid';
import { componentPartVar } from '@we/tokens';
import { For, type JSX, Show } from 'solid-js';

/** One choice of several, side by side — the settings panel's light/dark segments, in Solid. */
export function Segmented<T extends string>(props: {
  options: { value: T; label?: string; icon?: string; title?: string; disabled?: boolean }[];
  value: T | undefined;
  onChange: (value: T) => void;
  size?: 'xs' | 'sm';
}) {
  return (
    <Row gap="lines" p="050" r="control" border="1px solid border" bg="page" role="group" flex="0 0 auto">
      <For each={props.options}>
        {(option) => (
          <we-button
            size={props.size ?? 'sm'}
            variant={props.value === option.value ? 'soft' : 'ghost'}
            aria-pressed={props.value === option.value ? 'true' : 'false'}
            title={option.title ?? ''}
            disabled={option.disabled ?? false}
            onClick={() => props.onChange(option.value)}
          >
            <Show when={option.icon}>
              <we-icon name={option.icon} />
            </Show>
            {option.label}
          </we-button>
        )}
      </For>
    </Row>
  );
}

/** A control under its label, with what it is set to on the right of the label. */
export function Field(props: { label: string; value?: JSX.Element; children: JSX.Element }) {
  return (
    <Column gap="tight" width="100%">
      <Row ay="center" ax="between" gap="related" width="100%">
        <we-text fontSize="200" color="text">
          {props.label}
        </we-text>
        <Show when={props.value}>
          <Row ay="center" gap="tight">
            {props.value}
          </Row>
        </Show>
      </Row>
      {props.children}
    </Column>
  );
}

/** The words at each end of a slider. */
export function Ends(props: { start: string; end: string }) {
  return (
    <Row ax="between" width="100%">
      <we-text fontSize="100" color="text-faint">
        {props.start}
      </we-text>
      <we-text fontSize="100" color="text-faint">
        {props.end}
      </we-text>
    </Row>
  );
}

/** The parts a slider paints its track with, made clear so a gradient behind it shows. */
const CLEAR_TRACK = {
  [componentPartVar('slider', 'track', 'fill')]: 'transparent',
  [componentPartVar('slider', 'range', 'fill')]: 'transparent',
};

/**
 * A slider over a painted track — the hue wheel, cool to warm. The paint is a background, so it is a
 * picture of what the slider chooses rather than a colour the chrome wears.
 */
export function PaintedSlider(props: {
  track: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  label: string;
  onInput: (value: number) => void;
  onChange: () => void;
}) {
  return (
    <Column position="relative" width="100%" ay="center">
      <Column
        position="absolute"
        left="0"
        right="0"
        height="8px"
        r="pill"
        // role-audit: palette — the track is a picture of the values the slider chooses.
        styles={{ background: props.track }}
      />
      <we-slider
        width="100%"
        label={props.label}
        value={props.value}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        styles={CLEAR_TRACK}
        on:input={(e: CustomEvent) => props.onInput(Number(e.detail))}
        on:change={() => props.onChange()}
      />
    </Column>
  );
}

/**
 * A section of the studio's column: its icon, its name and a summary of where it stands, folding open
 * to its controls. One is open at a time — the caller holds which.
 */
export function StudioSection(props: {
  title: string;
  icon: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: JSX.Element;
}) {
  return (
    <Column width="100%" borderBottom="1px solid border" bg={props.open ? 'page' : undefined} flex="0 0 auto">
      <we-button
        variant="bare"
        width="100%"
        expanded={props.open}
        onClick={() => props.onToggle()}
        attr:data-studio-section={props.title}
      >
        <Row width="100%" ay="center" gap="related" px="400" py="200">
          <we-icon name={props.icon} size="sm" color="text-muted" />
          <we-text fontSize="250" color="text">
            {props.title}
          </we-text>
          <we-text flex="1" minWidth="0" fontSize="150" color="text-faint" textAlign="right" truncate>
            {props.open ? '' : props.summary}
          </we-text>
          <we-icon name={props.open ? 'caret-down' : 'caret-right'} size="xs" color="text-faint" />
        </Row>
      </we-button>
      <Show when={props.open}>
        <Column gap="400" px="400" pb="400" pt="100" width="100%">
          {props.children}
        </Column>
      </Show>
    </Column>
  );
}

/** A round button that is a colour: a suggestion to press. */
export function ColourDot(props: { colour: string; on?: boolean; label: string; onClick: () => void }) {
  return (
    <we-button variant="bare" label={props.label} title={props.label} onClick={() => props.onClick()}>
      <Column
        width="24px"
        height="24px"
        r="full"
        // role-audit: palette — a suggestion is the colour it suggests.
        styles={{
          background: props.colour,
          'box-shadow': props.on ? '0 0 0 2px var(--we-role-page), 0 0 0 4px var(--we-role-text)' : 'none',
        }}
      />
    </we-button>
  );
}
