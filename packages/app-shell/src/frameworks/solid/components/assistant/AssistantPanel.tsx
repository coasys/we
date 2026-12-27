/**
 * The assistant — a conversation and the field to talk to it in, over a moving field.
 *
 * Drawn in two places by the same body, and looking the same in both: over the whole of a new space,
 * where the conversation is all there is (`AssistantCentred`), and as a panel at the right edge
 * everywhere else. The store decides which (`assistantCentred`); this draws either. Over a new space
 * its top is the space's (its name, who is here, the call), the schema it is given as children; in
 * the panel its top is where it is and which conversation (`AssistantTabs`).
 *
 * Reads the conversation through `assistantStore.conversations`, the port the AI chat reads a
 * node's conversations through, and draws a reply the way the chat does: its steps as they happen,
 * then its words. Beneath a reply, the ways to what it made ("Show me") and its Undo; above the
 * field, a question the reply is waiting on, or the options it has put in front of the person.
 * In the field, a mic: what is said shows under it as it is heard, and goes after a pause.
 */
import { allMarks, currentPointer, liveView, onLiveViewChanged } from '@shared/liveView';
import type { Choice } from '@we/agent-tools';
import type { AgentConversationMessage, AgentConversationRef } from '@we/backend-shared';
import { Column, Row } from '@we/components/solid';
import { tokenVar } from '@we/design-utils';
import type { SchemaNode } from '@we/schema-shared';
import type { JSX } from 'solid-js';
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, onMount, Show, untrack } from 'solid-js';
import { Portal } from 'solid-js/web';

import type { LayoutEditing } from '../../../../shared/assistant/screenActions';
import { ASSISTANT_DOCK_ID } from '../../../../shared/registries/shellDocks';
import { PERSONAL } from '../../../../shared/stores/AssistantStore';
import { useStore } from '../../stores/useStore';
import { askBefore, replyRunning, unfinishedWords } from '../chat/chatState';
import { CursorTrails, type TrailMark } from '../CursorTrails';
import { TemplatePreview } from '../TemplatePreview';
import { AssistantHeader, NoticeDot, pageWords } from './AssistantHeader';
import { openerFor } from './opener';
import { ReplySteps } from './ReplySteps';
import { changesSummary } from './stepKinds';

/*
  The hand-over from the centred assistant to its panel, shared by the two places one body is drawn.
  While the cover moves it is laid out as the panel is (`moving`), so the two look alike where they
  meet and are swapped by a short fade rather than a jump. `docked` is the panel's element, which the
  cover measures to know how far to move: its box comes out of the dock lanes' layout, so it is read
  rather than predicted.
*/
const [moving, setMoving] = createSignal(false);
const [docked, setDocked] = createSignal<HTMLElement>();
/**
 * Each conversation as last shown, so a body mounted afresh — the cover remounted with the layout,
 * the panel opening as the cover leaves, a tab pressed again — starts with it rather than empty for
 * a moment.
 */
const lastSeen = new Map<string, AgentConversationMessage[]>();
/*
  The cover's box while it is up, and the space it is up in. Kept here rather than in the cover,
  because the change that ends a new space's centred assistant — its template's first edit — also
  remounts the space's whole layout, the cover with it: the cover that mounts next has to know it was
  up, and where, to leave from there rather than not appear at all.
*/
let lastCover: { space: string; box: DOMRect } | undefined;

/**
 * The trail behind this agent's pointer over the panel, while the pointer is shared.
 *
 * The live layer draws it over the space's content, and only there: a point outside the content is
 * not shared, since a peer has nothing at that place to see it against. Beside the space, the panel is
 * where the pointer goes most, and the trail stopping at its edge read as a fault. So the panel draws
 * the same trail for itself, from the pointer as it crosses it; nothing about it is shared.
 *
 * Whether the pointer is shared is the live module's, and all the host sees of it is whether this
 * agent's own trail is among the marks. Gone while the pointer is over the content, sharing is off;
 * gone because the pointer left the content, it is as it last was. (Sharing turned off while the
 * pointer is over the panel leaves its trail here until the pointer crosses the content again.)
 */
function OwnTrail() {
  const [registered, setRegistered] = createSignal(0);
  onCleanup(onLiveViewChanged(() => setRegistered((n) => n + 1)));
  const [shared, setShared] = createSignal(false);
  createEffect(() => {
    registered();
    if (allMarks(liveView).some((mark) => mark.trailOnly)) setShared(true);
    else if (currentPointer(liveView)) setShared(false);
  });
  const [at, setAt] = createSignal<TrailMark | null>(null);
  let layer!: HTMLDivElement;
  onMount(() => {
    const onMove = (event: PointerEvent) => {
      const box = layer.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width;
      const y = (event.clientY - box.top) / box.height;
      setAt(
        x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { id: 'own', left: `${x * 100}%`, top: `${y * 100}%`, easeMs: 0 } : null,
      );
    };
    document.addEventListener('pointermove', onMove, { capture: true, passive: true });
    onCleanup(() => document.removeEventListener('pointermove', onMove, { capture: true }));
  });
  return (
    <div
      ref={layer}
      aria-hidden="true"
      style={{ position: 'absolute', inset: '0', 'pointer-events': 'none', 'z-index': '1' }}
    >
      <CursorTrails marks={() => (shared() && at() ? [at()!] : [])} />
    </div>
  );
}

