/**
 * The space's assistant — its conversation and the field to talk to it in, over a moving field.
 *
 * Drawn in two places by the same body, and looking the same in both: over the whole of a new space,
 * where the conversation is all there is (`AssistantCentred`), and as a panel at the right edge once
 * the space has a layout of its own to look at. The store decides which (`assistantCentred`); this
 * draws either. Its top (the space's name, who is here, the call) is the schema it is given as
 * children, so it moves with the conversation rather than staying behind in the template.
 *
 * Reads the conversation through `assistantStore.conversations`, the port the AI chat reads a
 * node's conversations through, and draws a reply the way the chat does: its steps as they happen,
 * then its words. Beneath a reply, the ways to what it made ("Show me") and its Undo; above the
 * field, a question the reply is waiting on, or the options it has put in front of the person.
 * In the field, a mic: what is said shows under it as it is heard, and goes after a pause.
 */
import type { AgentConversationMessage, AgentConversationRef } from '@we/backend-shared';
import { AgentSteps, Column, Row } from '@we/components/solid';
import { tokenVar } from '@we/design-utils';
import type { JSX } from 'solid-js';
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, onMount, Show } from 'solid-js';

import { useStore } from '../../stores/useStore';
import { askBefore, type ReplyPiece, replyPieces, replyRunning, unfinishedWords } from '../chat/chatState';

/**
 * The opening question on a new space. Asking what the space is for draws out its purpose — a book
 * club that argues about what to read — which is more to build from than asking what to make, which
 * draws out a screen. "This space" rather than its name: the name is already in the top corner, and
 * repeated in the question it reads as a label.
 */
const FIRST_QUESTION = "What's this space for?";
/** What the question is once something has been built. */
const LATER_QUESTION = 'What would you like to change?';

const stepsOf = (piece: ReplyPiece) => ('steps' in piece ? piece.steps : undefined);
const textOf = (piece: ReplyPiece) => ('text' in piece ? piece.text : '');

