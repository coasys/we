/*
 * The assistant in the middle of a new space: the question and a field to answer in, over a moving
 * field that carries waves while a reply runs, saying under the field what it is doing — and, when
 * the space has a layout and the assistant docks, fading rather than vanishing.
 */
import { cleanup, render } from '@solidjs/testing-library';
import type { AgentConversationMessage } from '@we/backend-shared';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssistantCentred } from '../src/frameworks/solid/components/assistant/AssistantPanel';
import { StoreRegistryContext } from '../src/frameworks/solid/stores/useStore';
import type { StoreRegistry } from '../src/shared/stores/storeRegistry';

// jsdom lays nothing out, so it has no scrolling to do.
Element.prototype.scrollIntoView ??= () => {};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function mount() {
  const [centred, setCentred] = createSignal(true);
  const [listening, setListening] = createSignal<'off' | 'starting' | 'on'>('off');
  let followed: ((next: AgentConversationMessage[]) => void) | undefined;
  const assistantStore = {
    conversations: {
      list: async () => [{ ref: { id: 'c1' } }],
      follow: (_ref: unknown, cb: (next: AgentConversationMessage[]) => void) => {
        followed = cb;
        return () => {};
      },
      create: async () => ({ id: 'c1' }),
      send: async () => 'r1',
      cancel: async () => true,
      delete: async () => {},
    },
    assistantCentred: centred,
    assistantAvailable: () => true,
    canListen: () => true,
    listening,
    listenLevel: () => 0,
    heard: () => '',
    listenError: () => null,
    pendingConfirm: () => null,
    pendingChoice: () => null,
    actionsOf: () => [],
    undoState: () => undefined,
    closeAssistant: vi.fn(),
  };
  const view = render(() => (
    <StoreRegistryContext.Provider value={{ assistantStore } as unknown as Partial<StoreRegistry>}>
      <AssistantCentred />
    </StoreRegistryContext.Provider>
  ));
  const reply = (status: AgentConversationMessage['status']) =>
    followed?.([
      { id: 'u', role: 'user', text: 'A book club', createdAt: 0 },
      { id: 'a', role: 'assistant', text: '', createdAt: 1, status },
    ]);
  return { ...view, setCentred, setListening, reply };
}

const field = (container: HTMLElement) =>
  container.querySelector('[data-testid="assistant-field"]') as (HTMLElement & { pulse: boolean }) | null;
const status = (container: HTMLElement) =>
  container.querySelector('[data-testid="assistant-heard"] we-text')?.textContent?.trim();
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the centred assistant', () => {
  it('asks its question over a moving field, with the mic in the field to answer in', async () => {
    const { container } = mount();
    await settle();
    expect(container.textContent).toContain('What would you like to use this space for?');
    expect(field(container)).not.toBeNull();
    expect(field(container)!.pulse).toBe(false);
    expect(container.querySelector('[data-testid="assistant-mic"]')).not.toBeNull();
    expect((container.querySelector('we-input') as HTMLElement & { placeholder: string }).placeholder).toBe(
      'Tell me, or press the mic…',
    );
  });

  it('sends waves through the field and says it is thinking while a reply runs, and stops after', async () => {
    const { container, reply } = mount();
    await settle();
    reply('running');
    expect(field(container)!.pulse).toBe(true);
    expect(status(container)).toBe('Thinking…');
    reply('done');
    expect(field(container)!.pulse).toBe(false);
    expect(status(container)).toBe('');
  });

  it('says when it is listening', async () => {
    const { container, setListening } = mount();
    await settle();
    setListening('on');
    expect(status(container)).toBe('Listening…');
  });

  it('comes back when it is opened again after closing', () => {
    vi.useFakeTimers();
    const { container, setCentred } = mount();
    const shell = () => container.querySelector('[data-testid="assistant-centred"]') as HTMLElement | null;
    setCentred(false);
    vi.advanceTimersByTime(1000);
    expect(shell()).toBeNull();
    setCentred(true);
    expect(shell()).not.toBeNull();
    expect(shell()!.closest('[inert]')).toBeNull();
    expect(getComputedStyle(shell()!).opacity).not.toBe('0');
  });

  it('fades when it docks, out of reach at once, and is gone after', async () => {
    vi.useFakeTimers();
    const { container, setCentred } = mount();
    const shell = () => container.querySelector('[data-testid="assistant-centred"]') as HTMLElement | null;
    expect(shell()).not.toBeNull();
    setCentred(false);
    // Still drawn, fading, and taking no input while it does.
    expect(shell()).not.toBeNull();
    expect(shell()!.closest('[inert]')).not.toBeNull();
    vi.advanceTimersByTime(1000);
    expect(shell()).toBeNull();
  });
});