/** A reply's words onto the clipboard; whether they went. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** When a conversation began, as a list says it: "today", "2 days ago", "last week". */
function ago(at: number, now = Date.now()): string {
  const days = Math.floor((now - at) / 86_400_000);
  if (days < 1) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'last week';
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/**
 * The assistant, for the conversation on screen: a body of its own for each, made afresh when another
 * is shown — another tab, another place, another space opened under the panel. A body reads its
 * conversation as it is made, and the docked panel stays mounted throughout, so a body kept across a
 * switch went on showing, and sending to, the last one.
 */
export function AssistantPanel(props: { centred?: boolean; children?: JSX.Element }) {
  const assistant = useStore('assistantStore');
  // By id, so a new body is made only when the conversation is another: `null` is a new one, per place.
  const key = createMemo(() => `${assistant.place()}:${assistant.chatInView()?.id ?? ''}`);
  const at = createMemo(() => ({ key: key(), chat: untrack(assistant.chatInView) }));
  return (
    <Show when={at()} keyed>
      {(here) => (
        <AssistantPanelBody chat={here.chat} centred={props.centred}>
          {props.children}
        </AssistantPanelBody>
      )}
    </Show>
  );
}

function AssistantPanelBody(props: { chat: AgentConversationRef | null; centred?: boolean; children?: JSX.Element }) {
  const assistant = useStore('assistantStore');
  const templateStore = useStore('templateStore');
  const layoutStore = useStore('layoutStore');
  /**
   * The panel full screen: places and conversations beside the thread. Its own placement, not
   * `panelMaximised`, which answers only for a panel over the whole window — and this one's full
   * screen stops at the app's rail (`fullScreen: 'app'`).
   */
  const fullScreen = () => !props.centred && !!layoutStore?.dockPlacement?.()[ASSISTANT_DOCK_ID]?.maximised;
  /** Laid out over the whole space, unless it is on its way into the panel. */
  const centred = () => !!props.centred && !moving();
  const port = assistant.conversations;
  // Read once: a body is made again for another conversation (`AssistantPanel`), never moved to it.
  const ref = untrack(() => props.chat);
  const [messages, setMessages] = createSignal<AgentConversationMessage[]>((ref && lastSeen.get(ref.id)) ?? []);
  const [draft, setDraft] = createSignal('');
  const [failed, setFailed] = createSignal<string | null>(null);
  let input: HTMLElement | undefined;
  /*
    Words a template offered (`shell.openAssistantWith`), put in the field to read and send. Taken a
    frame later, and only by a body whose field is on the page then: offering them starts a new
    conversation, which makes a new body, and a body made but not shown can be there too. Either
    saw the offer first and took the words with it, leaving the field on screen empty.
  */
  createEffect(() => {
    if (!assistant.draftOffered()) return;
    requestAnimationFrame(() => {
      if (disposed || !input?.isConnected || !untrack(assistant.draftOffered)) return;
      setDraft(assistant.takeDraft());
      input.focus();
    });
  });
  let stop: (() => void) | undefined;
  let end: HTMLDivElement | undefined;
  let disposed = false;
  let sending = false;

  onMount(() => {
    if (!ref) return;
    stop = port.follow(ref, (latest) => {
      setMessages(latest);
      lastSeen.set(ref.id, latest);
      requestAnimationFrame(() => end?.scrollIntoView({ block: 'end' }));
    });
  });
  onCleanup(() => {
    disposed = true;
    stop?.();
  });

  const running = createMemo(() => replyRunning(messages()));
  /** What the last Undo put back, under the reply it undid. */
  const [undid, setUndid] = createSignal<{ id: string; said: string } | null>(null);

  async function undo(messageId: string) {
    const said = await assistant.undoReply(messageId);
    if (!disposed) setUndid({ id: messageId, said });
  }

  async function send(text = draft().trim()) {
    if (sending || running() || !text) return;
    sending = true;
    setFailed(null);
    setDraft('');
    try {
      /*
        A new conversation is made with the first thing asked in it, titled with the question it
        answers, which it then shows as its first line (`createConversation`). Made, it is the one on
        screen, so the panel makes a body for it, which follows the reply sent here.
      */
      const current = ref ?? (await port.create({ title: assistant.openingQuestion() }));
      await port.send(current, text);
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : String(cause));
      setDraft(text);
    } finally {
      sending = false;
    }
  }

  /* A developer's: what each reply did, in full, to paste where it is being worked out. */
  const traced = (id: string) => !!assistant.trace?.shown() && assistant.trace.has(id);
  const [copiedNow, setCopiedNow] = createSignal<string | null>(null);
  async function copied(copying: Promise<boolean>, what: string) {
    if (!(await copying) || disposed) return;
    setCopiedNow(what);
    setTimeout(() => copiedNow() === what && setCopiedNow(null), 1500);
  }

  /* ── Pieces ────────────────────────────────────────────────────────────── */

  const lastId = () => messages()[messages().length - 1]?.id;
  /** Said after "Assistant" over a reply: what it is doing, while it is the last one. */
  const replyState = (message: AgentConversationMessage) => {
    if (message.id !== lastId() || message.status !== 'running') return '';
    return assistant.pendingConfirm() || assistant.pendingChoice() ? 'waiting on you' : 'thinking';
  };
  const stepsIn = (message: AgentConversationMessage) => (message.role === 'assistant' ? (message.steps ?? []) : []);

  const resultCard = (message: () => AgentConversationMessage) => {
    const actions = () => assistant.actionsOf(message().id);
    const undoable = () => assistant.undoState(message().id) === 'available' && message().status !== 'running';
    const changed = () => changesSummary(stepsIn(message()));
    return (
      <Show when={message().role === 'assistant' && (actions().length > 0 || assistant.undoState(message().id))}>
        <Row
          gap="300"
          ay="center"
          wrap
          p="300"
          r="500"
          bg="surface"
          border={`1px solid ${tokenVar('color', 'border')}`}
          data-testid="assistant-result"
        >
          <we-icon-tile
            name={assistant.undoState(message().id) === 'undone' ? 'arrow-u-up-left' : 'sparkle'}
            tone="accent"
          />
          <Column gap="0" flex="1" minWidth="160px">
            <we-text fontSize="200" fontWeight="medium" truncate>
              {actions()[0]?.label ?? (assistant.undoState(message().id) === 'undone' ? 'Undone' : 'Changes made')}
            </we-text>
            <Show when={assistant.undoState(message().id) === 'undone' ? true : changed()}>
              <we-text variant="footnote" color="text-muted">
                {assistant.undoState(message().id) === 'undone'
                  ? undid()?.id === message().id
                    ? undid()!.said
                    : 'Put back as it was.'
                  : changed()}
              </we-text>
            </Show>
          </Column>
          <Row gap="150" flexShrink="0">
            <For each={actions()}>
              {(action, index) => (
                <we-button size="sm" variant="outline" onClick={() => assistant.runAction(action)}>
                  <we-icon slot="start" name="eye" size="xs" />
                  {index() === 0 && actions().length === 1 ? 'Show me' : action.label}
                </we-button>
              )}
            </For>
            <Show when={undoable()}>
              <we-button
                size="sm"
                variant="outline"
                data-testid="assistant-undo"
                disabled={running()}
                onClick={() => void undo(message().id)}
              >
                <we-icon slot="start" name="arrow-u-up-left" size="xs" />
                Undo
              </we-button>
            </Show>
          </Row>
        </Row>
      </Show>
    );
  };

  /** Quiet, under a finished reply: copy its words, ask it again, and (for a developer) its trace. */
  const replyTools = (message: () => AgentConversationMessage) => (
    <Show when={message().role === 'assistant' && message().status !== 'running'}>
      <Row gap="050" ml="-100">
        <we-tooltip content={copiedNow() === `words:${message().id}` ? 'Copied' : 'Copy'} placement="bottom">
          <we-button
            variant="bare"
            size="xs"
            square
            color="text-faint"
            aria-label="Copy the reply"
            onClick={() => void copied(copyText(message().text), `words:${message().id}`)}
          >
            <we-icon name={copiedNow() === `words:${message().id}` ? 'check' : 'copy'} size="xs" />
          </we-button>
        </we-tooltip>
        <Show when={askBefore(messages(), message().id) && message().id === lastId()}>
          <we-tooltip content="Try again" placement="bottom">
            <we-button
              variant="bare"
              size="xs"
              square
              color="text-faint"
              aria-label="Try again"
              disabled={running()}
              onClick={() => void send(askBefore(messages(), message().id))}
            >
              <we-icon name="arrows-clockwise" size="xs" />
            </we-button>
          </we-tooltip>
        </Show>
        <Show when={traced(message().id)}>
          <we-button
            size="xs"
            variant="ghost"
            color="text-muted"
            data-testid="assistant-copy-trace"
            onClick={() => void copied(assistant.trace!.copyReply(message().id), message().id)}
          >
            <we-icon name={copiedNow() === message().id ? 'check' : 'bug'} size="xs" />
            {copiedNow() === message().id ? 'Copied' : 'Copy trace'}
          </we-button>
        </Show>
      </Row>
    </Show>
  );

  const messageList = () => (
    // By position: a message read again is a new object, and redrawing it would fold its steps.
    <Index each={messages()}>
      {(message) => (
        <Show
          when={message().role === 'assistant'}
          fallback={
            /* What the person said: a small raised bubble on the right. */
            <Column
              alignSelf="flex-end"
              maxWidth="85%"
              px="350"
              py="250"
              r="500"
              bg="surface-raised"
              border={`1px solid ${tokenVar('color', 'border')}`}
            >
              <we-markdown content={message().text} markdownGap="200" fontSize="200" />
            </Column>
          }
        >
          {/* A reply: the mark, then its steps folded to a line, then its words as a document. */}
          <Column gap="250" width="100%" data-testid="assistant-reply">
            <Row ay="center" gap="200">
              <AssistantMark />
              <we-text fontSize="200" fontWeight="medium">
                Assistant
              </we-text>
              <Show when={replyState(message())}>
                <we-text variant="footnote" color="text-faint">
                  · {replyState(message())}
                </we-text>
              </Show>
            </Row>
            <Show when={stepsIn(message()).length > 0 || message().status === 'running'}>
              <ReplySteps
                steps={stepsIn(message())}
                running={message().status === 'running' && replyState(message()) !== 'waiting on you'}
              />
            </Show>
            <Show when={message().text.trim()}>
              <we-markdown content={message().text} markdownGap="300" fontSize="200" />
            </Show>
            {resultCard(message)}
            <Show when={message().status && message().status !== 'done' && message().status !== 'running'}>
              <Row ay="center" gap="200" wrap>
                <we-text variant="footnote" color={message().status === 'failed' ? 'danger-text' : 'text-muted'}>
                  {message().error
                    ? `${unfinishedWords(message().status!)}: ${message().error}`
                    : unfinishedWords(message().status!)}
                </we-text>
                <Show when={askBefore(messages(), message().id)}>
                  <we-button variant="ghost" size="xs" onClick={() => void send(askBefore(messages(), message().id))}>
                    Send again
                  </we-button>
                </Show>
              </Row>
            </Show>
            {replyTools(message)}
          </Column>
        </Show>
      )}
    </Index>
  );

  /*
    What the running reply waits on, above the field, in amber: a yes or no (the person's, never the
    model's), or options to pick from, numbered, where 1 to 9 on the keyboard picks one.
  */
  const waitingCard = (question: string, testid: string, body: JSX.Element) => (
    <Column
      gap="250"
      p="300"
      r="500"
      bg="surface"
      border={`1px solid ${tokenVar('color', 'warning-border')}`}
      flexShrink="0"
      width="100%"
      maxHeight="60%"
      overflowY="auto"
      data-testid={testid}
    >
      <Row gap="250" ay="start">
        <AssistantMark />
        <we-text fontSize="200" flex="1">
          {question}
        </we-text>
      </Row>
      {body}
    </Column>
  );

  const confirmCard = () => (
    <Show when={assistant.pendingConfirm()}>
      {(asking) =>
        waitingCard(
          asking().question,
          'assistant-confirm',
          <Column gap="150">
            <NumberedOption n={1} onPick={() => assistant.answerConfirm(true)}>
              Yes
            </NumberedOption>
            <NumberedOption n={2} onPick={() => assistant.answerConfirm(false)}>
              No
            </NumberedOption>
          </Column>,
        )
      }
    </Show>
  );

  /*
    What a card draws above its words: a layout as it would look, or the page as it is in a theme. A
    card with neither is words on a numbered row.
  */
  const pictureOf = (choice: Choice): Picture | undefined => {
    if (choice.layout) return { template: choice.layout.template, node: choice.layout.node };
    const page = choice.theme ? pageOf(templateStore.currentTemplate) : undefined;
    return page && choice.theme
      ? { template: templateStore.currentTemplate, node: page, theme: choice.theme }
      : undefined;
  };

  const choicesCard = () => (
    <Show when={assistant.pendingChoice()}>
      {(offer) =>
        waitingCard(
          offer().question,
          'assistant-choices',
          <>
            <Column gap="150">
              <For each={offer().choices}>
                {(choice, index) => (
                  <div
                    style={{ display: 'contents' }}
                    onMouseEnter={() => assistant.previewChoice(index())}
                    onMouseLeave={() => assistant.previewChoice(null)}
                    onFocusIn={() => assistant.previewChoice(index())}
                    onFocusOut={() => assistant.previewChoice(null)}
                  >
                    <Show
                      when={pictureOf(choice)}
                      fallback={
                        <NumberedOption n={index() + 1} onPick={() => assistant.pickChoice(index())}>
                          <ChoiceWords choice={choice} />
                        </NumberedOption>
                      }
                    >
                      {(picture) => (
                        <PictureCard picture={picture()} onPick={() => assistant.pickChoice(index())}>
                          <ChoiceWords choice={choice} />
                        </PictureCard>
                      )}
                    </Show>
                  </div>
                )}
              </For>
            </Column>
            <Row>
              <we-button size="xs" variant="ghost" onClick={() => assistant.pickChoice(null)}>
                None of these
              </we-button>
            </Row>
          </>,
        )
      }
    </Show>
  );

  // 1 to 9 pick an option while one is waiting, unless the person is typing.
  onMount(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !/^[1-9]$/.test(event.key)) return;
      const typing = event
        .composedPath()
        .some((el) => el instanceof HTMLElement && el.matches('input, textarea, [contenteditable="true"]'));
      if (typing) return;
      const n = Number(event.key) - 1;
      const offer = assistant.pendingChoice();
      if (offer && n < offer.choices.length) assistant.pickChoice(n);
      else if (!offer && assistant.pendingConfirm() && n < 2) assistant.answerConfirm(n === 0);
      else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    onCleanup(() => document.removeEventListener('keydown', onKey));
  });

  const problemLines = () => (
    <>
      <Show when={assistant.listenError()}>
        <we-text fontSize="200" color="danger-text" flexShrink="0">
          {assistant.listenError()}
        </we-text>
      </Show>
      <Show when={failed()}>
        <we-text fontSize="200" color="danger-text" flexShrink="0">
          {failed()}
        </we-text>
      </Show>
    </>
  );

  const stopReply = () => {
    if (ref) void port.cancel(ref);
  };
  const toggleListening = () =>
    void (assistant.listening() === 'off' ? assistant.startListening() : assistant.stopListening());

  /*
    The switch between editing the layout by hand and seeing it as everyone does: only beside a layout
    (not over a new space, which has none yet) and only where the space keeps its own copy.
  */
  const layoutSwitch = () => {
    const layout = assistant.layoutEditing;
    return layout && !centred() && layout.available() ? layout : undefined;
  };

  /** What it is doing, said under the field: what it heard, or that it is listening. */
  const status = () =>
    assistant.heard() ||
    (assistant.listening() === 'starting'
      ? 'Starting the mic…'
      : assistant.listening() === 'on'
        ? 'Listening…'
        : running() && messages().length === 0
          ? 'Thinking…'
          : '');

  /* ── Opening ───────────────────────────────────────────────────────────── */

  const isPersonal = () => assistant.place() === PERSONAL;
  /** Where in the library the person is, while it is open over the space (the new-space cover aside). */
  const inLibrary = () => (props.centred ? null : (assistant.libraryAt?.() ?? null));
  const pageName = () => pageWords(assistant.pagePath?.() ?? '').replace(/^the | page$/g, '');
  const opener = createMemo(() =>
    openerFor({
      place: props.centred ? 'new' : isPersonal() ? 'personal' : 'space',
      name: isPersonal() ? '' : (assistant.places().find((p) => p.id === assistant.place())?.name ?? ''),
      page: pageName(),
      kinds: assistant.spaceKinds?.() ?? [],
      otherSpace: assistant.places().find((p) => p.id !== PERSONAL && p.id !== assistant.place())?.name,
      ...(inLibrary() !== null ? { library: { onItem: /^\/examples\/\w+/.test(inLibrary()!) } } : {}),
    }),
  );
  const recent = () =>
    assistant
      .chats()
      .filter((c) => c.label)
      .slice(0, 3);

  const openingScreen = () => (
    <Column gap="500" ax="center" width="100%" py={centred() ? '0' : '600'} data-testid="assistant-opener">
      <Column gap="300" ax="center" maxWidth="400px">
        <AssistantMark size="lg" />
        <we-text prop:fontSize={centred() ? '600' : '400'} fontWeight="medium" textAlign="center">
          {inLibrary() !== null ? opener().question : assistant.openingQuestion()}
        </we-text>
        <we-text fontSize="200" color="text-muted" textAlign="center">
          {opener().line}
        </we-text>
      </Column>
      <Show when={opener().suggestions.length > 0}>
        <Row width="100%" gap="200" wrap>
          <For each={opener().suggestions}>
            {(suggestion) => (
              <we-button
                variant="outline"
                size="lg"
                height="auto"
                ax="start"
                ay="start"
                p="300"
                r="500"
                flex="1 1 180px"
                data-testid="assistant-suggestion"
                disabled={running()}
                onClick={() => void send(suggestion.ask)}
              >
                <Column gap="150" ax="start" width="100%">
                  <we-icon-tile name={suggestion.icon} tone="accent" size="sm" />
                  <we-text fontSize="200" fontWeight="medium" textAlign="start">
                    {suggestion.title}
                  </we-text>
                  <we-text variant="footnote" color="text-muted" textAlign="start">
                    {suggestion.sub}
                  </we-text>
                </Column>
              </we-button>
            )}
          </For>
        </Row>
      </Show>
      <Show when={!centred() && !fullScreen() && recent().length > 0}>
        <Column width="100%" gap="050">
          <we-text variant="overline" color="text-faint" px="100" pb="100">
            Recent here
          </we-text>
          <For each={recent()}>
            {(chat) => (
              <we-button
                variant="bare"
                size="sm"
                ax="start"
                gap="200"
                width="100%"
                onClick={() => assistant.chooseChat(chat.ref.id)}
              >
                <we-icon name="chat-circle" size="xs" color="text-faint" />
                <we-text fontSize="200" truncate flex="1" textAlign="start">
                  {chat.label}
                </we-text>
                <we-text variant="footnote" color="text-faint">
                  {ago(chat.createdAt)}
                </we-text>
              </we-button>
            )}
          </For>
        </Column>
      </Show>
    </Column>
  );

  /* ── The field ─────────────────────────────────────────────────────────── */

  const placeholder = () => (messages().length ? 'Ask, or tell it what to change…' : opener().placeholder);

  const composer = () => (
    <Column
      width="100%"
      gap="150"
      p="300"
      r="500"
      bg="surface"
      shadow={centred() ? 'md' : undefined}
      flexShrink="0"
      border={`1px solid ${tokenVar('color', 'border')}`}
      focusProps={{ border: '1px solid var(--we-ring-color)' }}
      data-testid="assistant-composer"
    >
      {/* What it is looking at: the page on screen, where there is one. */}
      <Show when={!centred() && !isPersonal() && (inLibrary() !== null || pageName())}>
        <Row>
          <Row
            ay="center"
            gap="100"
            px="200"
            py="100"
            r="300"
            bg="accent-soft"
            color="accent-text"
            data-testid="assistant-context"
          >
            <we-icon name={inLibrary() !== null ? 'books' : 'layout'} size="xs" />
            <we-text variant="footnote" color="accent-text">
              {inLibrary() !== null ? 'Library' : `${pageName()} page`}
            </we-text>
          </Row>
        </Row>
      </Show>
      <we-input
        ref={input}
        data-testid="assistant-input"
        style={{ flex: '1' }}
        bg="transparent"
        border="none"
        px="0"
        // The card is the field: the input inside it draws no well, outline or ring of its own.
        prop:hoverProps={{ bg: 'transparent', border: 'none' }}
        prop:focusProps={{ bg: 'transparent', border: 'none', ring: 'none' }}
        value={draft()}
        placeholder={placeholder()}
        on:input={(e: CustomEvent<string>) => setDraft(e.detail)}
        on:keydown={(e: CustomEvent<{ key: string; isComposing?: boolean }>) => {
          if (e.detail?.key === 'Enter' && !e.detail.isComposing && !running()) void send();
        }}
      />
      <Row ay="center" gap="100">
        <Row flex="1" ay="center" gap="200" minWidth="0" data-testid="assistant-heard">
          <Show when={assistant.listening() !== 'off'}>
            <div
              aria-hidden="true"
              style={{
                width: '8px',
                height: '8px',
                'border-radius': '50%',
                'flex-shrink': '0',
                background: 'var(--we-role-focus)',
                opacity: String(0.35 + 0.65 * assistant.listenLevel()),
                transform: `scale(${1 + assistant.listenLevel()})`,
                transition: 'transform 80ms linear, opacity 80ms linear',
              }}
            />
          </Show>
          <we-text variant="footnote" color={assistant.heard() ? 'text' : 'text-muted'} truncate>
            {status()}
          </we-text>
        </Row>
        <Show when={assistant.canListen()}>
          <we-tooltip
            content={assistant.listening() === 'off' ? 'Talk instead of typing' : 'Stop listening'}
            placement="top"
          >
            <we-button
              variant={assistant.listening() === 'off' ? 'bare' : 'soft'}
              color={assistant.listening() === 'off' ? 'text-muted' : undefined}
              square
              size="sm"
              r="full"
              aria-label={assistant.listening() === 'off' ? 'Talk' : 'Stop listening'}
              aria-pressed={assistant.listening() !== 'off'}
              data-testid="assistant-mic"
              disabled={assistant.listening() === 'starting'}
              onClick={toggleListening}
            >
              <we-icon name={assistant.listening() === 'off' ? 'microphone' : 'microphone-slash'} size="sm" />
            </we-button>
          </we-tooltip>
        </Show>
        <Show
          when={running()}
          fallback={
            <we-button
              variant={draft().trim() ? 'solid' : 'soft'}
              color={draft().trim() ? undefined : 'text-faint'}
              square
              size="sm"
              r="full"
              aria-label="Send"
              data-testid="assistant-send"
              onClick={() => void send()}
              disabled={draft().trim() === ''}
            >
              <we-icon name="arrow-right" size="sm" />
            </we-button>
          }
        >
          <we-button
            square
            size="sm"
            r="full"
            variant="soft"
            aria-label="Stop"
            data-testid="assistant-stop"
            onClick={stopReply}
          >
            <we-icon name="stop" size="sm" />
          </we-button>
        </Show>
      </Row>
    </Column>
  );

  return (
    <Column
      ref={(el: HTMLElement) => {
        if (props.centred) return;
        setDocked(el);
        onCleanup(() => docked() === el && setDocked(undefined));
      }}
      position="relative"
      width="100%"
      height="100%"
      bg="page"
      // Beside the template, a line where the two meet: the same ground otherwise.
      borderLeft={centred() ? undefined : `1px solid ${tokenVar('color', 'border')}`}
      data-testid="assistant-panel"
    >
      <Row
        position="relative"
        ay="center"
        flexShrink="0"
        pointerEvents="auto"
        borderBottom={centred() ? undefined : `1px solid ${tokenVar('color', 'border')}`}
        data-testid="assistant-top"
      >
        {/* Over a new space, the space's own top; in the panel, where the assistant is and which conversation. */}
        <Show
          when={!centred()}
          fallback={
            <Row
              flex="1"
              minWidth="0"
              ay="center"
              gap="200"
              pl="400"
              // A rail the app holds at the right edge floats over it.
              pr="calc(var(--we-space-400) + var(--we-chrome-rail-width, 0px))"
              py="300"
            >
              <Row flex="1" minWidth="0">
                {props.children}
              </Row>
            </Row>
          }
        >
          <AssistantHeader
            fullScreen={fullScreen()}
            onFullScreen={() => layoutStore.toggleMaximiseDock(ASSISTANT_DOCK_ID)}
            layoutSwitch={layoutSwitch() ? <LayoutSwitch layout={layoutSwitch()!} /> : undefined}
          />
        </Show>
      </Row>
      <Row position="relative" flex="1" minHeight="0">
        <Show when={fullScreen() && !centred()}>
          <FullScreenSide />
        </Show>
        <Column flex="1" minWidth="0" minHeight="0" ax="center" px={centred() ? '400' : '300'} pb="300">
          <Column
            width="100%"
            maxWidth={centred() ? '600px' : fullScreen() ? '720px' : '100%'}
            flex="1"
            minHeight="0"
            gap="300"
            pointerEvents="auto"
          >
            <Column
              flex="1"
              minHeight="0"
              overflowY="auto"
              gap="500"
              px="100"
              pt="400"
              pb="200"
              ay={messages().length === 0 ? (centred() ? 'center' : 'start') : 'start'}
              data-testid="assistant-thread"
            >
              <Show when={messages().length > 0 && assistant.trace?.shown() && ref}>
                {(traced) => (
                  <Row width="100%" ax="end" gap="100" flexShrink="0">
                    <we-tooltip content="Copy every reply's trace" placement="bottom">
                      <we-button
                        variant="bare"
                        size="sm"
                        aria-label="Copy every reply's trace"
                        data-testid="assistant-copy-traces"
                        onClick={() => void copied(assistant.trace!.copyConversation(traced().id), 'all')}
                      >
                        <we-icon name={copiedNow() === 'all' ? 'check' : 'bug'} size="sm" />
                      </we-button>
                    </we-tooltip>
                  </Row>
                )}
              </Show>
              <Show when={!assistant.assistantAvailable()}>
                <we-text fontSize="200" color="text-muted" textAlign="center">
                  The assistant needs a language model, and this node has none that can hold a conversation. One can be
                  added in the app's settings.
                </we-text>
              </Show>
              <Show when={messages().length === 0 && assistant.assistantAvailable()}>{openingScreen()}</Show>
              {messageList()}
              <div ref={end} style={{ 'scroll-margin-block-end': 'var(--we-space-300, 12px)' }} />
            </Column>
            {confirmCard()}
            {choicesCard()}
            {problemLines()}
            <Show when={assistant.assistantAvailable()}>{composer()}</Show>
          </Column>
        </Column>
      </Row>
      <Show when={!props.centred}>
        <OwnTrail />
      </Show>
    </Column>
  );
}

