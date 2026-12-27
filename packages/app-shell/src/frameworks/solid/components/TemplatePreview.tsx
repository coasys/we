/**
 * One part of a template, drawn small: as it would look on the page, scaled down to fit a card.
 *
 * For a choice the person makes by seeing it — a layout the assistant offers, a part kept in their
 * library — rather than by reading a name. It draws the node it is given out of the template it is
 * given, with the space's own data, through the same renderer and the same bag as the page:
 *
 * - **Laid out at the page's width, then scaled.** A card 300px wide reflows a list into one column
 *   that the page would never show; the preview lays the part out at `layoutWidth` and shrinks the
 *   drawing, so what is seen is what would be there.
 * - **Inert.** Nothing in it can be pressed, focused or read out (`inert`): it is a picture of the
 *   part, and the card around it is what is pressed. A press inside one would act on the space for
 *   something nobody has picked yet.
 *   `interactive` lifts that for a part that only draws: a chart can be hovered and a graph dragged,
 *   while a part that does anything (`$invoke`) stays a picture, since its press would act on the space.
 * - **Reading the space, writing nothing.** Its queries run against the space on screen through the
 *   template's root scope, as the page's do. Where the template it draws asks for something the page
 *   does not — a query a layout card adds at the root — that is asked for on the part itself, so a
 *   change that brings its own data is drawn with it.
 * - **A component it cannot draw stands in quietly.** A view in the library may use a component its
 *   module brings, and that module is not on here: the graph, the globe. A preview is a picture, so
 *   such a component is drawn as a plain box with its name, not the page's "unknown component" error,
 *   and nothing heavy is loaded for a card.
 * - **Drawn when it is about to be seen, a few a frame.** Until a card comes near the screen it holds
 *   a placeholder in its place, and then it takes its turn (`drawSoon`), so a grid of forty does not
 *   lock the page while all forty lay out.
 */
import { type DrawnBox, drawnBox } from '@shared/drawnBox';
import { previewPart } from '@shared/previewPart';
import { resolveParts } from '@shared/registries/moduleParts';
import { templateBag } from '@shared/registries/templateBag';
import { sampleBag, type SamplePerson } from '@shared/sampleBag';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { templateScope } from '@solid/registries/templateScope';
import { expandViewSlots, type SchemaNode } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { createMemo, createSignal, onCleanup, onMount, Show, useContext } from 'solid-js';

import { StoreRegistryContext } from '../stores/useStore';
import { drawSoon } from './drawQueue';

/** How wide the part is laid out before it is scaled: about the width of a page's content. */
const LAYOUT_WIDTH = 720;
/**
 * When a drawing is looked at again, in milliseconds from when it is mounted and from when it comes
 * into view: its components load as they are drawn, and a chart draws only once it can be seen. One
 * showing nothing at the first look is called empty, and is taken back if a later look finds it drawn.
 */
const LOOKS_MS = [800, 2500, 6000];
/** How far outside the screen a card starts drawing, so it is drawn by the time it scrolls in. */
const DRAW_AHEAD = '300px';
/** The placeholder's height where the drawing's own is not known yet, in pixels. */
const PLACEHOLDER_HEIGHT = 160;

/** A component no module here brings, drawn as a box with its name, where the real one would be. */
function StandIn(props: { type: string }) {
  return (
    <div
      data-stand-in={props.type}
      style={{
        height: '180px',
        display: 'grid',
        'place-items': 'center',
        background: 'var(--we-role-surface-sunken)',
        border: '1px dashed var(--we-role-border)',
        'border-radius': 'var(--we-radius-400)',
        color: 'var(--we-role-text-faint)',
        font: 'inherit',
      }}
    >
      {props.type.replace(/View$|Host$/, '').replace(/([a-z])([A-Z])/g, '$1 $2')}
    </div>
  );
}

/**
 * The app's components, and for any capitalised name it does not have, a stand-in. Lower-case names
 * are left to the renderer, which refuses an element a template may not mount.
 */
const previewRegistry = new Proxy(componentRegistry, {
  get(target, key) {
    const found = Reflect.get(target, key) as unknown;
    if (found || typeof key !== 'string' || !/^[A-Z]/.test(key)) return found;
    return (props: Record<string, unknown>) => StandIn({ ...props, type: key });
  },
  has(target, key) {
    return Reflect.has(target, key) || (typeof key === 'string' && /^[A-Z]/.test(key));
  },
});

export interface TemplatePreviewProps {
  /** The whole template the part is in, as it would be. */
  template: SchemaNode;
  /** The permanent id of the node to draw. Absent: the whole template. */
  node?: string;
  /** The tallest the drawing may be, in pixels of the card. Taller parts are cut off at the bottom. */
  maxHeight?: number;
  /** How wide the part is laid out before scaling. 0: as wide as the room it is given, so not scaled. */
  layoutWidth?: number;
  /** Cut to what is drawn, in the middle, rather than showing the page's empty side. */
  fitContent?: boolean;
  /** Let a part that only draws be hovered and scrolled. One that does anything stays a picture. */
  interactive?: boolean;
  /** Said in place of a drawing that shows nothing. */
  empty?: string;
  /** A theme to draw it in, by id, rather than the one on screen. */
  theme?: string;
  /**
   * The people its example rows are by and about, the first standing for whoever is looking. Without
   * them a row's author is somebody this space has never met, and is drawn as a pattern with no name.
   */
  people?: readonly SamplePerson[];
  /** With `people`, the name of the space it is drawn as being in. */
  space?: string;
}