export function AssistantPanel(props: { centred?: boolean; children?: JSX.Element }) {
  const assistant = useStore('assistantStore');
  const port = assistant.conversations;

  const [ref, setRef] = createSignal<AgentConversationRef | null>(null);
  const [messages, setMessages] = createSignal<AgentConversationMessage[]>([]);
  const [draft, setDraft] = createSignal('');
  const [failed, setFailed] = createSignal<string | null>(null);
  let stop: (() => void) | undefined;
  let end: HTMLDivElement | undefined;
  let disposed = false;
  let sending = false;

  function follow(next: AgentConversationRef) {
    stop?.();
    setRef(next);
    stop = port.follow(next, (latest) => {
      setMessages(latest);
      requestAnimationFrame(() => end?.scrollIntoView({ block: 'end' }));
    });
  }

  onMount(() => {
    void port.list().then((found) => {
      if (!disposed && found[0]) follow(found[0].ref);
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
      let current = ref();
      if (!current) {
        current = await port.create({ title: 'Assistant' });
        if (disposed) return;
        follow(current);
      }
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

  async function startOver() {
    const current = ref();
    if (!current || running()) return;
    await port.delete(current);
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
          <Index each={replyPieces(message().text, message().role === 'assistant' ? (message().steps ?? []) : [])}>
            {(piece) => (
              <Show when={stepsOf(piece())} fallback={<we-markdown content={textOf(piece())} markdownGap="400" />}>
                {(steps) => <AgentSteps steps={steps()} running={message().status === 'running'} />}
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

  const choicesCard = () => (
    <>
      {/* Options the running reply waits on: hovering one shows it, a press picks it. */}
      <Show when={assistant.pendingChoice()}>
        {(offer) => (
          <Column gap="200" p="300" m="300" r="400" bg="surface-raised" flexShrink="0" data-testid="assistant-choices">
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
                    <we-button
                      variant="soft"
                      data-testid="assistant-choice"
                      onClick={() => assistant.pickChoice(index())}
                    >
                      <Column gap="100" ax="start" py="100" width="100%">
                        <Row gap="200" ay="center">
                          <Show when={choice.theme}>
                            <we-icon name="palette" size="sm" />
                          </Show>
                          <we-text fontSize="200" fontWeight="600">
                            {choice.label}
                          </we-text>
                        </Row>
                        <Show when={choice.description}>
                          <we-text fontSize="100" color="text-muted" textAlign="left">
                            {choice.description}
                          </we-text>
                        </Show>
                      </Column>
                    </we-button>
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
    const current = ref();
    if (current) void port.cancel(current);
  };
  const toggleListening = () =>
    void (assistant.listening() === 'off' ? assistant.startListening() : assistant.stopListening());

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
    <Column position="relative" width="100%" height="100%" bg="page" data-testid="assistant-panel">
      <Column position="absolute" top="0" left="0" width="100%" height="100%">
        <we-network-field pulse={running()} flex="1" data-testid="assistant-field" />
      </Column>
      <Row
        position="relative"
        ay="center"
        gap="200"
        pl="400"
        // Over the whole space, the chrome rail floats over its right edge; in the panel, beside it.
        pr={props.centred ? 'calc(var(--we-space-400) + var(--we-chrome-rail-width, 0px))' : '400'}
        py="300"
        flexShrink="0"
        pointerEvents="auto"
        data-testid="assistant-top"
      >
        <Row flex="1" minWidth="0">
          {props.children}
        </Row>
      </Row>
      <Column
        position="relative"
        flex="1"
        minHeight="0"
        ax="center"
        ay="center"
        px={props.centred ? '400' : '300'}
        pb="400"
      >
        <Column
          width="100%"
          maxWidth="560px"
          // In the panel a running conversation takes the height there is; in the middle, it sits
          // centred under the question with room around it.
          height={!props.centred && messages().length > 0 ? '100%' : undefined}
          maxHeight="100%"
          ax="center"
          gap={props.centred ? '400' : '300'}
          pointerEvents="auto"
        >
          <Show when={messages().length > 0}>
            <Row width="100%" ax="end" gap="100" flexShrink="0">
              <Show when={assistant.trace?.shown() && ref()}>
                <we-tooltip content="Copy every reply's trace" placement="bottom">
                  <we-button
                    variant="bare"
                    size="sm"
                    aria-label="Copy every reply's trace"
                    data-testid="assistant-copy-traces"
                    onClick={() => void copied(assistant.trace!.copyConversation(ref()!.id), 'all')}
                  >
                    <we-icon name={copiedNow() === 'all' ? 'check' : 'bug'} size="sm" />
                  </we-button>
                </we-tooltip>
              </Show>
              <we-tooltip content="Start the conversation over" placement="bottom">
                <we-button variant="bare" size="sm" aria-label="Start over" onClick={() => void startOver()}>
                  <we-icon name="arrow-counter-clockwise" size="sm" />
                </we-button>
              </we-tooltip>
            </Row>
          </Show>
          <Show when={!assistant.assistantAvailable()}>
            <we-text fontSize="200" color="text-muted" textAlign="center">
              The assistant needs a language model, and this node has none that can hold a conversation. One can be
              added in the app's settings.
            </we-text>
          </Show>
          <Show when={messages().length === 0 && assistant.assistantAvailable()}>
            <we-text prop:fontSize={props.centred ? '600' : '500'} fontWeight="600" textAlign="center">
              {assistant.assistantCentred() ? FIRST_QUESTION : LATER_QUESTION}
            </we-text>
          </Show>
          <Show when={messages().length > 0}>
            <Column
              width="100%"
              maxHeight={props.centred ? '50vh' : undefined}
              flex={props.centred ? undefined : '1'}
              minHeight="0"
              overflowY="auto"
              gap="300"
              p="300"
              r="500"
              bg="surface"
              shadow="200"
              border={`1px solid ${tokenVar('color', 'border')}`}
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
              bg="surface"
              shadow="200"
              flexShrink="0"
              border={`1px solid ${tokenVar('color', 'border')}`}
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
    </Column>
  );
}

/**
 * The assistant over the whole of a new space: what it is given to draw (the panel, and the space's
 * top in it), filling the space's area. The space's area rather than the window: the host draws this
 * over the template and under the app's own pages, so settings open over it as over any space.
 *
 * When the space has a layout of its own and the assistant docks, this does not vanish: it closes
 * from its left edge toward the panel opening at the right, while the space's area narrows to make
 * room, so the moment reads as the whole screen moving into the panel beside what it built.
 */
export function AssistantCentred(props: { children?: JSX.Element }) {
  const assistant = useStore('assistantStore');
  const [shown, setShown] = createSignal(assistant.assistantCentred());
  const [leaving, setLeaving] = createSignal(false);
  createEffect(
    on(assistant.assistantCentred, (centred) => {
      if (centred) {
        setLeaving(false);
        setShown(true);
        return;
      }
      if (!shown()) return;
      setLeaving(true);
      const done = setTimeout(() => {
        setShown(false);
        setLeaving(false);
      }, LEAVE_MS);
      onCleanup(() => clearTimeout(done));
    }),
  );
  return (
    <Show when={shown()}>
      {/* `inert` while it goes, so nothing on its way out takes a click meant for the space. */}
      <div ref={(el) => createEffect(() => el.toggleAttribute('inert', leaving()))} style={{ display: 'contents' }}>
        <Column
          position="absolute"
          top="0"
          left="0"
          width="100%"
          height="100%"
          opacity={leaving() ? 0 : 1}
          transition={`clip-path ${LEAVE_MS}ms cubic-bezier(0.4, 0, 0.2, 1), opacity ${LEAVE_MS}ms ease-in`}
          // No design-system prop for a clip: it is what makes the screen close toward the panel.
          styles={{ 'clip-path': leaving() ? 'inset(0 0 0 100%)' : 'inset(0 0 0 0)' }}
          data-testid="assistant-centred"
        >
          {props.children}
        </Column>
      </div>
    </Show>
  );
}

/** How long the assistant over the whole space takes to close into its panel. */
const LEAVE_MS = 500;

export default AssistantPanel;