/**
 * The assistant over the whole of a new space: what it is given to draw (the panel, and the space's
 * top in it), filling the space's area. The space's area rather than the window: the host draws this
 * over the template and under the app's own pages, so settings open over it as over any space.
 *
 * When the space has a layout of its own and the assistant docks, this does not vanish. It stays
 * where it is, held to the window while the space's area narrows under it, and its left edge slides
 * across to where the panel stands, laid out as the panel is on the way. What it leaves behind is
 * blank, so the template is not seen squeezed beside a wide assistant; once the edge arrives the
 * panel fades in over it, and the blank fades to show the template at its own width.
 */
export function AssistantCentred(props: { children?: JSX.Element }) {
  const assistant = useStore('assistantStore');
  const datasetStore = useStore('datasetStore');
  const space = () => datasetStore.currentDataset()?.id ?? '';
  // Up if the space is new, or if it was up a moment ago in this space and the layout was remounted
  // under it (see `lastCover`).
  const wasUp = !assistant.assistantCentred() && !!lastCover && lastCover.space === space();
  const [shown, setShown] = createSignal(assistant.assistantCentred() || wasUp);
  if (wasUp) setMoving(true);
  /** While it goes: the box it is held at, the width its panel narrows to, and whether it has arrived. */
  const [leaving, setLeaving] = createSignal<{ box: DOMRect; width: string; arrived: boolean } | null>(null);
  let cover: HTMLElement | undefined;
  // Where it stands while it is up, for a cover remounted on the way out (`lastCover`).
  const remember = () => {
    if (cover && assistant.assistantCentred()) lastCover = { space: space(), box: cover.getBoundingClientRect() };
  };
  onMount(() => {
    if (!cover) return;
    remember();
    const watching = new ResizeObserver(remember);
    watching.observe(cover);
    onCleanup(() => watching.disconnect());
  });

  // The answer, not each time it is asked: a save in the middle of the hand-over asks again, and an
  // effect run twice would start it over from a box the cover has already left.
  const centredNow = createMemo(() => assistant.assistantCentred());
  createEffect(
    on(centredNow, (centred) => {
      if (centred) {
        remember();
        setLeaving(null);
        setMoving(false);
        setShown(true);
        return;
      }
      if (!shown() || !cover) return;
      const box = lastCover?.space === space() ? lastCover.box : cover.getBoundingClientRect();
      lastCover = undefined;
      setLeaving({ box, width: '100%', arrived: false });
      setMoving(true);
      const timers: ReturnType<typeof setTimeout>[] = [];
      // Two frames: one for the panel to open, one for its lane to lay it out.
      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          const panel = docked()?.getBoundingClientRect();
          // No panel to move into (it was closed as the space stopped being new): close to the right.
          const width = panel && panel.width > 0 ? `${Math.max(0, box.right - panel.left)}px` : '0px';
          setLeaving({ box, width, arrived: false });
          timers.push(
            setTimeout(() => {
              setLeaving({ box, width, arrived: true });
              timers.push(
                setTimeout(() => {
                  setShown(false);
                  setLeaving(null);
                  setMoving(false);
                }, ARRIVE_MS),
              );
            }, SLIDE_MS),
          );
        });
      });
      onCleanup(() => {
        cancelAnimationFrame(frame);
        timers.forEach(clearTimeout);
      });
    }),
  );

  return (
    <Show when={shown()}>
      <Show
        when={leaving()}
        fallback={
          <Column
            ref={(el: HTMLElement) => (cover = el)}
            position="absolute"
            top="0"
            left="0"
            width="100%"
            height="100%"
            data-testid="assistant-centred"
          >
            {props.children}
          </Column>
        }
      >
        {(going) => (
          /*
            On its way out it is drawn over the window rather than in the space's area: the panel it
            is moving into opens in the dock lanes, which stand above the space, and the move has to
            be seen over them. Held where it stood, while the space's area narrows beneath it. `inert`,
            so nothing on its way out takes a click meant for the space.
          */
          <Portal mount={document.body}>
            <div ref={(el) => el.setAttribute('inert', '')} style={{ display: 'contents' }}>
              <Column
                position="fixed"
                top={`${going().box.top}px`}
                left={`${going().box.left}px`}
                width={`${going().box.width}px`}
                height={`${going().box.height}px`}
                zIndex={LEAVING_LAYER}
                pointerEvents="none"
                data-testid="assistant-centred"
              >
                {/* What it leaves behind: blank, fading to the template once the panel is in place. */}
                <Column
                  position="absolute"
                  top="0"
                  left="0"
                  width="100%"
                  height="100%"
                  bg="page"
                  opacity={going().arrived ? 0 : 1}
                  transition={`opacity ${ARRIVE_MS}ms ease`}
                />
                {/* Its right edge stays put and its left slides across to the panel's, then it fades
                    to the panel itself, open beneath it and showing the same. */}
                <Column
                  position="absolute"
                  top="0"
                  right="0"
                  height="100%"
                  width={going().width}
                  overflow="hidden"
                  opacity={going().arrived ? 0 : 1}
                  transition={`width ${SLIDE_MS}ms ${SLIDE_EASE}, opacity ${ARRIVE_MS}ms ease`}
                >
                  {props.children}
                </Column>
              </Column>
            </div>
          </Portal>
        )}
      </Show>
    </Show>
  );
}