export function TemplatePreview(props: TemplatePreviewProps) {
  const stores = useContext(StoreRegistryContext);
  const [width, setWidth] = createSignal(0);
  const [drawn, setDrawn] = createSignal<DrawnBox | null>(null);
  const [settled, setSettled] = createSignal(false);
  // Whether its turn to be drawn has come. Where nothing can say what is on screen, at once.
  const [due, setDue] = createSignal(typeof IntersectionObserver === 'undefined');
  const layoutWidth = () => props.layoutWidth || (props.layoutWidth === 0 ? width() : LAYOUT_WIDTH);
  const [height, setHeight] = createSignal(0);
  let outer: HTMLDivElement | undefined;
  let inner: HTMLDivElement | undefined;

  onMount(() => {
    const measure = () => {
      if (outer) setWidth(outer.clientWidth);
      if (!inner) return;
      setHeight(inner.offsetHeight);
      if (props.fitContent || props.empty) setDrawn(drawnBox(inner));
    };
    const observer = new ResizeObserver(measure);
    if (outer) observer.observe(outer);
    if (inner) observer.observe(inner);
    // What is drawn can change without the size changing: a chart arriving in the box kept for it.
    const looks = new Set<ReturnType<typeof setTimeout>>();
    const look = () => {
      for (const wait of LOOKS_MS)
        looks.add(
          setTimeout(() => {
            if (settled() && drawn()?.marked) return;
            measure();
            setSettled(true);
          }, wait),
        );
    };
    // The looks start once it is drawn: before that there is nothing to call empty.
    if (due()) look();
    let unqueue: (() => void) | undefined;
    const near =
      outer && !due()
        ? new IntersectionObserver(
            (entries) => {
              if (!entries.some((entry) => entry.isIntersecting)) return;
              near?.disconnect();
              unqueue = drawSoon(() => {
                setDue(true);
                look();
              });
            },
            { rootMargin: DRAW_AHEAD },
          )
        : undefined;
    if (outer) near?.observe(outer);
    const seen =
      outer && typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            if (due() && entries.some((entry) => entry.isIntersecting)) look();
          })
        : undefined;
    if (outer) seen?.observe(outer);
    onCleanup(() => {
      observer.disconnect();
      near?.disconnect();
      seen?.disconnect();
      unqueue?.();
      looks.forEach(clearTimeout);
    });
  });

  const box = () => (props.fitContent && drawn()) || { left: 0, right: layoutWidth() };
  const scale = () => (width() && layoutWidth() ? Math.min(1, width() / (box().right - box().left)) : 0);
  // Narrower than its room once cut, the drawing stands in the middle of it.
  const shift = () => (width() - (box().right - box().left) * scale()) / 2 - box().left * scale();
  const isEmpty = () => Boolean(props.empty) && settled() && (!drawn()?.marked || height() === 0);
  const pressable = () => Boolean(props.interactive) && !JSON.stringify(props.template).includes('"$invoke"');

  const body = createMemo(() => {
    if (!due()) return null;
    const lent = templateBag();
    const bag = lent && props.people?.length ? sampleBag(lent, props.people, props.space) : lent;
    const page = stores?.templateStore?.currentTemplate as SchemaNode | undefined;
    const part = previewPart(props.template, props.node, page);
    if (!bag || !part) return null;
    const expanded = resolveParts(expandViewSlots(part, stores?.spaceStore?.slotViewPool?.() ?? []));
    const drawn = Array.isArray(expanded) ? expanded[0] : expanded;
    // In another theme, on that theme's own ground: a node names its theme as a template's may.
    const node =
      drawn && props.theme
        ? ({
            type: 'Column',
            theme: { themeName: props.theme },
            props: { bg: 'page', p: '400' },
            children: [drawn],
          } as SchemaNode)
        : drawn;
    return node ? RenderSchema({ node, stores: bag, registry: previewRegistry, scope: templateScope() }) : null;
  });

  return (
    <div
      ref={outer}
      data-testid="template-preview"
      aria-hidden={pressable() || isEmpty() ? undefined : 'true'}
      style={{
        position: 'relative',
        width: '100%',
        height: !due()
          ? `${Math.min(PLACEHOLDER_HEIGHT, props.maxHeight ?? PLACEHOLDER_HEIGHT)}px`
          : isEmpty()
            ? 'auto'
            : `${Math.min(height() * scale(), props.maxHeight ?? 220)}px`,
        overflow: 'hidden',
        'pointer-events': pressable() ? 'auto' : 'none',
      }}
    >
      <Show when={!due()}>
        <we-skeleton animation="wave" width="100%" height="100%" r="0" />
      </Show>
      <Show when={isEmpty()}>
        <we-text variant="footnote" color="text-muted" textAlign="center" p="400" tag="p">
          {props.empty}
        </we-text>
      </Show>
      <div
        ref={inner}
        // Nothing in it is pressed, focused or read: the card around it is the control.
        {...{ inert: !pressable() }}
        style={{
          position: 'absolute',
          top: '0',
          left: `${props.fitContent ? shift() : 0}px`,
          width: `${layoutWidth()}px`,
          // Left out at full size, where a chart reads the pointer against its own unscaled box.
          transform: scale() === 1 ? undefined : `scale(${scale()})`,
          'transform-origin': 'top left',
          visibility: scale() && !isEmpty() ? 'visible' : 'hidden',
        }}
      >
        {body()}
      </div>
    </div>
  );
}

export default TemplatePreview;
