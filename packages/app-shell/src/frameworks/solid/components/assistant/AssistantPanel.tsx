/**
 * The space's assistant — its conversation and the field to talk to it in.
 *
 * Drawn in two places by the same body: in the middle of a new space, where the conversation is the
 * whole of what there is (`AssistantCentred`), and as a dock at an edge once the space has a layout
 * of its own to look at. The store decides which (`assistantCentred`); this draws either.
 *
 * Reads the conversation through `assistantStore.conversations`, the port the AI chat reads a
 * node's conversations through, and draws a reply the way the chat does: its steps as they happen,
 * then its words. Beneath a reply, the ways to what it made ("Show me") and its Undo; above the
 * field, a question the reply is waiting on, or the options it has put in front of the person.
 * Beside the field, a mic: what is said shows above it as it is heard, and goes after a pause.
 */
import type { AgentConversationMessage, AgentConversationRef } from '@we/backend-shared';
import { AgentSteps, Column, Row } from '@we/components/solid';
import { tokenVar } from '@we/design-utils';
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js';

import { useStore } from '../../stores/useStore';
import { askBefore, replyRunning, unfinishedWords } from '../chat/chatState';

/** The opening question on a new space, and what a later one asks. */
const FIRST_QUESTION = 'What would you like to use this space for?';
const LATER_QUESTION = 'What would you like to change?';

