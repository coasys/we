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
 * - **Reading the space, writing nothing.** Its queries run against the space on screen through the
 *   template's root scope, as the page's do. Where the template it draws asks for something the page
 *   does not — a query a layout card adds at the root — that is asked for on the part itself, so a
 *   change that brings its own data is drawn with it.
 */
import { previewPart } from '@shared/previewPart';
import { resolveParts } from '@shared/registries/moduleParts';
import { templateBag } from '@shared/registries/templateBag';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { templateScope } from '@solid/registries/templateScope';
import { expandViewSlots, type SchemaNode } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { createMemo, createSignal, onCleanup, onMount, useContext } from 'solid-js';

import { StoreRegistryContext } from '../stores/useStore';

/** How wide the part is laid out before it is scaled: about the width of a page's content. */
const LAYOUT_WIDTH = 720;

export interface TemplatePreviewProps {
  /** The whole template the part is in, as it would be. */
  template: SchemaNode;
  /** The permanent id of the node to draw. Absent: the whole template. */
  node?: string;
  /** The tallest the drawing may be, in pixels of the card. Taller parts are cut off at the bottom. */
  maxHeight?: number;
  /** How wide the part is laid out before scaling. */
  layoutWidth?: number;
  /** A theme to draw it in, by id, rather than the one on screen. */
  theme?: string;
}

export function TemplatePreview(props: TemplatePreviewProps) {
  const stores = useContext(StoreRegistryContext);
  const layoutWidth = () => props.layoutWidth ?? LAYOUT_WIDTH;
  const [width, setWidth] = createSignal(0);
  const [height, setHeight] = createSignal(0);
  let outer: HTMLDivElement | undefined;
  let inner: HTMLDivElement | undefined;

  onMount(() => {
    const observer = new ResizeObserver(() => {
      if (outer) setWidth(outer.clientWidth);
      if (inner) setHeight(inner.offsetHeight);
    });
    if (outer) observer.observe(outer);
    if (inner) observer.observe(inner);
    onCleanup(() => observer.disconnect());
  });

  const scale = () => (width() ? Math.min(1, width() / layoutWidth()) : 0);

  const body = createMemo(() => {
    const bag = templateBag();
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
    return node ? RenderSchema({ node, stores: bag, registry: componentRegistry, scope: templateScope() }) : null;
  });

  return (
    <div
      ref={outer}
      data-testid="template-preview"
      aria-hidden="true"
      style={{
        position: 'relative',
        width: '100%',
        height: `${Math.min(height() * scale(), props.maxHeight ?? 220)}px`,
        overflow: 'hidden',
        'pointer-events': 'none',
      }}
    >
      <div
        ref={inner}
        // Nothing in it is pressed, focused or read: the card around it is the control.
        {...{ inert: true }}
        style={{
          position: 'absolute',
          top: '0',
          left: '0',
          width: `${layoutWidth()}px`,
          transform: `scale(${scale()})`,
          'transform-origin': 'top left',
          visibility: scale() ? 'visible' : 'hidden',
        }}
      >
        {body()}
      </div>
    </div>
  );
}

export default TemplatePreview;