/** How long the assistant over the whole space takes to slide its edge across to its panel. */
const SLIDE_MS = 520;
const SLIDE_EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
/** How long the panel then takes to fade in over it, and the blank it left to fade from the template. */
const ARRIVE_MS = 320;
/** Over the dock lanes, which stand at 199, for as long as the move takes. */
const LEAVING_LAYER = 200;

export default AssistantPanel;

/**
 * Preview or edit by hand: the pair the editor's own bar has (an eye and a pencil), at the top of the
 * conversation, so a change too fiddly to put in words is a press away. Keyed for the assistant's
 * `point_at` (`edit_toggle_button`).
 */
function LayoutSwitch(props: { layout: LayoutEditing }) {
  return (
    <Row ay="center" gap="100" flexShrink="0" data-we-key="assistant-edit-toggle" data-testid="assistant-layout-switch">
      <we-tooltip content="Preview: the layout as everyone sees it" placement="bottom">
        <we-button
          variant={props.layout.visual() ? 'bare' : 'soft'}
          size="sm"
          aria-label="Preview"
          aria-pressed={!props.layout.visual()}
          onClick={() => props.layout.set(false)}
        >
          <we-icon name="eye" size="sm" />
        </we-button>
      </we-tooltip>
      <we-tooltip content="Edit the layout by hand" placement="bottom">
        <we-button
          variant={props.layout.visual() ? 'soft' : 'bare'}
          size="sm"
          aria-label="Edit by hand"
          aria-pressed={props.layout.visual()}
          data-testid="assistant-edit-by-hand"
          onClick={() => props.layout.set(true)}
        >
          <we-icon name="pencil-ruler" size="sm" />
        </we-button>
      </we-tooltip>
    </Row>
  );
}