export function AssistantPanel(props: { centred?: boolean }) {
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

  async function startOver() {
    const current = ref();
    if (!current || running()) return;
    await port.delete(current);
  }

  /* ── Pieces both layouts draw ─────────────────────────────────────────── */

  const messageList = () => (
    <For each={messages()}>
      {(message) => (
        <Column
          data-testid={message.role === 'assistant' ? 'assistant-reply' : undefined}
          r="400"
          gap="200"
          p={message.role === 'user' ? '300' : '0'}
          bg={message.role === 'user' ? 'accent-soft' : undefined}
          maxWidth={message.role === 'user' ? '90%' : '100%'}
          alignSelf={message.role === 'user' ? 'flex-end' : 'flex-start'}
        >
          <Show when={message.role === 'assistant' && (message.steps?.length ?? 0) > 0}>
            <AgentSteps steps={message.steps ?? []} running={message.status === 'running'} />
          </Show>
          <Show when={message.text}>
            <we-markdown content={message.text} markdownGap="400" />
          </Show>
          <Show
            when={
              message.role === 'assistant' &&
              (assistant.actionsOf(message.id).length > 0 || assistant.undoState(message.id))
            }
          >
            <Row gap="200" wrap ay="center">
              <For each={assistant.actionsOf(message.id)}>
                {(action) => (
                  <we-button size="xs" variant="soft" onClick={() => assistant.runAction(action)}>
                    {action.label}
                  </we-button>
                )}
              </For>
              <Show when={assistant.undoState(message.id) === 'available' && message.status !== 'running'}>
                <we-button
                  size="xs"
                  variant="ghost"
                  data-testid="assistant-undo"
                  disabled={running()}
                  onClick={() => void undo(message.id)}
                >
                  <we-icon name="arrow-u-up-left" size="xs" />
                  Undo
                </we-button>
              </Show>
              <Show when={assistant.undoState(message.id) === 'undone'}>
                <we-text variant="footnote" color="text-muted">
                  {undid()?.id === message.id ? undid()!.said : 'Undone.'}
                </we-text>
              </Show>
            </Row>
          </Show>
          <Show when={message.status && message.status !== 'done' && message.status !== 'running'}>
            <Row ay="center" gap="200" wrap>
              <we-text variant="footnote" color={message.status === 'failed' ? 'danger-text' : 'text-muted'}>
                {message.error
                  ? `${unfinishedWords(message.status!)}: ${message.error}`
                  : unfinishedWords(message.status!)}
              </we-text>
              <Show when={askBefore(messages(), message.id)}>
                <we-button variant="ghost" size="xs" onClick={() => void send(askBefore(messages(), message.id))}>
                  Send again
                </we-button>
              </Show>
            </Row>
          </Show>
        </Column>
      )}
    </For>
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

  const heardRow = () => (
    <>
      {/* What the mic has heard and not yet sent, with how loud it is hearing. */}
      <Show when={assistant.listening() !== 'off' || assistant.heard()}>
        <Row px="300" pt="200" gap="200" ay="center" flexShrink="0" data-testid="assistant-heard">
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
          <we-text fontSize="200" color={assistant.heard() ? 'text' : 'text-muted'}>
            {assistant.heard() || (assistant.listening() === 'starting' ? 'Starting the mic…' : 'Listening…')}
          </we-text>
        </Row>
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
    <Show
      when={props.centred}
      fallback={
        <Column width="100%" height="100%" bg="surface" data-testid="assistant-panel">
          <Row ax="between" ay="center" gap="200" px="300" py="200" flexShrink="0">
            <Row ay="center" gap="200" minWidth="0">
              <we-icon name="magic-wand" size="sm" color="accent-text" />
              <we-text fontSize="300" fontWeight="600" truncate>
                Assistant
              </we-text>
            </Row>
            <Row ay="center" gap="100">
              <Show when={messages().length > 0}>
                <we-tooltip content="Start the conversation over" placement="bottom">
                  <we-button variant="bare" size="sm" aria-label="Start over" onClick={() => void startOver()}>
                    <we-icon name="arrow-counter-clockwise" size="sm" />
                  </we-button>
                </we-tooltip>
              </Show>
              {/* Docked, the frame's titlebar carries the close; centred, there is no frame. */}
              <Show when={props.centred}>
                <we-button variant="bare" size="sm" aria-label="Close" onClick={() => assistant.closeAssistant()}>
                  <we-icon name="x" size="sm" />
                </we-button>
              </Show>
            </Row>
          </Row>

          <Column flex="1" minHeight="0" overflowY="auto" p="300" gap="300">
            <Show when={!assistant.assistantAvailable()}>
              <we-text fontSize="200" color="text-muted">
                The assistant needs a language model, and this node has none that can hold a conversation. One can be
                added in the app's settings.
              </we-text>
            </Show>
            <Show when={messages().length === 0 && assistant.assistantAvailable()}>
              <Column ax="center" ay="center" gap="300" flex="1" p="400">
                <we-text prop:fontSize={props.centred ? '600' : '400'} fontWeight="600" textAlign="center">
                  {assistant.assistantCentred() ? FIRST_QUESTION : LATER_QUESTION}
                </we-text>
                <we-text fontSize="200" color="text-muted" textAlign="center">
                  Say it in your own words. It builds as you talk, and you see each step.
                </we-text>
              </Column>
            </Show>
            {messageList()}
            <div ref={end} style={{ 'scroll-margin-block-end': 'var(--we-space-300, 12px)' }} />
          </Column>

          {confirmCard()}
          {choicesCard()}
          {heardRow()}
          {problemLines()}
          <Show when={assistant.assistantAvailable()}>
            <Row px="300" py="300" gap="200" ay="center" flexShrink="0">
              <we-input
                data-testid="assistant-input"
                style={{ flex: '1' }}
                value={draft()}
                placeholder={messages().length ? 'Ask for a change…' : 'Describe what it’s for…'}
                on:input={(e: CustomEvent<string>) => setDraft(e.detail)}
                on:keydown={(e: CustomEvent<{ key: string; isComposing?: boolean }>) => {
                  if (e.detail?.key === 'Enter' && !e.detail.isComposing && !running()) void send();
                }}
              />
              <Show when={assistant.canListen()}>
                <we-tooltip
                  content={assistant.listening() === 'off' ? 'Talk instead of typing' : 'Stop listening'}
                  placement="top"
                >
                  <we-button
                    size="sm"
                    variant={assistant.listening() === 'off' ? 'ghost' : 'soft'}
                    aria-label={assistant.listening() === 'off' ? 'Talk' : 'Stop listening'}
                    aria-pressed={assistant.listening() !== 'off'}
                    data-testid="assistant-mic"
                    disabled={assistant.listening() === 'starting'}
                    onClick={() =>
                      void (assistant.listening() === 'off' ? assistant.startListening() : assistant.stopListening())
                    }
                  >
                    <we-icon name={assistant.listening() === 'off' ? 'microphone' : 'microphone-slash'} size="sm" />
                  </we-button>
                </we-tooltip>
              </Show>
              <Show
                when={running()}
                fallback={
                  <we-button size="sm" aria-label="Send" onClick={() => void send()} disabled={draft().trim() === ''}>
                    <we-icon name="paper-plane-tilt" size="sm" />
                  </we-button>
                }
              >
                <we-button
                  size="sm"
                  variant="soft"
                  aria-label="Stop"
                  onClick={() => {
                    const current = ref();
                    if (current) void port.cancel(current);
                  }}
                >
                  <we-icon name="stop" size="sm" />
                </we-button>
              </Show>
            </Row>
          </Show>
        </Column>
      }
    >
      {/*
        Centred: no card and no title bar, just the question and the field to answer it in, over a
        field that moves with the pointer and carries waves while the assistant thinks. The space is
        empty, so there is nothing for a card to separate it from.
      */}
      <Column
        position="relative"
        width="100%"
        height="100%"
        ax="center"
        ay="center"
        p="400"
        data-testid="assistant-panel"
      >
        {/*
          The page's own colour over whatever the space has drawn, so the question and the field are not
          read against the space's own text. Not quite opaque: the space is still there, behind.
        */}
        <Column position="absolute" top="0" left="0" width="100%" height="100%" bg="page" opacity={0.92} />
        <Column position="absolute" top="0" left="0" width="100%" height="100%">
          <we-network-field pulse={running()} flex="1" data-testid="assistant-field" />
        </Column>
        <Column
          position="relative"
          width="100%"
          maxWidth="560px"
          maxHeight="100%"
          ax="center"
          gap="400"
          pointerEvents="auto"
        >
          <Row width="100%" ax="end" gap="100">
            <Show when={messages().length > 0}>
              <we-tooltip content="Start the conversation over" placement="bottom">
                <we-button variant="bare" size="sm" aria-label="Start over" onClick={() => void startOver()}>
                  <we-icon name="arrow-counter-clockwise" size="sm" />
                </we-button>
              </we-tooltip>
            </Show>
            <we-button variant="bare" size="sm" aria-label="Close" onClick={() => assistant.closeAssistant()}>
              <we-icon name="x" size="sm" />
            </we-button>
          </Row>
          <Show when={!assistant.assistantAvailable()}>
            <we-text fontSize="200" color="text-muted" textAlign="center">
              The assistant needs a language model, and this node has none that can hold a conversation. One can be
              added in the app's settings.
            </we-text>
          </Show>
          <Show when={messages().length === 0 && assistant.assistantAvailable()}>
            <we-text fontSize="600" fontWeight="600" textAlign="center">
              {assistant.assistantCentred() ? FIRST_QUESTION : LATER_QUESTION}
            </we-text>
          </Show>
          <Show when={messages().length > 0}>
            <Column
              width="100%"
              maxHeight="50vh"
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
          <Row ay="center" gap="200" minHeight="20px" data-testid="assistant-heard">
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
    </Show>
  );
}

/**
 * The assistant in the middle of a new space, over the whole of it: the question, the field to answer
 * in, and the moving field behind them. Everything around it stays usable — people, the call, the
 * settings — so only the question and the field take the pointer.
 *
 * When the space has a layout of its own and the assistant docks, this fades rather than vanishing,
 * so the moment reads as the conversation moving aside for what it built.
 */
export function AssistantCentred() {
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
      {/* `inert` while it fades, so nothing on its way out takes a click meant for the space. */}
      <div ref={(el) => createEffect(() => el.toggleAttribute('inert', leaving()))} style={{ display: 'contents' }}>
        <Column
          position="fixed"
          top="0"
          left="0"
          width="100vw"
          height="100vh"
          pointerEvents="none"
          zIndex="20"
          opacity={leaving() ? 0 : 1}
          transition={`opacity ${LEAVE_MS}ms ease`}
          data-testid="assistant-centred"
        >
          <AssistantPanel centred />
        </Column>
      </div>
    </Show>
  );
}

/** How long the centred assistant takes to fade once it docks. */
const LEAVE_MS = 900;

export default AssistantPanel;
