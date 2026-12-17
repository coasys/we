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
import { AgentSteps, Column, Row } from '@we/components/solid';
import { tokenVar } from '@we/design-utils';
import type { SchemaNode } from '@we/schema-shared';
import type { JSX } from 'solid-js';
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, onMount, Show, untrack } from 'solid-js';
import { Portal } from 'solid-js/web';

import type { LayoutEditing } from '../../../../shared/assistant/screenActions';
import { useStore } from '../../stores/useStore';
import { askBefore, type ReplyPiece, replyPieces, replyRunning, unfinishedWords } from '../chat/chatState';
import { CursorTrails, type TrailMark } from '../CursorTrails';
import { TemplatePreview } from '../TemplatePreview';
import { AssistantTabs } from './AssistantTabs';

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

const pieces = (message: AgentConversationMessage) =>
  replyPieces(message.text, message.role === 'assistant' ? (message.steps ?? []) : []);
const stepsOf = (piece: ReplyPiece) => ('steps' in piece ? piece.steps : undefined);
const textOf = (piece: ReplyPiece) => ('text' in piece ? piece.text : '');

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
  /** Laid out over the whole space, unless it is on its way into the panel. */
  const centred = () => !!props.centred && !moving();
  const port = assistant.conversations;
  // Read once: a body is made again for another conversation (`AssistantPanel`), never moved to it.
  const ref = untrack(() => props.chat);
  const [messages, setMessages] = createSignal<AgentConversationMessage[]>((ref && lastSeen.get(ref.id)) ?? []);
  const [draft, setDraft] = createSignal('');
  const [failed, setFailed] = createSignal<string | null>(null);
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

  const messageList = () => (
    // By position: a message read again is a new object, and redrawing it would fold its steps.
    <Index each={messages()}>
      {(message) => (
        <Column
          data-testid={message().role === 'assistant' ? 'assistant-reply' : undefined}
          r="400"
          gap="200"
          p={message().role === 'user' ? '300' : '0'}
          bg={message().role === 'user' ? 'accent-soft' : undefined}
          maxWidth={message().role === 'user' ? '90%' : '100%'}
          alignSelf={message().role === 'user' ? 'flex-end' : 'flex-start'}
        >
          {/* What it said and what it did, in the order it did them. */}
          <Index each={pieces(message())}>
            {(piece, index) => (
              <Show when={stepsOf(piece())} fallback={<we-markdown content={textOf(piece())} markdownGap="400" />}>
                {/* Current only while nothing has been said after them: then the reply has moved on. */}
                {(steps) => (
                  <AgentSteps
                    steps={steps()}
                    running={message().status === 'running' && index === pieces(message()).length - 1}
                  />
                )}
              </Show>
            )}
          </Index>
          <Show
            when={
              message().role === 'assistant' &&
              (assistant.actionsOf(message().id).length > 0 || assistant.undoState(message().id))
            }
          >
            <Row gap="200" wrap ay="center">
              <For each={assistant.actionsOf(message().id)}>
                {(action) => (
                  <we-button size="xs" variant="soft" onClick={() => assistant.runAction(action)}>
                    {action.label}
                  </we-button>
                )}
              </For>
              <Show when={assistant.undoState(message().id) === 'available' && message().status !== 'running'}>
                <we-button
                  size="xs"
                  variant="ghost"
                  data-testid="assistant-undo"
                  disabled={running()}
                  onClick={() => void undo(message().id)}
                >
                  <we-icon name="arrow-u-up-left" size="xs" />
                  Undo
                </we-button>
              </Show>
              <Show when={assistant.undoState(message().id) === 'undone'}>
                <we-text variant="footnote" color="text-muted">
                  {undid()?.id === message().id ? undid()!.said : 'Undone.'}
                </we-text>
              </Show>
            </Row>
          </Show>
          <Show when={message().role === 'assistant' && message().status !== 'running' && traced(message().id)}>
            <Row>
              <we-button
                size="xs"
                variant="ghost"
                color="text-muted"
                data-testid="assistant-copy-trace"
                onClick={() => void copied(assistant.trace!.copyReply(message().id), message().id)}
              >
                <we-icon name={copiedNow() === message().id ? 'check' : 'copy'} size="xs" />
                {copiedNow() === message().id ? 'Copied' : 'Copy trace'}
              </we-button>
            </Row>
          </Show>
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
        </Column>
      )}
    </Index>
  );

  const confirmCard = () => (
    <>
      {/* A question the running reply waits on: the person's yes, never the model's. */}
      <Show when={assistant.pendingConfirm()}>
        {(asking) => (
          <Column
            gap="200"
            p="300"
            m="300"
            r="400"
            bg="warning-soft"
            border={`1px solid ${tokenVar('color', 'warning-border')}`}
            flexShrink="0"
            data-testid="assistant-confirm"
          >
            <we-text fontSize="200">{asking().question}</we-text>
            <Row gap="200">
              <we-button size="sm" onClick={() => assistant.answerConfirm(true)}>
                Yes
              </we-button>
              <we-button size="sm" variant="ghost" onClick={() => assistant.answerConfirm(false)}>
                No
              </we-button>
            </Row>
          </Column>
        )}
      </Show>
    </>
  );

  /*
    What a card draws above its words: a layout as it would look, or the page as it is in a theme. A
    card with neither is words on a button.
  */
  const pictureOf = (choice: Choice): Picture | undefined => {
    if (choice.layout) return { template: choice.layout.template, node: choice.layout.node };
    const page = choice.theme ? pageOf(templateStore.currentTemplate) : undefined;
    return page && choice.theme
      ? { template: templateStore.currentTemplate, node: page, theme: choice.theme }
      : undefined;
  };

  const choicesCard = () => (
    <>
      {/* Options the running reply waits on: hovering one shows it, a press picks it. */}
      <Show when={assistant.pendingChoice()}>
        {(offer) => (
          <Column
            gap="200"
            p="300"
            my="300"
            r="400"
            bg="surface-raised"
            flexShrink="0"
            // As wide as the conversation: cards of short words would otherwise shrink round them,
            // and a drawing in a narrow card is too small to read.
            width="100%"
            data-testid="assistant-choices"
          >
            <we-text fontSize="200" fontWeight="600">
              {offer().question}
            </we-text>
            <Column gap="200">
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
                        <we-button
                          variant="soft"
                          data-testid="assistant-choice"
                          onClick={() => assistant.pickChoice(index())}
                        >
                          <ChoiceWords choice={choice} />
                        </we-button>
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
          </Column>
        )}
      </Show>
    </>
  );

  const problemLines = () => (
    <>
      <Show when={assistant.listenError()}>
        <we-text fontSize="200" color="danger-text" px="300" pt="200" flexShrink="0">
          {assistant.listenError()}
        </we-text>
      </Show>

      <Show when={failed()}>
        <we-text fontSize="200" color="danger-text" px="300" pb="200" flexShrink="0">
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

  /** What the centred assistant is doing, said under its field: what it heard, or that it is listening or thinking. */
  const status = () =>
    assistant.heard() ||
    (assistant.listening() === 'starting'
      ? 'Starting the mic…'
      : assistant.listening() === 'on'
        ? 'Listening…'
        : running()
          ? 'Thinking…'
          : '');

  return (
    /*
      No card and no title bar: the space's top, then the question and the field to answer it in, over
      a field that moves with the pointer and carries waves while the assistant thinks. Over the whole
      of a new space, where there is nothing for a card to separate it from, and the same in its
      panel, which is that screen moved aside.
    */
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
      // Beside the template, a line where the two meet: the same ground otherwise, and without one the
      // panel's edge only showed while the pointer was on its resize handle.
      borderLeft={centred() ? undefined : `1px solid ${tokenVar('color', 'border')}`}
      data-testid="assistant-panel"
    >
      <Column position="absolute" top="0" left="0" width="100%" height="100%">
        <we-network-field pulse={running()} flex="1" data-testid="assistant-field" />
      </Column>
      <Row
        position="relative"
        ay="center"
        gap="200"
        pl="400"
        // Over the whole space, a rail the app holds at the right edge floats over it; in the panel, beside it.
        pr={centred() ? 'calc(var(--we-space-400) + var(--we-chrome-rail-width, 0px))' : '300'}
        py="300"
        flexShrink="0"
        pointerEvents="auto"
        data-testid="assistant-top"
      >
        {/* Over a new space, the space's own top; in the panel, where the assistant is and which conversation. */}
        <Show
          when={!centred()}
          fallback={
            <>
              <Row flex="1" minWidth="0">
                {props.children}
              </Row>
              <Show when={layoutSwitch()}>{(layout) => <LayoutSwitch layout={layout()} />}</Show>
            </>
          }
        >
          <AssistantTabs
            end={
              <>
                <Show when={layoutSwitch()}>{(layout) => <LayoutSwitch layout={layout()} />}</Show>
                <we-tooltip content="Close" placement="bottom">
                  <we-button
                    variant="bare"
                    size="sm"
                    square
                    aria-label="Close the assistant"
                    data-testid="assistant-close"
                    onClick={() => assistant.closeAssistant()}
                  >
                    <we-icon name="x" size="sm" />
                  </we-button>
                </we-tooltip>
              </>
            }
          />
        </Show>
      </Row>
      <Column
        position="relative"
        flex="1"
        minHeight="0"
        ax="center"
        ay="center"
        px={centred() ? '400' : '300'}
        pb="400"
      >
        <Column
          width="100%"
          maxWidth="560px"
          // In the panel a running conversation takes the height there is; in the middle, it sits
          // centred under the question with room around it.
          height={!centred() && messages().length > 0 ? '100%' : undefined}
          maxHeight="100%"
          ax="center"
          gap={centred() ? '400' : '300'}
          pointerEvents="auto"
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
          <Show when={messages().length === 0 && assistant.assistantAvailable()}>
            <we-text prop:fontSize={centred() ? '600' : '500'} fontWeight="600" textAlign="center">
              {assistant.openingQuestion()}
            </we-text>
          </Show>
          <Show when={messages().length > 0}>
            <Column
              width="100%"
              // A limit in both, so moving into the panel grows the conversation rather than jumping it.
              maxHeight={centred() ? '50vh' : '100%'}
              transition={`max-height ${SLIDE_MS}ms ${SLIDE_EASE}`}
              flex={centred() ? undefined : '1'}
              minHeight="0"
              overflowY="auto"
              gap="300"
              p="300"
              r="500"
              bg={GLASS_BG}
              shadow="200"
              border={`1px solid ${tokenVar('color', 'border')}`}
              styles={GLASS_BLUR}
            >
              {messageList()}
              <div ref={end} style={{ 'scroll-margin-block-end': 'var(--we-space-300, 12px)' }} />
            </Column>
          </Show>
          {confirmCard()}
          {choicesCard()}
          <Show when={assistant.assistantAvailable()}>
            <Row
              width="100%"
              maxWidth="440px"
              ay="center"
              gap="100"
              pl="300"
              pr="100"
              py="100"
              r="pill"
              bg={GLASS_BG}
              shadow="200"
              flexShrink="0"
              border={`1px solid ${tokenVar('color', 'border')}`}
              styles={GLASS_BLUR}
              focusProps={{ border: '1px solid var(--we-ring-color)' }}
            >
              <we-input
                data-testid="assistant-input"
                style={{ flex: '1' }}
                bg="transparent"
                border="none"
                // The pill is the field: the input inside it draws no well, outline or ring of its own,
                // in any state, so hovering it does not flash a second outline inside the first.
                prop:hoverProps={{ bg: 'transparent', border: 'none' }}
                prop:focusProps={{ bg: 'transparent', border: 'none', ring: 'none' }}
                value={draft()}
                placeholder={
                  messages().length
                    ? 'Ask for a change…'
                    : assistant.canListen()
                      ? 'Tell me, or press the mic…'
                      : 'Describe what it’s for…'
                }
                on:input={(e: CustomEvent<string>) => setDraft(e.detail)}
                on:keydown={(e: CustomEvent<{ key: string; isComposing?: boolean }>) => {
                  if (e.detail?.key === 'Enter' && !e.detail.isComposing && !running()) void send();
                }}
              />
              <Show
                when={running()}
                fallback={
                  <Show
                    when={draft().trim() === '' && assistant.canListen()}
                    fallback={
                      <we-button
                        gradient
                        square
                        size="sm"
                        r="full"
                        aria-label="Send"
                        onClick={() => void send()}
                        disabled={draft().trim() === ''}
                      >
                        <we-icon name="paper-plane-tilt" size="sm" />
                      </we-button>
                    }
                  >
                    <we-tooltip
                      content={assistant.listening() === 'off' ? 'Talk instead of typing' : 'Stop listening'}
                      placement="top"
                    >
                      <we-button
                        gradient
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
                }
              >
                <we-button square size="sm" r="full" variant="soft" aria-label="Stop" onClick={stopReply}>
                  <we-icon name="stop" size="sm" />
                </we-button>
              </Show>
            </Row>
          </Show>
          <Row ay="center" gap="200" minHeight="20px" flexShrink="0" data-testid="assistant-heard">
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
            <we-text fontSize="200" color={assistant.heard() ? 'text' : 'text-muted'} textAlign="center">
              {status()}
            </we-text>
          </Row>
          {problemLines()}
        </Column>
      </Column>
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

/*
  The conversation and the field are glass over the moving field behind them, so its lines show
  faintly through. A theme's own glass where it has one (`surfaceOpacity`, `surfaceBlur`, as panels
  and cards read them), and otherwise a little of it: enough to see the field, not enough to read it
  over the words. The surface is taken darker first, so the words sit on a shade below the space
  rather than on a lighter film over it.
*/
const GLASS_BG =
  'color-mix(in srgb, color-mix(in srgb, var(--we-role-surface) 55%, black) calc(var(--we-theme-surface-opacity, 0.45) * 100%), transparent)';
// No design-system prop for a backdrop filter.
const GLASS_BLUR = { 'backdrop-filter': 'blur(var(--we-theme-surface-blur, 2px))' };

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
        <we-text fontSize="200" fontWeight="600">
          {props.choice.label}
        </we-text>
        {/* Something found, not made: whose it is, so theirs is told apart from a stranger's. */}
        <Show when={props.choice.from}>
          <we-badge size="xs" tone={props.choice.from === 'mine' ? 'accent' : 'neutral'}>
            {props.choice.from === 'mine' ? 'Yours' : props.choice.from === 'examples' ? 'Example' : 'Marketplace'}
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
