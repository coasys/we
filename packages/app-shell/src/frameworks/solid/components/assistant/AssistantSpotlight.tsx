/**
 * The assistant's spotlight: a ring round the part of the screen it is pointing at, the rest dimmed,
 * and its few words beside it.
 *
 * Drawn over the app by the host, finding what it lights up by the marks the renderer already puts
 * on the page — a template node's `data-we-node-id`, a named node's `data-we-key` — so no component
 * has to take part. Above every panel and the rail, and below the top layer, where a safety prompt
 * opens: nothing the assistant points at can cover a question that must be answered.
 *
 * It takes no pointer: the person can press what is lit straight away. Any press, or a few seconds,
 * puts it out. Something that is not on screen is not lit at all, and the store is told, so the
 * assistant's next reply does not claim to be showing something nobody can see.
 */
import { THEME_SCOPE_ATTRIBUTE } from '@shared/stores/ThemeStore';
import { tokenVar } from '@we/design-utils';
import { EDIT_SURFACE_ATTR } from '@we/schema-shared';
import { createEffect, createSignal, onCleanup, Show } from 'solid-js';

import { pointSelector } from '../../../../shared/assistant/screenActions';
import type { Pointing } from '../../../../shared/stores/AssistantStore';
import { useStore } from '../../stores/useStore';
import { readOnPhone, readPage } from './pageLook';

/** How long the spotlight stays without a press. */
const SHOWN_MS = 7000;
/** How long to wait for a part that is still being drawn — a view the assistant has just made. */
const FIND_MS = 2000;
const PAD = 6;

function selectorOf(pointing: Pointing): { selector: string; nth?: number } | undefined {
  if ('node' in pointing.what) return { selector: `[data-we-node-id="${CSS.escape(pointing.what.node)}"]` };
  return pointSelector(pointing.what.target);
}

/**
 * The element drawn for `el`: itself, or the first drawn element under it. A template node's mark is
 * on its wrapper, which is `display: contents` and has no box of its own, so what is drawn is under
 * it, a wrapper or two down where nodes nest. Measured on the wrapper, every node read as not on screen.
 */
function drawn(el: Element, depth = 3): Element | null {
  const box = el.getBoundingClientRect();
  if (box.width > 0 && box.height > 0) return el;
  if (depth === 0) return null;
  for (const child of el.children) {
    const found = drawn(child, depth - 1);
    if (found) return found;
  }
  return null;
}

/**
 * The first match that is drawn: a node used twice is lit where it can be seen. With `nth`, that one
 * of the matches only: the rail's module buttons share a key and are told apart by their order.
 */
function find({ selector, nth }: { selector: string; nth?: number }): Element | null {
  const all = [...document.querySelectorAll(selector)];
  if (nth !== undefined) {
    const el = all[nth];
    return el ? drawn(el) : null;
  }
  for (const el of all) {
    const shown = drawn(el);
    if (shown) return shown;
  }
  return null;
}

export function AssistantSpotlight() {
  const assistant = useStore('assistantStore');
  const [box, setBox] = createSignal<DOMRect | null>(null);

  // Lent here because the spotlight is always up while the assistant is, and already reads the page.
  onCleanup(
    assistant.providePageReader((phone) => {
      const page = document.querySelector<HTMLElement>(`[${THEME_SCOPE_ATTRIBUTE}][${EDIT_SURFACE_ATTR}]`);
      return page ? (phone ? readOnPhone(page) : readPage(page)) : null;
    }),
  );

  createEffect(() => {
    const pointing = assistant.pointing();
    setBox(null);
    if (!pointing) return;
    const selector = selectorOf(pointing);
    const began = performance.now();
    let frame = 0;
    let target: Element | null = null;
    let reported = false;
    const track = () => {
      target = target?.isConnected ? target : selector ? find(selector) : null;
      if (target) {
        if (!reported) {
          reported = true;
          target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          assistant.pointingFound(true);
        }
        setBox(target.getBoundingClientRect());
      } else if (!reported && performance.now() - began > FIND_MS) {
        assistant.pointingFound(false);
        return;
      }
      frame = requestAnimationFrame(track);
    };
    frame = requestAnimationFrame(track);
    const timer = setTimeout(() => assistant.dismissPointing(), SHOWN_MS);
    const press = () => assistant.dismissPointing();
    window.addEventListener('pointerdown', press, { capture: true });
    onCleanup(() => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      window.removeEventListener('pointerdown', press, { capture: true });
    });
  });

  return (
    <Show when={assistant.pointing() && box()}>
      {(lit) => {
        const below = () => lit().bottom + 64 < window.innerHeight;
        return (
          <div
            data-testid="assistant-spotlight"
            style={{ position: 'fixed', inset: '0', 'pointer-events': 'none', 'z-index': '2147483000' }}
          >
            <div
              style={{
                position: 'fixed',
                left: `${lit().left - PAD}px`,
                top: `${lit().top - PAD}px`,
                width: `${lit().width + PAD * 2}px`,
                height: `${lit().height + PAD * 2}px`,
                'border-radius': tokenVar('radius', '400'),
                'box-shadow': `0 0 0 3px ${tokenVar('color', 'focus')}, 0 0 0 9999px rgb(0 0 0 / 0.35)`,
                transition: 'left 160ms ease, top 160ms ease, width 160ms ease, height 160ms ease',
              }}
            />
            <Show when={assistant.pointing()?.label}>
              <div
                style={{
                  position: 'fixed',
                  left: `${Math.max(8, Math.min(lit().left, window.innerWidth - 280))}px`,
                  top: below() ? `${lit().bottom + PAD + 10}px` : undefined,
                  bottom: below() ? undefined : `${window.innerHeight - lit().top + PAD + 10}px`,
                  'max-width': '260px',
                  padding: `${tokenVar('space', '200')} ${tokenVar('space', '300')}`,
                  'border-radius': tokenVar('radius', '300'),
                  background: tokenVar('color', 'surface-inverse'),
                  color: tokenVar('color', 'on-inverse'),
                  'box-shadow': tokenVar('shadow', '300'),
                }}
              >
                <we-text fontSize="200" fontWeight="600" color="inherit">
                  {assistant.pointing()?.label}
                </we-text>
              </div>
            </Show>
          </div>
        );
      }}
    </Show>
  );
}

export default AssistantSpotlight;