/** The assistant's mark: a sparkle on the accent's gradient, before each reply and over the opener. */
function AssistantMark(props: { size?: 'sm' | 'lg' }) {
  const px = () => (props.size === 'lg' ? '44px' : '22px');
  return (
    <Row
      width={px()}
      height={px()}
      r={props.size === 'lg' ? '500' : '300'}
      ax="center"
      ay="center"
      flexShrink="0"
      color="on-accent"
      bg="accent"
      styles={{ background: 'var(--we-gradient-accent, var(--we-role-accent))' }}
      aria-hidden="true"
    >
      <we-icon name="sparkle" size={props.size === 'lg' ? 'md' : 'xs'} />
    </Row>
  );
}

/** One of the options a reply waits on, with its number, which picks it from the keyboard. */
function NumberedOption(props: { n: number; onPick: () => void; children: JSX.Element }) {
  return (
    <we-button
      variant="outline"
      size="md"
      height="auto"
      ax="start"
      gap="250"
      py="200"
      width="100%"
      data-testid="assistant-choice"
      onClick={() => props.onPick()}
    >
      <Row
        width="20px"
        height="20px"
        r="200"
        ax="center"
        ay="center"
        flexShrink="0"
        bg="surface-sunken"
        border={`1px solid ${tokenVar('color', 'border')}`}
      >
        <we-text variant="footnote" color="text-muted">
          {props.n}
        </we-text>
      </Row>
      <Column flex="1" minWidth="0" ax="start">
        {props.children}
      </Column>
    </we-button>
  );
}

