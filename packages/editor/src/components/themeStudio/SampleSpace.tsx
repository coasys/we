/**
 * The studio's sample space: a small community's home page — a sidebar, a feed and the week ahead —
 * drawn with the design system's own parts, so every role it uses lands where it would in a real
 * space.
 *
 * Each painted part says which roles paint it (`data-paints`) and, where its corners are the theme's,
 * which family's (`data-corners`), which is what clicking it in the studio reads.
 */
import { Column, Row } from '@we/components/solid';
import { For, type JSX } from 'solid-js';

// The marks are written `attr:data-paints` and `attr:data-corners`: Solid sets any other name on a
// custom element as a property, which the inspector's `closest('[data-paints]')` cannot see.

const NAV = [
  ['house', 'Home'],
  ['chat-circle-dots', 'Posts'],
  ['calendar-blank', 'Events'],
  ['users-three', 'Members'],
  ['book-open', 'Guides'],
] as const;

function Avatar(props: { initials: string; tone: string; size?: string }) {
  return <we-avatar initials={props.initials} size={props.size ?? 'sm'} tone={props.tone} fill="vivid" />;
}

function Post(props: {
  initials: string;
  tone: string;
  name: string;
  meta: string;
  badge: JSX.Element;
  children: JSX.Element;
  foot?: JSX.Element;
}) {
  return (
    <Column
      bg="surface"
      border="1px solid border"
      r="surface"
      p="surface"
      gap="related"
      width="100%"
      attr:data-paints="surface border text"
      attr:data-corners="surface"
    >
      <Row ay="center" gap="related" width="100%">
        <Avatar initials={props.initials} tone={props.tone} />
        <Column gap="0" flex="1" minWidth="0">
          <we-text fontSize="250" fontWeight="semibold" color="text">
            {props.name}
          </we-text>
          <we-text fontSize="150" color="text-muted" attr:data-paints="textMuted">
            {props.meta}
          </we-text>
        </Column>
        {props.badge}
      </Row>
      <we-text fontSize="250" color="text" lineHeight="relaxed">
        {props.children}
      </we-text>
      {props.foot}
    </Column>
  );
}

function Event(props: { day: string; month: string; name: string; where: string }) {
  return (
    <Row ay="center" gap="related" width="100%">
      <Column
        ax="center"
        ay="center"
        gap="0"
        width="40px"
        height="40px"
        r="item"
        bg="accent-soft"
        color="accent-text"
        attr:data-paints="accentSoft accentText"
        attr:data-corners="item"
      >
        <we-text fontSize="250" fontWeight="bold" color="accent-text">
          {props.day}
        </we-text>
        <we-text fontSize="50" fontWeight="bold" color="accent-text">
          {props.month}
        </we-text>
      </Column>
      <Column gap="0" minWidth="0">
        <we-text fontSize="200" fontWeight="semibold" color="text">
          {props.name}
        </we-text>
        <we-text fontSize="150" color="text-muted">
          {props.where}
        </we-text>
      </Column>
    </Row>
  );
}

function Card(props: { title: string; children: JSX.Element }) {
  return (
    <Column
      bg="surface"
      border="1px solid border"
      r="surface"
      p="surface"
      gap="peers"
      width="100%"
      attr:data-paints="surface border"
      attr:data-corners="surface"
    >
      <we-text variant="overline" color="text-muted">
        {props.title}
      </we-text>
      {props.children}
    </Column>
  );
}

