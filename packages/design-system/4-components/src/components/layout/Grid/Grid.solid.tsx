export type * from './Grid.types';
import { parseAspect, solveTiling, type Tiling } from '@we/design-utils';
import { createSignal, type JSX, onCleanup, untrack } from 'solid-js';

import { createLayoutComponent } from '../createLayoutComponent';
import type { GridProps } from './Grid.types';

/**
 * Grid items only.
 *
 * Children are counted from the DOM so a `$each` over live data needs no bookkeeping, but not
 * everything inside a grid is a tile: an absolutely positioned overlay, or the tier sentinel a
 * `$surface` puts in every one of its boxes, would otherwise be solved for as if it needed a cell.
 */
const UNTILED = '[data-we-untiled], [data-we-surface-tier]';

/**
 * Measure the grid and solve for the arrangement that makes fixed-aspect children largest.
 *
 * Lives here rather than in `finalizeStyle` because it needs the element: no amount of prop
 * inspection answers "how wide did this end up". The maths is a pure function in `@we/design-utils`
 * so the call module can ask the same question about its panel without importing a component.
 *
 * `contentBoxSize`, not `getBoundingClientRect`, so padding and borders are excluded — the tracks
 * divide the content box, and solving against the border box overflows by exactly the padding.
 */
function useTiling(props: GridProps): { ref?: (el: HTMLElement) => void; style?: () => JSX.CSSProperties } {
  // Decided at creation: the ref is attached once, so a grid that starts without either never measures.
  if (untrack(() => props.childAspect === undefined && props.onMeasure === undefined)) return {};

  const [tiling, setTiling] = createSignal<Tiling>({ columns: 1, rows: 1 });
  let last: Tiling | undefined;

  const ref = (el: HTMLElement) => {
    if (typeof ResizeObserver === 'undefined') return;

    const solve = (width: number, height: number) => {
      props.onMeasure?.({ width, height });
      /*
        `template` wins, as it already does over `columns` and `minChildWidth` — a caller that has
        written its own tracks is not asking to be solved for. The measurement above still happens,
        because the reason such a caller usually has for writing its own tracks is a decision it made
        *from* the box.
      */
      if (props.childAspect === undefined || props.template) return;

      const count = [...el.children].filter((child) => !child.matches(UNTILED)).length;
      const style = getComputedStyle(el);
      // The grid's own gap, read rather than passed: a caller setting `gap="400"` should not also
      // have to tell the solver about it, and the two disagreeing is a fit that misses by a token.
      const gap = parseFloat(style.rowGap || style.gap || '0') || 0;
      const next = solveTiling(
        count,
        { width, height },
        { aspect: parseAspect(props.childAspect), gap, current: last },
      );
      if (last && last.columns === next.columns && last.rows === next.rows) return;
      last = next;
      setTiling(next);
      props.onArrange?.(next);
    };

    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentBoxSize?.[0];
      solve(box ? box.inlineSize : el.clientWidth, box ? box.blockSize : el.clientHeight);
    });
    observer.observe(el);

    // Children arriving or leaving changes the answer as much as a resize does, and no resize
    // necessarily follows — six tiles becoming five in a box nobody touched is a re-solve.
    const children = new MutationObserver(() => solve(el.clientWidth, el.clientHeight));
    children.observe(el, { childList: true });

    onCleanup(() => {
      observer.disconnect();
      children.disconnect();
    });
  };

  const style = () =>
    props.template || props.childAspect === undefined
      ? {}
      : {
          'grid-template-columns': `repeat(${tiling().columns}, 1fr)`,
          // Rows divide the box rather than being derived from content, which is what makes overflow
          // impossible however many children arrive.
          'grid-auto-rows': '1fr',
        };

  return { ref, style };
}

type Tracks = Pick<GridProps, 'template' | 'columns' | 'minChildWidth' | 'rows'>;

/** The columns a grid's props come to, or undefined where they name none. */
const columnsOf = ({ template, columns, minChildWidth }: Tracks): string | undefined =>
  template ??
  (minChildWidth
    ? `repeat(auto-fill, minmax(${minChildWidth}, 1fr))`
    : columns !== undefined
      ? `repeat(${columns}, 1fr)`
      : undefined);

const render = createLayoutComponent<GridProps>({
  defaults: { display: 'grid', gap: '400' },
  ownKeys: ['template', 'columns', 'minChildWidth', 'rows', 'childAspect', 'onArrange', 'onMeasure'],
  /*
    A grid's axes read as a row's do: `ax` across, `ay` down. Mapped as a column, `ay` became
    `justify-content`, which in a grid slides the tracks sideways, and every `ay: 'start'` written to
    keep a short cell from stretching to its row did nothing. `flex-direction` itself is ignored by a
    grid, so this changes only which axis each prop names.
  */
  direction: 'row',
  hook: useTiling,
  finalizeStyle: (style, props) => {
    // `childAspect` is deliberately absent from this chain: it is solved against the measured box,
    // so its tracks are written by the hook above, which applies last.
    // One column by default, unless the template wrote its own tracks with the `gridColumns` prop.
    const gridTemplate =
      columnsOf(props) ??
      (props.childAspect === undefined && style['grid-template-columns'] === undefined ? 'repeat(1, 1fr)' : undefined);
    return {
      ...style,
      ...(gridTemplate !== undefined && { 'grid-template-columns': gridTemplate }),
      ...(props.rows !== undefined && { 'grid-template-rows': props.rows }),
    };
  },
  tierStyle: (bag) => ({ 'grid-template-columns': columnsOf(bag), 'grid-template-rows': bag.rows }),
});

/** @superclass DesignSystemElement */
export function Grid(allProps: GridProps) {
  return render(allProps);
}