/**
 * Beside the thread when the assistant fills the window: every place it can be, then this place's
 * conversations, with a search over their titles.
 */
function FullScreenSide() {
  const assistant = useStore('assistantStore');
  const [search, setSearch] = createSignal('');
  const shownId = () => assistant.chatInView()?.id ?? null;
  const chats = () => {
    const q = search().trim().toLowerCase();
    return assistant.chats().filter((c) => !q || (c.label || 'New conversation').toLowerCase().includes(q));
  };
  return (
    <Column
      width="260px"
      flexShrink="0"
      gap="300"
      p="300"
      overflowY="auto"
      borderRight={`1px solid ${tokenVar('color', 'border')}`}
      data-testid="assistant-full-side"
    >
      <Column gap="050">
        <we-text variant="overline" color="text-faint" px="200" py="100">
          Places
        </we-text>
        <For each={assistant.places()}>
          {(place) => (
            <we-button
              variant="bare"
              size="sm"
              ax="start"
              gap="250"
              width="100%"
              bg={place.id === assistant.place() ? 'selected' : undefined}
              onClick={() => assistant.choosePlace(place.id)}
            >
              <span style={{ position: 'relative', display: 'inline-flex' }}>
                <Show when={place.id !== PERSONAL} fallback={<we-icon-tile name="user" tone="accent" size="sm" />}>
                  <we-avatar
                    size="xs"
                    shape="tile"
                    fill="vivid"
                    image={place.avatar}
                    initials={place.name}
                    hash={place.id}
                  />
                </Show>
                <NoticeDot notice={place.notice} />
              </span>
              <we-text fontSize="200" truncate flex="1" textAlign="start">
                {place.id === PERSONAL ? 'Personal' : place.name}
              </we-text>
              <Show when={place.busy}>
                <we-animated-icon name="spinner" size="xs" />
              </Show>
            </we-button>
          )}
        </For>
      </Column>
      <Column gap="050">
        <we-text variant="overline" color="text-faint" px="200" py="100">
          Conversations
        </we-text>
        <we-input
          size="sm"
          placeholder="Search conversations…"
          value={search()}
          on:input={(e: CustomEvent<string>) => setSearch(e.detail)}
        >
          <we-icon slot="start" name="magnifying-glass" size="xs" />
        </we-input>
        <For each={chats()}>
          {(chat) => (
            <we-button
              variant="bare"
              size="sm"
              ax="start"
              gap="200"
              width="100%"
              bg={shownId() === chat.ref.id ? 'selected' : undefined}
              onClick={() => assistant.chooseChat(chat.ref.id)}
            >
              <we-icon name="chat-circle" size="xs" color="text-faint" />
              <we-text fontSize="200" truncate flex="1" textAlign="start">
                {chat.label || 'New conversation'}
              </we-text>
              <NoticeDot notice={chat.notice} inline />
            </we-button>
          )}
        </For>
      </Column>
    </Column>
  );
}

