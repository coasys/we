/**
 * The top of the assistant's panel: where it is, and the conversation.
 *
 * One place button: the space's tile (or the person's own mark), its name, and under it "Assistant ·
 * on the Repairs page". Pressed, it lists every place the assistant can be (the person's own, the
 * space on screen, and any other space with something running, unseen or waiting), each with its
 * dot. Then a new conversation, the conversations of this place (a dot when one came back while the
 * person was elsewhere), full screen and close.
 *
 * Under it, the conversation's title, with the Preview / Edit pair where the layout can be edited by
 * hand. Everything is the store's to decide; this draws it and passes presses back.
 */
import type { AssistantNotice, AssistantPlace } from '@shared/stores/AssistantStore';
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

/** A place's mark: the space's tile, or the person's own. */
function PlaceMark(props: { place: AssistantPlace | undefined; size?: string }) {
  return (
    <span style={{ position: 'relative', display: 'inline-flex', 'flex-shrink': '0' }}>
      <Show
        when={props.place && props.place.id !== PERSONAL}
        fallback={
          <Row width="28px" height="28px" r="300" ax="center" ay="center" bg="accent-soft" color="accent-text">
            <we-icon name="user" size="sm" />
          </Row>
        }
      >
        <we-avatar
          size={props.size ?? 'sm'}
          shape="tile"
          fill="vivid"
          image={props.place!.avatar}
          initials={props.place!.name}
          hash={props.place!.id}
        />
      </Show>
    </span>
  );
}

/** The page the person is on, as a header names it: `/repairs` is "the Repairs page". */
export function pageWords(path: string): string {
  const last = path.split('?')[0].split('/').filter(Boolean).pop();
  if (!last) return '';
  const name = decodeURIComponent(last).replace(/[-_]+/g, ' ');
  return `the ${name[0].toUpperCase()}${name.slice(1)} page`;
}

/** A plain icon button with a tooltip. */
function TopButton(props: {
  icon: string;
  label: string;
  testid?: string;
  pressed?: boolean;
  onClick: () => void;
  children?: JSX.Element;
}) {
  return (
    <we-tooltip content={props.label} placement="bottom">
      <we-button
        variant="bare"
        size="sm"
        square
        color="text-muted"
        attr:aria-label={props.label}
        attr:aria-pressed={props.pressed}
        attr:data-testid={props.testid}
        onClick={() => props.onClick()}
      >
        <span style={{ position: 'relative', display: 'inline-flex' }}>
          <we-icon name={props.icon} size="sm" />
          {props.children}
        </span>
      </we-button>
    </we-tooltip>
  );
}

