/**
 * The top of the assistant's panel: where it is, and which conversation.
 *
 * Two rows. Places first — the person's own and the space on screen, then any other space with
 * something running, unseen or waiting on them — and under them the conversations of the place
 * shown, newest first, with a way to start another. A dot marks what came back while the person was
 * elsewhere, in the accent; one waiting on them (a question, options to pick from) is in the warning
 * colour and a step larger, the same pair the sidebar's faces carry.
 *
 * Everything here is the store's to decide (`assistantStore.places`, `chats`, `assistant*Notice`):
 * this only draws it and passes presses back.
 */
import type { AssistantChat, AssistantNotice, AssistantPlace } from '@shared/stores/AssistantStore';
import { PERSONAL } from '@shared/stores/AssistantStore';
import { Column, Row } from '@we/components/solid';
import { tokenVar } from '@we/design-utils';
import type { JSX } from 'solid-js';
import { For, Show } from 'solid-js';

import { useStore } from '../../stores/useStore';

/** The mark for something unseen, at a corner of what it is about. */
export function NoticeDot(props: { notice: AssistantNotice | undefined; inline?: boolean }) {
  return (
    <Show when={props.notice}>
      {(notice) => (
        <span
          aria-label={notice() === 'waiting' ? 'Waiting on you' : 'New reply'}
          data-testid="assistant-notice"
          data-notice={notice()}
          style={{
            ...(props.inline ? {} : { position: 'absolute', top: '-2px', right: '-2px' }),
            display: 'inline-block',
            'flex-shrink': '0',
            width: notice() === 'waiting' ? '9px' : '7px',
            height: notice() === 'waiting' ? '9px' : '7px',
            'border-radius': '50%',
            background: tokenVar('color', notice() === 'waiting' ? 'warning' : 'accent'),
            'box-shadow': `0 0 0 2px ${tokenVar('color', 'page')}`,
          }}
        />
      )}
    </Show>
  );
}

function PlaceTab(props: { place: AssistantPlace; onPick: () => void }) {
  const personal = () => props.place.id === PERSONAL;
  return (
    <we-tooltip content={personal() ? 'Your own conversations, wherever you are' : props.place.name} placement="bottom">
      <we-button
        variant={props.place.here ? 'soft' : 'bare'}
        size="sm"
        r="pill"
        px="200"
        gap="150"
        aria-pressed={props.place.here}
        data-testid="assistant-place"
        attr:data-place={props.place.id}
        onClick={() => props.onPick()}
      >
        <span style={{ position: 'relative', display: 'inline-flex' }}>
          <Show when={!personal()} fallback={<we-icon name="user-circle" size="sm" />}>
            <we-avatar size="xs" image={props.place.avatar} initials={props.place.name} hash={props.place.id} />
          </Show>
          <NoticeDot notice={props.place.notice} />
        </span>
        <we-text fontSize="200" truncate maxWidth="10rem" color={props.place.here ? 'text' : 'text-muted'}>
          {props.place.name}
        </we-text>
        <Show when={props.place.busy}>
          <we-animated-icon name="spinner" size="xs" />
        </Show>
      </we-button>
    </we-tooltip>
  );
}

function ChatTab(props: { chat: AssistantChat; shown: boolean; onPick: () => void; onDelete: () => void }) {
  return (
    <Row
      ay="center"
      gap="050"
      flexShrink="0"
      maxWidth="14rem"
      r="300"
      bg={props.shown ? 'surface-raised' : undefined}
      border={`1px solid ${props.shown ? tokenVar('color', 'border') : 'transparent'}`}
      data-testid="assistant-chat"
    >
      <we-button
        variant="bare"
        size="xs"
        minWidth="0"
        gap="100"
        aria-pressed={props.shown}
        onClick={() => props.onPick()}
      >
        <NoticeDot notice={props.chat.notice} inline />
        <we-text fontSize="100" truncate color={props.shown ? 'text' : 'text-muted'}>
          {props.chat.label || 'New conversation'}
        </we-text>
      </we-button>
      <Show when={props.shown && !props.chat.busy}>
        <we-tooltip content="Delete this conversation" placement="bottom">
          <we-button
            variant="bare"
            size="xs"
            square
            aria-label="Delete this conversation"
            data-testid="assistant-chat-delete"
            onClick={() => props.onDelete()}
          >
            <we-icon name="x" size="xs" />
          </we-button>
        </we-tooltip>
      </Show>
    </Row>
  );
}

/** The two rows, with what the caller puts at the end of the first (the layout switch, the close). */
export function AssistantTabs(props: { end?: JSX.Element }) {
  const assistant = useStore('assistantStore');
  const shownId = () => assistant.chatInView()?.id ?? null;
  return (
    <Column width="100%" gap="200" data-testid="assistant-tabs">
      <Row ay="center" gap="100" width="100%">
        <Row ay="center" gap="100" flex="1" minWidth="0" overflowX="auto">
          <For each={assistant.places()}>
            {(place) => <PlaceTab place={place} onPick={() => assistant.choosePlace(place.id)} />}
          </For>
        </Row>
        {props.end}
      </Row>
      <Row ay="center" gap="100" width="100%">
        <Row ay="center" gap="100" flex="1" minWidth="0" overflowX="auto">
          <For each={assistant.chats()}>
            {(chat) => (
              <ChatTab
                chat={chat}
                shown={shownId() === chat.ref.id}
                onPick={() => assistant.chooseChat(chat.ref.id)}
                onDelete={() => void assistant.conversations.delete(chat.ref)}
              />
            )}
          </For>
          <Show when={shownId() === null && assistant.chats().length > 0}>
            <Row
              ay="center"
              px="200"
              py="050"
              r="300"
              bg="surface-raised"
              border={`1px solid ${tokenVar('color', 'border')}`}
              flexShrink="0"
            >
              <we-text fontSize="100">New conversation</we-text>
            </Row>
          </Show>
        </Row>
        <we-tooltip content="New conversation" placement="bottom">
          <we-button
            variant="bare"
            size="xs"
            square
            aria-label="New conversation"
            data-testid="assistant-new-chat"
            disabled={shownId() === null}
            onClick={() => assistant.chooseChat(null)}
          >
            <we-icon name="plus" size="sm" />
          </we-button>
        </we-tooltip>
      </Row>
    </Column>
  );
}
