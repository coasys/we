/*
 * The assistant over a new space: the space's top, the question and a field to answer in, over a
 * moving field that carries waves while a reply runs, saying under the field what it is doing — and,
 * when the space has a layout and the assistant docks, closing into its panel rather than vanishing.
 * The panel is the same screen, with where it is and which conversation as its top.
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
  options: {
    trace?: Trace;
    centred?: boolean;
    chat?: { id: string } | null;
    conversations?: Conversations;
    notices?: Record<string, 'unread' | 'waiting'>;
  } = {},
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
  // The conversation on screen, as the store says: given, to show another under the panel.
  const [chat, setChat] = createSignal<{ id: string } | null>(options.chat === undefined ? { id: 'c1' } : options.chat);
  const notices = options.notices ?? {};
  // Words a template offered, for the field to take.
  const [draftOffered, setDraftOffered] = createSignal('');
  const assistantStore = {
    conversations,
    place: () => 'space-1',
    places: () => [
      { id: 'personal', name: 'Personal', here: false, busy: false },
      {
        id: 'space-1',
        name: 'Book club',
        here: true,
        busy: false,
        ...(notices['space-1'] ? { notice: notices['space-1'] } : {}),
      },
      { id: 'garden', name: 'Garden', here: false, busy: true, ...(notices.garden ? { notice: notices.garden } : {}) },
    ],
    choosePlace: vi.fn(),
    chats: () =>
      ['c1', 'c2'].map((id, i) => ({
        ref: { id },
        label: i === 0 ? 'A book club' : '',
        createdAt: i,
        busy: false,
        ...(notices[id] ? { notice: notices[id] } : {}),
      })),
    chatInView: chat,
    chooseChat: vi.fn(),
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
    draftOffered,
    takeDraft: () => {
      const draft = draftOffered();
      setDraftOffered('');
      return draft;
    },
  };
  // The space the cover is up in.
  const datasetStore = { currentDataset: () => ({ id: 'space-1' }) };
  // What a layout card draws on: none of these offers one.
  const templateStore = { currentTemplate: undefined };
  // Not full screen: the side column of places and conversations is not drawn.
  const layoutStore = { panelMaximised: () => false, toggleMaximiseDock: vi.fn() };
  const view = render(() => (
    <StoreRegistryContext.Provider
      value={{ assistantStore, datasetStore, templateStore, layoutStore } as unknown as Partial<StoreRegistry>}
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
  return { ...view, setCentred, setListening, setChat, setDraftOffered, reply, conversations, assistantStore };
}

/** What the host gives the panel as its top: the space's name, its people and the call. */
const top = () => <span data-testid="space-top">Book club</span>;

const liveStep = (container: HTMLElement) => container.querySelector('[data-testid="assistant-live-step"]');
const status = (container: HTMLElement) =>
  container.querySelector('[data-testid="assistant-heard"] we-text')?.textContent?.trim();
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the centred assistant', () => {
  it('asks its question on a flat ground, with an example answer and the mic in the field', async () => {
    const { container } = mount();
    await settle();
    expect(container.textContent).toContain("What's this space for?");
    expect(container.querySelector('we-network-field')).toBeNull();
    expect(container.querySelector('[data-testid="assistant-mic"]')).not.toBeNull();
    expect((container.querySelector('we-input') as HTMLElement & { placeholder: string }).placeholder).toBe(
      'A housing co-op of 14 households that shares chores and repairs…',
    );
  });

  it('shows the step it is on with working dots while a reply runs, and folds it after', async () => {
    const { container, reply } = mount();
    await settle();
    reply('running');
    expect(liveStep(container)).not.toBeNull();
    expect(container.textContent).toContain('thinking');
    reply('done');
    expect(liveStep(container)).toBeNull();
    expect(status(container)).toBe('');
  });

  it('carries the top of the space above the question', async () => {
    const { container } = mount();
    await settle();
    const drawn = container.querySelector('[data-testid="assistant-top"] [data-testid="space-top"]');
    expect(drawn?.textContent).toBe('Book club');
  });

  it('is the same screen in its panel, with where it is and which conversation as its top', async () => {
    const { container, assistantStore } = mount('docked');
    await settle();
    expect(container.querySelector('[data-testid="space-top"]')).toBeNull();
    const places = [...container.querySelectorAll('[data-testid="assistant-place"]')];
    expect(places.map((p) => p.textContent?.trim())).toEqual(['Personal', 'Book club', 'Garden']);
    expect(
      [...container.querySelectorAll('[data-testid="assistant-chat"] we-text')].map((t) => t.textContent?.trim()),
    ).toEqual(['A book club', 'New conversation']);
    expect(container.querySelector('[data-testid="assistant-mic"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="assistant-centred"]')).toBeNull();

    (places[2] as HTMLElement).click();
    expect(assistantStore.choosePlace).toHaveBeenCalledWith('garden');
    (container.querySelector('[data-testid="assistant-new-chat"]') as HTMLElement).click();
    expect(assistantStore.chooseChat).toHaveBeenCalledWith(null);
    (container.querySelector('[data-testid="assistant-close"]') as HTMLElement).click();
    expect(assistantStore.closeAssistant).toHaveBeenCalled();
  });

  it('marks a conversation and a place with news, more strongly where it waits on the person', async () => {
    const { container } = mount('docked', { notices: { c2: 'unread', garden: 'waiting' } });
    await settle();
    const marks = (selector: string) =>
      [...container.querySelectorAll(`${selector} [data-testid="assistant-notice"]`)].map((m) =>
        m.getAttribute('data-notice'),
      );
    expect(marks('[data-testid="assistant-chat"]')).toEqual(['unread']);
    expect(marks('[data-testid="assistant-place"][data-place="garden"]')).toEqual(['waiting']);
    expect(marks('[data-testid="assistant-place"][data-place="space-1"]')).toEqual([]);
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

describe('a body for each conversation', () => {
  // What the conversation says: each line is markdown, which keeps its text in its own shadow root.
  const said = (container: HTMLElement) =>
    [...container.querySelectorAll('we-markdown')].map((el) => (el as HTMLElement & { content: string }).content);

  it('starts a new conversation with nothing from the last one', async () => {
    const first = mount('docked');
    await settle();
    first.reply('done');
    expect(said(first.container)).toContain('A book club');
    first.unmount();

    // A new one: its own question, with nothing from the last.
    const fresh = mount('centred', { chat: null, conversations: first.conversations });
    await settle();
    expect(said(fresh.container)).toEqual([]);
    expect(fresh.container.textContent).toContain("What's this space for?");
  });

  it('puts words a template offered in its field, to read and send, and takes them once', async () => {
    const view = mount('docked', { chat: null });
    await settle();
    view.setDraftOffered('Who waters on Tuesdays?');
    // Taken a frame later, by the body whose field is on the page.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await settle();
    const input = view.container.querySelector('[data-testid="assistant-input"]') as HTMLElement & { value: string };
    expect(input.value).toBe('Who waters on Tuesdays?');
    expect(view.assistantStore.draftOffered()).toBe('');
    expect(said(view.container)).toEqual([]);
  });

  it('shows the conversation on screen when another is shown under it: another tab, place or space', async () => {
    const docked = mount('docked');
    await settle();
    docked.reply('done');
    expect(said(docked.container)).toContain('A book club');

    let asked = '';
    docked.conversations.follow = (ref: { id: string }, cb: (next: AgentConversationMessage[]) => void) => {
      asked = ref.id;
      cb([{ id: 'g', role: 'user', text: 'A community garden', createdAt: 0 }]);
      return () => {};
    };
    docked.setChat({ id: 'garden-1' });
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