export function AssistantHeader(props: {
  /** The Preview / Edit pair, where the layout can be edited by hand. */
  layoutSwitch?: JSX.Element;
  fullScreen: boolean;
  onFullScreen: () => void;
}) {
  const assistant = useStore('assistantStore');
  // The popovers open and close themselves on their trigger; a choice inside one closes it here.
  let placesMenu: HTMLElement & { open: boolean } = undefined!;
  let historyMenu: HTMLElement & { open: boolean } = undefined!;
  const current = () => assistant.places().find((p) => p.id === assistant.place());
  const elsewhere = () => assistant.places().find((p) => p.id !== assistant.place() && p.notice);
  const shownId = () => assistant.chatInView()?.id ?? null;
  const title = () => assistant.chats().find((c) => c.ref.id === shownId())?.label;
  const where = () => {
    if (assistant.libraryAt?.() != null && current()?.id !== PERSONAL) return 'Assistant · in the library';
    const page = pageWords(assistant.pagePath?.() ?? '');
    return current()?.id === PERSONAL ? 'Your own, wherever you are' : page ? `Assistant · on ${page}` : 'Assistant';
  };
  const unseen = () => assistant.chats().find((c) => c.ref.id !== shownId() && c.notice)?.notice;

  return (
    <Column width="100%" gap="0" data-testid="assistant-tabs">
      <Row ay="center" gap="100" width="100%" px="300" py="250">
        <we-popover
          placement="bottom-start"
          ref={((el: HTMLElement) => (placesMenu = el as typeof placesMenu)) as unknown as HTMLElement}
          style={{ flex: '1', 'min-width': '0' }}
        >
          <we-button
            slot="trigger"
            variant="bare"
            size="md"
            gap="250"
            px="100"
            maxWidth="100%"
            data-testid="assistant-place-button"
            aria-haspopup="menu"
          >
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              <PlaceMark place={current()} />
              <NoticeDot notice={elsewhere()?.notice} />
            </span>
            <Column gap="0" ax="start" minWidth="0">
              <we-text fontSize="200" fontWeight="medium" truncate>
                {current()?.id === PERSONAL ? 'Personal' : (current()?.name ?? 'Assistant')}
              </we-text>
              <we-text variant="footnote" color="text-muted" truncate>
                {where()}
              </we-text>
            </Column>
            <we-icon name="caret-down" size="xs" color="text-faint" />
          </we-button>
          <div slot="content">
            <Column bg="surface-raised" r="500" p="150" gap="050" shadow="lg" minWidth="240px">
              <we-text variant="overline" color="text-faint" px="200" py="100">
                Talk to the assistant about
              </we-text>
              <For each={assistant.places()}>
                {(place) => (
                  <we-button
                    variant="bare"
                    size="sm"
                    ax="start"
                    gap="250"
                    width="100%"
                    aria-pressed={place.id === assistant.place()}
                    data-testid="assistant-place"
                    attr:data-place={place.id}
                    bg={place.id === assistant.place() ? 'selected' : undefined}
                    onClick={() => {
                      assistant.choosePlace(place.id);
                      placesMenu.open = false;
                    }}
                  >
                    <span style={{ position: 'relative', display: 'inline-flex' }}>
                      <PlaceMark place={place} size="xs" />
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
          </div>
        </we-popover>
        <TopButton
          icon="note-pencil"
          label="New conversation"
          testid="assistant-new-chat"
          onClick={() => assistant.chooseChat(null)}
        />
        <we-popover
          placement="bottom-end"
          ref={((el: HTMLElement) => (historyMenu = el as typeof historyMenu)) as unknown as HTMLElement}
        >
          <span slot="trigger">
            <TopButton
              icon="clock-counter-clockwise"
              label="Conversations"
              testid="assistant-history"
              onClick={() => undefined}
            >
              <NoticeDot notice={unseen()} />
            </TopButton>
          </span>
          <div slot="content">
            <Column
              bg="surface-raised"
              r="500"
              p="150"
              gap="050"
              shadow="lg"
              width="280px"
              maxHeight="360px"
              overflowY="auto"
            >
              <we-text variant="overline" color="text-faint" px="200" py="100">
                Conversations here
              </we-text>
              <Show when={assistant.chats().length === 0}>
                <we-text variant="footnote" color="text-muted" px="200" py="100">
                  None yet.
                </we-text>
              </Show>
              <For each={assistant.chats()}>
                {(chat) => (
                  <Row
                    ay="center"
                    gap="050"
                    r="300"
                    bg={shownId() === chat.ref.id ? 'selected' : undefined}
                    data-testid="assistant-chat"
                  >
                    <we-button
                      variant="bare"
                      size="sm"
                      ax="start"
                      gap="200"
                      flex="1"
                      minWidth="0"
                      aria-pressed={shownId() === chat.ref.id}
                      onClick={() => {
                        assistant.chooseChat(chat.ref.id);
                        historyMenu.open = false;
                      }}
                    >
                      <we-icon name="chat-circle" size="xs" color="text-faint" />
                      <we-text fontSize="200" truncate flex="1" textAlign="start">
                        {chat.label || 'New conversation'}
                      </we-text>
                      <NoticeDot notice={chat.notice} inline />
                    </we-button>
                    <Show when={!chat.busy}>
                      <we-button
                        variant="bare"
                        size="xs"
                        square
                        color="text-faint"
                        aria-label="Delete this conversation"
                        data-testid="assistant-chat-delete"
                        onClick={() => void assistant.conversations.delete(chat.ref)}
                      >
                        <we-icon name="trash" size="xs" />
                      </we-button>
                    </Show>
                  </Row>
                )}
              </For>
            </Column>
          </div>
        </we-popover>
        <TopButton
          icon={props.fullScreen ? 'arrows-in-simple' : 'arrows-out-simple'}
          label={props.fullScreen ? 'Back to the panel' : 'Full screen'}
          testid="assistant-full-screen"
          pressed={props.fullScreen}
          onClick={props.onFullScreen}
        />
        <TopButton
          icon="x"
          label="Close the assistant"
          testid="assistant-close"
          onClick={() => assistant.closeAssistant()}
        />
      </Row>
      <Show when={title() || props.layoutSwitch}>
        <Row
          ay="center"
          gap="200"
          px="400"
          py="200"
          minHeight="44px"
          borderTop={`1px solid ${tokenVar('color', 'border')}`}
        >
          <we-text fontSize="200" fontWeight="medium" truncate flex="1">
            {title() ?? ''}
          </we-text>
          {props.layoutSwitch}
        </Row>
      </Show>
    </Column>
  );
}