/** The sample space, filling its box. Drawn in whatever theme the box wears. */
export function SampleSpace(props: {
  /** At a phone's width: no sidebar, and the feed or the week ahead on its own. */
  compact?: boolean;
  /** Which of the two a compact space shows. */
  view?: 'feed' | 'week';
}) {
  const week = () => props.compact && props.view === 'week';
  return (
    <Row width="100%" height="100%" bg="page" color="text" overflow="hidden" attr:data-paints="page text">
      {/* The space's own sidebar. */}
      <Column
        width="200px"
        flex="0 0 auto"
        height="100%"
        bg="chrome"
        borderRight="1px solid border"
        p="300"
        gap="peers"
        display={props.compact ? 'none' : undefined}
        attr:data-paints="chrome border"
      >
        <Row ay="center" gap="related" p="100">
          <Column
            ax="center"
            ay="center"
            width="34px"
            height="34px"
            r="item"
            bg="accent"
            color="on-accent"
            attr:data-paints="accent onAccent"
            attr:data-corners="item"
          >
            <we-text fontWeight="bold" color="on-accent">
              E
            </we-text>
          </Column>
          <Column gap="0">
            <we-text fontSize="250" fontWeight="semibold" color="text">
              Elm Street
            </we-text>
            <we-text fontSize="150" color="text-muted">
              128 members
            </we-text>
          </Column>
        </Row>
        <Column gap="lines">
          <For each={NAV}>
            {([icon, label], i) => (
              <Row
                ay="center"
                gap="related"
                px="300"
                py="200"
                r="item"
                bg={i() === 0 ? 'selected' : undefined}
                color={i() === 0 ? 'on-selected' : 'text-muted'}
                attr:data-paints={i() === 0 ? 'selected onSelected' : 'textMuted itemHover'}
                attr:data-corners="item"
              >
                <we-icon name={icon} size="sm" />
                <we-text flex="1" fontSize="200" prop:fontWeight={i() === 0 ? 'semibold' : 'regular'}>
                  {label}
                </we-text>
                {i() === 1 ? (
                  <Column width="7px" height="7px" r="full" bg="warning" attr:data-paints="warning" />
                ) : null}
              </Row>
            )}
          </For>
        </Column>
        <Column flex="1" />
        <Row ay="center" gap="related" p="100">
          <Avatar initials="IO" tone="teal" />
          <we-text fontSize="200" color="text-muted">
            You
          </we-text>
        </Row>
      </Column>

      {/* The feed. */}
      <Column
        flex="1"
        minWidth="0"
        height="100%"
        p={props.compact ? '400' : '600'}
        gap="peers"
        overflow="hidden"
        display={week() ? 'none' : undefined}
      >
        <Column gap="lines">
          <we-text fontSize="600" fontWeight="bold" color="text" attr:data-paints="text">
            This week on Elm Street
          </we-text>
          <we-text fontSize="250" color="text-muted" attr:data-paints="textMuted">
            Seed swap on Saturday, and the new beds are in.
          </we-text>
        </Column>
        <Row
          ay="center"
          gap="related"
          p="150"
          pl="200"
          r="pill"
          bg="surface-sunken"
          border="1px solid field-border"
          width="100%"
          attr:data-paints="surfaceSunken fieldBorder placeholder"
          attr:data-corners="input"
        >
          <Avatar initials="IO" tone="teal" />
          <we-text flex="1" fontSize="250" color="placeholder">
            Share something…
          </we-text>
          <we-button variant="solid" size="sm" attr:data-paints="accent onAccent" attr:data-corners="control">
            Post
          </we-button>
        </Row>
        <Post
          initials="MA"
          tone="orange"
          name="Maya Adeyemi"
          meta="2 hours ago · Gardening"
          badge={
            <we-badge tone="warning" size="sm" attr:data-paints="warningSoft warningText" attr:data-corners="control">
              New
            </we-badge>
          }
          foot={
            <Row ay="center" gap="related">
              <we-text fontSize="200" fontWeight="semibold" color="accent-text" attr:data-paints="accentText">
                #harvest
              </we-text>
              <Row ay="center" gap="tight" color="text-muted">
                <we-icon name="heart" size="xs" />
                <we-text fontSize="150">12</we-text>
              </Row>
              <Row ay="center" gap="tight" color="text-muted">
                <we-icon name="chat-circle-dots" size="xs" />
                <we-text fontSize="150">4</we-text>
              </Row>
            </Row>
          }
        >
          The tomatoes by the east fence are ready. Bring a bag on Saturday: there are far more than we can eat.
        </Post>
        <Post
          initials="TK"
          tone="purple"
          name="Tom Kerr"
          meta="Yesterday · Notices"
          badge={
            <we-badge tone="success" size="sm" attr:data-paints="successSoft successText" attr:data-corners="control">
              Done
            </we-badge>
          }
        >
          Water butts are connected. Thanks to everyone who helped dig on Sunday.
        </Post>
      </Column>

      {/* The week ahead. */}
      <Column
        width={props.compact ? '100%' : '250px'}
        flex="0 0 auto"
        height="100%"
        p="400"
        gap="group"
        display={props.compact && !week() ? 'none' : undefined}
      >
        <Card title="Coming up">
          <Event day="14" month="DEC" name="Seed swap" where="Sat · Community hall" />
          <Event day="21" month="DEC" name="Winter planting" where="Sun · East beds" />
          <we-button
            variant="outline"
            size="sm"
            width="100%"
            attr:data-paints="borderStrong text"
            attr:data-corners="control"
          >
            See all events
          </we-button>
        </Card>
        <Card title="Jobs this week">
          <we-checkbox checked attr:data-paints="accent onAccent text">
            Turn the compost
          </we-checkbox>
          <we-checkbox attr:data-paints="fieldBorder text">Fix the shed door</we-checkbox>
        </Card>
      </Column>
    </Row>
  );
}
