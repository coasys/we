/*
 * The assistant over a new space: the space's top, the question and a field to answer in, over a
 * moving field that carries waves while a reply runs, saying under the field what it is doing — and,
 * when the space has a layout and the assistant docks, closing into its panel rather than vanishing.
 * The panel is the same screen: the same top, field and question.
 */
import { cleanup, render } from '@solidjs/testing-library';
import type { AgentConversationMessage } from '@we/backend-shared';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssistantCentred, AssistantPanel } from '../src/frameworks/solid/components/assistant/AssistantPanel';
import { StoreRegistryContext } from '../src/frameworks/solid/stores/useStore';
import type { StoreRegistry } from '../src/shared/stores/storeRegistry';

// jsdom lays nothing out, so it has no scrolling to do.
Element.prototype.scrollIntoView ??= () => {};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

interface Trace {
  shown: () => boolean;
  has: (id: string) => boolean;
  copyReply: (id: string) => Promise<boolean>;
  copyConversation: (id: string) => Promise<boolean>;
}

type Conversations = Record<string, (...args: never[]) => unknown> & {
  list: () => Promise<{ ref: { id: string } }[]>;
};

function mount(
  where: 'centred' | 'docked' = 'centred',
  options: { trace?: Trace; centred?: boolean; space?: string; conversations?: Conversations } = {},
) {
  const [centred, setCentred] = createSignal(options.centred ?? true);
  const [listening, setListening] = createSignal<'off' | 'starting' | 'on'>('off');
  let followed: ((next: AgentConversationMessage[]) => void) | undefined;
  // One port for every space, as the store has: given, to mount a second space on the first's.
  const conversations: Conversations = options.conversations ?? {
    list: async () => [{ ref: { id: 'c1' } }],
    follow: (_ref: unknown, cb: (next: AgentConversationMessage[]) => void) => {
      followed = cb;
      return () => {};
    },
    create: async () => ({ id: 'c1' }),
    send: async () => 'r1',
    cancel: async () => true,
    delete: async () => {},
  };
  const assistantStore = {
    conversations,
    assistantCentred: centred,
    openingQuestion: () => (centred() ? "What's this space for?" : 'What would you like to change?'),
    ...(options.trace ? { trace: options.trace } : {}),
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
  // A signal, as the store's is: the panel can stay mounted while another space is opened under it.
  const [space, setSpace] = createSignal(options.space ?? 'space-1');
  const datasetStore = { currentDataset: () => ({ id: space() }) };
  // What a layout card draws on: none of these offers one.
  const templateStore = { currentTemplate: undefined };
  const view = render(() => (
    <StoreRegistryContext.Provider
      value={{ assistantStore, datasetStore, templateStore } as unknown as Partial<StoreRegistry>}
    >
      {where === 'centred' ? (
        <AssistantCentred>
          <AssistantPanel centred>{top()}</AssistantPanel>
        </AssistantCentred>
      ) : (
        <AssistantPanel>{top()}</AssistantPanel>
      )}
    </StoreRegistryContext.Provider>
  ));
  const reply = (status: AgentConversationMessage['status']) =>
    followed?.([
      { id: 'u', role: 'user', text: 'A book club', createdAt: 0 },
      { id: 'a', role: 'assistant', text: '', createdAt: 1, status },
    ]);
  return { ...view, setCentred, setListening, setSpace, reply, conversations };
}

/** What the host gives the panel as its top: the space's name, its people and the call. */
const top = () => <span data-testid="space-top">Book club</span>;

const field = (container: HTMLElement) =>
  container.querySelector('[data-testid="assistant-field"]') as (HTMLElement & { pulse: boolean }) | null;
const status = (container: HTMLElement) =>
  container.querySelector('[data-testid="assistant-heard"] we-text')?.textContent?.trim();
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the centred assistant', () => {
  it('asks its question over a moving field, with the mic in the field to answer in', async () => {
    const { container } = mount();
    await settle();
    expect(container.textContent).toContain("What's this space for?");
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

  it('carries the top of the space above the question', async () => {
    const { container } = mount();
    await settle();
    const drawn = container.querySelector('[data-testid="assistant-top"] [data-testid="space-top"]');
    expect(drawn?.textContent).toBe('Book club');
  });

  it('is the same screen in its panel: the top, the field and the field to answer in', async () => {
    const { container } = mount('docked');
    await settle();
    expect(container.querySelector('[data-testid="space-top"]')?.textContent).toBe('Book club');
    expect(field(container)).not.toBeNull();
    expect(container.querySelector('[data-testid="assistant-mic"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="assistant-centred"]')).toBeNull();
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

  // Drawn over the window while it goes, so looked for in the document rather than where it was mounted.
  const shell = () => document.querySelector('[data-testid="assistant-centred"]') as HTMLElement | null;

  it('closes into its panel when it docks, out of reach at once, and is gone after', async () => {
    vi.useFakeTimers();
    const { setCentred } = mount();
    expect(shell()).not.toBeNull();
    setCentred(false);
    // Still drawn, closing, and taking no input while it does.
    expect(shell()).not.toBeNull();
    expect(shell()!.closest('[inert]')).not.toBeNull();
    vi.advanceTimersByTime(2000);
    expect(shell()).toBeNull();
  });

  /*
    The edit that ends a new space's centred assistant remounts the space's layout, the cover with it,
    so the cover that leaves is a fresh one that has never been centred. It used to start hidden, and
    the assistant vanished rather than moving into its panel.
  */
  it('still leaves from where it was when the layout is remounted under it', async () => {
    vi.useFakeTimers();
    const first = mount();
    expect(shell()).not.toBeNull();
    first.unmount();
    expect(shell()).toBeNull();
    mount('centred', { centred: false });
    expect(shell()).not.toBeNull();
    expect(shell()!.closest('[inert]')).not.toBeNull();
    vi.advanceTimersByTime(2000);
    expect(shell()).toBeNull();
    // Gone for good: a later layout in the same space does not bring it back.
    mount('centred', { centred: false });
    expect(shell()).toBeNull();
  });
});

describe('a conversation belongs to its space', () => {
  // What the conversation says: each line is markdown, which keeps its text in its own shadow root.
  const said = (container: HTMLElement) =>
    [...container.querySelectorAll('we-markdown')].map((el) => (el as HTMLElement & { content: string }).content);

  it('does not carry one space’s conversation into a new space', async () => {
    const first = mount('docked', { space: 'book-club' });
    await settle();
    first.reply('done');
    expect(said(first.container)).toContain('A book club');
    first.unmount();

    // A new space has no conversation: it asks its own question, with nothing from the last one.
    first.conversations.list = async () => [];
    const fresh = mount('centred', { space: 'garden', conversations: first.conversations });
    await settle();
    expect(said(fresh.container)).toEqual([]);
    expect(fresh.container.textContent).toContain("What's this space for?");
  });

  it('shows the conversation of the space it is in when another space is opened under it', async () => {
    const docked = mount('docked', { space: 'book-club' });
    await settle();
    docked.reply('done');
    expect(said(docked.container)).toContain('A book club');

    // The garden has a conversation of its own; the panel stays open as the person moves to it.
    let asked = '';
    docked.conversations.list = async () => [{ ref: { id: 'garden-1' } }];
    docked.conversations.follow = (ref: { id: string }, cb: (next: AgentConversationMessage[]) => void) => {
      asked = ref.id;
      cb([{ id: 'g', role: 'user', text: 'A community garden', createdAt: 0 }]);
      return () => {};
    };
    docked.setSpace('garden');
    await settle();
    expect(asked).toBe('garden-1');
    expect(said(docked.container)).toEqual(['A community garden']);
  });
});

describe('the trace, a developer feature', () => {
  const trace = (shown: boolean): Trace => ({
    shown: () => shown,
    has: (id) => id === 'a',
    copyReply: vi.fn(async () => true),
    copyConversation: vi.fn(async () => true),
  });
  const copyButtons = (container: HTMLElement) => container.querySelectorAll('[data-testid="assistant-copy-trace"]');

  it('offers to copy a finished reply it kept, and the whole conversation, while developer tools are on', async () => {
    const t = trace(true);
    const { container, reply } = mount('docked', { trace: t });
    await settle();
    reply('running');
    expect(copyButtons(container)).toHaveLength(0);
    reply('done');
    expect(copyButtons(container)).toHaveLength(1);
    (copyButtons(container)[0] as HTMLElement).click();
    expect(t.copyReply).toHaveBeenCalledWith('a');
    (container.querySelector('[data-testid="assistant-copy-traces"]') as HTMLElement).click();
    expect(t.copyConversation).toHaveBeenCalledWith('c1');
  });

  it('offers nothing while developer tools are off, or in a build without the trace', async () => {
    for (const options of [{ trace: trace(false) }, {}]) {
      const { container, reply, unmount } = mount('docked', options);
      await settle();
      reply('done');
      expect(copyButtons(container)).toHaveLength(0);
      expect(container.querySelector('[data-testid="assistant-copy-traces"]')).toBeNull();
      unmount();
    }
  });
});