/** What a picture card draws: a node of a template, in a theme or the one on screen. */
interface Picture {
  template: SchemaNode;
  node: string;
  theme?: string;
}

/** The page a theme card draws: the template's first route, which is what a space opens on. */
function pageOf(template: SchemaNode): string | undefined {
  const routes = (template as { routes?: { id?: string }[] }).routes;
  return routes?.[0]?.id;
}

/** A card's label and sentence, with a palette beside a theme's. */
function ChoiceWords(props: { choice: Choice }) {
  return (
    <Column gap="100" ax="start" py="100" width="100%">
      <Row gap="200" ay="center">
        <Show when={props.choice.theme}>
          <we-icon name="palette" size="sm" />
        </Show>
        <we-text fontSize="200" prop:fontWeight={props.choice.description ? 'medium' : 'normal'}>
          {props.choice.label}
        </we-text>
        {/* Something found, not made: whose it is, so theirs is told apart from a stranger's. */}
        <Show when={props.choice.from}>
          <we-badge size="xs" tone={props.choice.from === 'mine' ? 'accent' : 'neutral'}>
            {props.choice.from === 'mine' ? 'Yours' : props.choice.from === 'examples' ? 'Built in' : 'Commons'}
          </we-badge>
        </Show>
      </Row>
      <Show when={props.choice.description}>
        <we-text fontSize="100" color="text-muted" textAlign="left">
          {props.choice.description}
        </we-text>
      </Show>
    </Column>
  );
}

/**
 * A card that shows what it is: the drawing on the page's ground, its words under it. Pressed like a
 * button, by pointer or key; the drawing itself is inert, so the card is the one control.
 */
function PictureCard(props: { picture: Picture; onPick: () => void; children: JSX.Element }) {
  const [hover, setHover] = createSignal(false);
  return (
    <Column
      role="button"
      tabIndex={0}
      data-testid="assistant-choice"
      gap="100"
      p="200"
      r="400"
      cursor="pointer"
      bg={hover() ? 'surface-raised' : 'surface'}
      border={`1px solid ${tokenVar('color', hover() ? 'border-strong' : 'border')}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={() => props.onPick()}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        props.onPick();
      }}
    >
      <Column width="100%" bg="page" r="300" overflow="hidden" border={`1px solid ${tokenVar('color', 'border')}`}>
        <TemplatePreview
          template={props.picture.template}
          node={props.picture.node}
          {...(props.picture.theme ? { theme: props.picture.theme } : {})}
          maxHeight={160}
        />
      </Column>
      <Column px="100">{props.children}</Column>
    </Column>
  );
}
