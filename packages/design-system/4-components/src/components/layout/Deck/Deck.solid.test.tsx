/**
 * What a deck promises: one item in view in a stack, a count that is true, an end it will not pass,
 * and silence from whatever was playing in the item it left.
 */
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Deck, pausePlaying } from './Deck.solid';
import type { DeckProps } from './Deck.types';

let dispose: (() => void) | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host?.remove();
  host = undefined;
});

function mount(props: Partial<DeckProps>, count = 3) {
  host = document.createElement('div');
  document.body.append(host);
  dispose = render(
    () => (
      <Deck {...props}>
        {Array.from({ length: count }, (_, k) => (
          <div class="item">item {k + 1}</div>
        ))}
      </Deck>
    ),
    host,
  );
  const items = () => [...host!.querySelectorAll<HTMLElement>('.item')];
  return {
    items,
    shown: () =>
      items()
        .filter((item) => !item.hasAttribute('data-deck-away'))
        .map((item) => item.textContent),
    text: () => host!.textContent ?? '',
    stage: () => host!.querySelector<HTMLElement>('.we-deck__items')!,
    key: (key: string) =>
      host!.querySelector('.we-deck__items')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Deck', () => {
  it('shows every item in a spread', async () => {
    const deck = mount({ view: 'spread' });
    await flush();
    expect(deck.shown()).toEqual(['item 1', 'item 2', 'item 3']);
    expect(deck.text()).not.toContain('1 of 3');
  });

  it('shows one item at a time in a stack, with a true count', async () => {
    const deck = mount({ view: 'stack' });
    await flush();
    expect(deck.shown()).toEqual(['item 1']);
    expect(deck.text()).toContain('1 of 3');
  });

  it('steps with the arrow keys and stops at both ends', async () => {
    const onMove = vi.fn();
    const onEnd = vi.fn();
    const deck = mount({ view: 'stack', onMove, onEnd, endText: 'That is every card.' });
    await flush();
    deck.key('ArrowLeft');
    expect(onMove).not.toHaveBeenCalled();
    deck.key('ArrowRight');
    deck.key('ArrowRight');
    expect(deck.shown()).toEqual(['item 3']);
    expect(onEnd).toHaveBeenCalledWith({ index: 2, count: 3, atEnd: true });
    expect(deck.text()).toContain('That is every card.');
    deck.key('ArrowRight');
    expect(onMove).toHaveBeenCalledTimes(2);
    expect(deck.shown()).toEqual(['item 3']);
  });

  it('says the end in a stack only at the last item', async () => {
    const deck = mount({ view: 'stack', endText: 'The end.' });
    await flush();
    expect(deck.text()).not.toContain('The end.');
  });

  it('takes a sideways swipe as a step and a scroll as nothing', async () => {
    const deck = mount({ view: 'stack' });
    await flush();
    const press = (type: string, x: number, y: number) =>
      deck
        .stage()
        .dispatchEvent(
          Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), { pointerId: 1 }),
        );
    press('pointerdown', 200, 100);
    press('pointerup', 100, 110);
    expect(deck.shown()).toEqual(['item 2']);
    press('pointerdown', 200, 100);
    press('pointerup', 150, 300);
    expect(deck.shown()).toEqual(['item 2']);
  });

  it('follows new items as the template adds them', async () => {
    const deck = mount({ view: 'stack' }, 2);
    await flush();
    expect(deck.text()).toContain('1 of 2');
    const extra = document.createElement('div');
    extra.className = 'item';
    deck.stage().append(extra);
    await flush();
    expect(deck.text()).toContain('1 of 3');
    expect(extra.hasAttribute('data-deck-away')).toBe(true);
  });
});

describe('pausePlaying', () => {
  it('pauses media in the tree and inside open shadow roots', () => {
    const root = document.createElement('div');
    const audio = document.createElement('audio');
    const player = document.createElement('div');
    const video = document.createElement('video');
    player.attachShadow({ mode: 'open' }).append(video);
    root.append(audio, player);
    const paused: string[] = [];
    audio.pause = () => paused.push('audio');
    video.pause = () => paused.push('video');
    pausePlaying(root);
    expect(paused.sort()).toEqual(['audio', 'video']);
  });
});
