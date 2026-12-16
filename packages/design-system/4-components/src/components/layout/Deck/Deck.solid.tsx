import { tokenVar } from '@we/design-utils';
import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';

export type * from './Deck.types';
import type { DeckMove, DeckProps, DeckView } from './Deck.types';

/** How far a finger must travel sideways, more than downwards, before a stack takes it as a swipe. */
const SWIPE_PX = 40;

/** What a swipe starting on it would take from: a control that is dragged, or a player's own scrubber. */
const NOT_A_SWIPE = 'input, textarea, select, audio, video, [role="slider"], we-slider, [data-deck-keep-pointer]';

/** Pause every recording and film inside `root`, looking into the shadow roots of the elements that draw them. */
export function pausePlaying(root: ParentNode | undefined | null): void {
  if (!root) return;
  for (const media of root.querySelectorAll('audio, video')) (media as HTMLMediaElement).pause?.();
  for (const node of root.querySelectorAll('*')) {
    const shadow = node.shadowRoot;
    if (shadow) pausePlaying(shadow);
  }
}

/**
 * A finite collection: every item laid out to scan (a spread), or one at a time to swipe or step
 * through (a stack), with one control between the two.
 *
 * Code rather than a fragment because it owns what a template cannot: which item is in view, the
 * swipe and the arrow keys, stopping what was playing in the item left behind, and the end. A deck
 * always ends — it has a count, an order and a last item — and says so with `endText` rather than
 * loading forever.
 *
 * The items are ordinary nodes, one per top-level child, so the deck draws whatever a template puts
 * in it: cards, photos, steps.
 */
export function Deck(props: DeckProps) {
  const [ownView, setOwnView] = createSignal<DeckView>('spread');
  const [ownIndex, setOwnIndex] = createSignal(0);
  const [count, setCount] = createSignal(0);
  let items: HTMLDivElement | undefined;

  const view = () => props.view ?? ownView();
  const index = () => Math.min(Math.max(0, props.index ?? ownIndex()), Math.max(0, count() - 1));
  const atEnd = () => count() > 0 && index() >= count() - 1;
  const gap = () => tokenVar('space', props.gap ?? '400', '1rem', 'gap');

  // The items are whatever the template drew: counted from the DOM, as a Grid counts its tiles.
  onMount(() => {
    const el = items;
    if (!el) return;
    const recount = () => setCount(el.children.length);
    recount();
    const observer = new MutationObserver(recount);
    observer.observe(el, { childList: true });
    onCleanup(() => observer.disconnect());
  });

  // In a stack, every item but the one in view is set aside; a spread shows them all.
  createEffect(() => {
    const el = items;
    if (!el) return;
    const stack = view() === 'stack';
    const current = index();
    count();
    [...el.children].forEach((child, k) => {
      child.toggleAttribute('data-deck-away', stack && k !== current);
      child.toggleAttribute('data-deck-current', stack && k === current);
    });
  });

  function moveTo(next: number) {
    const total = count();
    if (!total) return;
    const to = Math.min(Math.max(0, next), total - 1);
    const from = index();
    if (to === from) return;
    pausePlaying(items?.children[from]);
    setOwnIndex(to);
    const move: DeckMove = { index: to, count: total, atEnd: to === total - 1 };
    props.onMove?.(move);
    if (move.atEnd) props.onEnd?.(move);
  }

  function switchView(next: DeckView) {
    if (next === view()) return;
    if (next === 'spread') pausePlaying(items?.children[index()]);
    setOwnView(next);
    props.onViewChange?.(next);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (view() !== 'stack') return;
    if (event.key === 'ArrowRight') moveTo(index() + 1);
    else if (event.key === 'ArrowLeft') moveTo(index() - 1);
    else return;
    event.preventDefault();
  }

  let start: { x: number; y: number; id: number } | null = null;
  function onPointerDown(event: PointerEvent) {
    if (view() !== 'stack') return;
    const fromControl = event.composedPath().some((node) => node instanceof Element && node.matches(NOT_A_SWIPE));
    start = fromControl ? null : { x: event.clientX, y: event.clientY, id: event.pointerId };
  }
  function onPointerUp(event: PointerEvent) {
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    start = null;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) <= Math.abs(dy)) return;
    moveTo(index() + (dx < 0 ? 1 : -1));
  }

  return (
    <section
      class={`we-deck ${props.class ?? ''}`}
      data-view={view()}
      aria-label={props.label}
      style={{ gap: gap(), ...props.styles }}
    >
      <Show when={props.showViewToggle ?? true}>
        <div class="we-deck__views" role="group" aria-label="How to lay it out">
          <we-button
            size="sm"
            variant={view() === 'spread' ? 'solid' : 'ghost'}
            aria-current={view() === 'spread' ? 'true' : undefined}
            onClick={() => switchView('spread')}
          >
            {props.spreadLabel ?? 'Spread'}
          </we-button>
          <we-button
            size="sm"
            variant={view() === 'stack' ? 'solid' : 'ghost'}
            aria-current={view() === 'stack' ? 'true' : undefined}
            onClick={() => switchView('stack')}
          >
            {props.stackLabel ?? 'One at a time'}
          </we-button>
        </div>
      </Show>

      <div
        ref={items}
        class="we-deck__items"
        tabIndex={view() === 'stack' ? 0 : undefined}
        aria-roledescription={view() === 'stack' ? 'carousel' : undefined}
        style={{
          gap: gap(),
          '--we-deck-min-item': props.minItemWidth ?? '160px',
          '--we-deck-stack-width': props.stackWidth ?? '26rem',
        }}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (start = null)}
      >
        {props.children}
      </div>

      <Show when={view() === 'stack' && count() > 0}>
        <div class="we-deck__pager">
          <we-button
            size="sm"
            square
            variant="ghost"
            aria-label="Previous"
            disabled={index() === 0}
            onClick={() => moveTo(index() - 1)}
          >
            <we-icon name="caret-left" />
          </we-button>
          <we-text fontSize="200" color="text-muted" aria-live="polite">
            {`${index() + 1} of ${count()}`}
          </we-text>
          <we-button
            size="sm"
            square
            variant="ghost"
            aria-label="Next"
            disabled={atEnd()}
            onClick={() => moveTo(index() + 1)}
          >
            <we-icon name="caret-right" />
          </we-button>
        </div>
      </Show>

      <Show when={props.endText && (view() === 'spread' ? count() > 0 : atEnd())}>
        <we-text class="we-deck__end" fontSize="300" color="text-muted">
          {props.endText}
        </we-text>
      </Show>
    </section>
  );
}
