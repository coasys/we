/**
 * The studio's other previews: one of every control, the type ladder, and the sample space on a
 * phone. Each fills its box and is drawn in whatever theme that box wears; each painted part is
 * marked the way the sample space's are (`data-paints`), so clicking one says what paints it.
 */
import { Column, Grid, Row } from '@we/components/solid';
import { For, type JSX } from 'solid-js';

import { SampleSpace } from './SampleSpace';

function Block(props: { title: string; children: JSX.Element }) {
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

const PEOPLE = [
  ['MA', 'orange', 'Maya Adeyemi', 'Steward'],
  ['TK', 'purple', 'Tom Kerr', 'Member'],
  ['JL', 'blue', 'Jo Lister', 'Member'],
] as const;

/** One of every control, in nine blocks. */
export function ControlsSheet() {
  return (
    <Column width="100%" height="100%" bg="page" color="text" p="500" overflow="auto" attr:data-paints="page text">
      <Grid columns={3} gap="group" width="100%">
        <Block title="Buttons">
          <Row gap="related" wrap ay="center">
            <we-button variant="solid" size="sm" attr:data-paints="accent onAccent" attr:data-corners="control">
              Post
            </we-button>
            <we-button variant="soft" size="sm" attr:data-paints="accentSoft accentText" attr:data-corners="control">
              Save draft
            </we-button>
            <we-button variant="outline" size="sm" attr:data-paints="borderStrong text" attr:data-corners="control">
              Cancel
            </we-button>
            <we-button variant="ghost" size="sm" attr:data-paints="text surfaceHover" attr:data-corners="control">
              Skip
            </we-button>
          </Row>
          <Row gap="related" wrap ay="center">
            <we-button variant="solid" size="sm" disabled>
              Disabled
            </we-button>
            <we-button
              variant="outline"
              tone="danger"
              size="sm"
              attr:data-paints="dangerText"
              attr:data-corners="control"
            >
              Leave space
            </we-button>
            <we-button
              variant="solid"
              size="sm"
              square
              label="Add"
              attr:data-paints="accent onAccent"
              attr:data-corners="control"
            >
              <we-icon name="plus" />
            </we-button>
          </Row>
        </Block>
        <Block title="Fields">
          <we-input value="Seed swap" size="sm" attr:data-paints="fieldBorder text" attr:data-corners="input" />
          <we-input
            value="Winter plan"
            size="sm"
            attr:data-paints="focus fieldBorderHover text"
            attr:data-corners="input"
          />
          <we-input
            placeholder="Search Elm Street…"
            size="sm"
            attr:data-paints="placeholder fieldBorder"
            attr:data-corners="input"
          />
        </Block>
        <Block title="Choices">
          <Row gap="related" ay="center" wrap>
            <we-switch checked attr:data-paints="accent controlSurface" />
            <we-switch attr:data-paints="controlSurface" />
            <we-checkbox checked attr:data-paints="accent onAccent text">
              Turn the compost
            </we-checkbox>
          </Row>
          <Row gap="related" ay="center">
            <we-radio checked name="studio-often" attr:data-paints="accent text">
              Weekly
            </we-radio>
            <we-radio name="studio-often" attr:data-paints="fieldBorder text">
              Monthly
            </we-radio>
          </Row>
          <we-slider value={60} label="Amount" attr:data-paints="accent controlSurface" />
        </Block>
        <Block title="Tabs and menus">
          <we-tabs selectedKey="posts" attr:data-paints="accentText border text">
            <we-tab size="sm">Posts</we-tab>
            <we-tab size="sm">Events</we-tab>
            <we-tab size="sm">Files</we-tab>
          </we-tabs>
          <Column
            bg="surface-raised"
            border="1px solid border"
            r="surface"
            p="100"
            gap="0"
            shadow="md"
            attr:data-paints="surfaceRaised border"
            attr:data-corners="surface"
          >
            <we-menu-item>
              <we-icon name="pencil-simple" slot="start" />
              Edit
            </we-menu-item>
            <we-menu-item selected attr:data-paints="selected onSelected" attr:data-corners="item">
              <we-icon name="push-pin" slot="start" />
              Pin to top
            </we-menu-item>
            <we-menu-item tone="danger" attr:data-paints="dangerText" attr:data-corners="item">
              <we-icon name="trash" slot="start" />
              Delete
            </we-menu-item>
          </Column>
        </Block>
        <Block title="Tags and badges">
          <Row gap="related" wrap>
            <we-badge tone="warning" size="sm" attr:data-paints="warningSoft warningText" attr:data-corners="control">
              New
            </we-badge>
            <we-badge tone="success" size="sm" attr:data-paints="successSoft successText" attr:data-corners="control">
              Done
            </we-badge>
            <we-badge tone="accent" size="sm" attr:data-paints="accentSoft accentText" attr:data-corners="control">
              Steward
            </we-badge>
            <we-badge tone="danger" size="sm" attr:data-paints="dangerSoft dangerText" attr:data-corners="control">
              Overdue
            </we-badge>
          </Row>
          <Row gap="related" wrap>
            <we-tag tone="orange" size="sm">
              harvest
            </we-tag>
            <we-tag tone="teal" size="sm">
              tools
            </we-tag>
            <we-tag tone="purple" size="sm">
              rota
            </we-tag>
          </Row>
          <Row gap="tight" ay="center">
            <For each={[...PEOPLE, ['IO', 'teal', '', '']]}>
              {([initials, tone]) => <we-avatar initials={initials} tone={tone} fill="vivid" size="sm" />}
            </For>
            <we-text fontSize="150" color="text-muted">
              +24 going
            </we-text>
          </Row>
        </Block>
        <Block title="Messages">
          <Row
            ay="center"
            gap="related"
            p="300"
            r="surface"
            bg="surface-inverse"
            color="on-inverse"
            attr:data-paints="surfaceInverse onInverse onInverseMuted"
            attr:data-corners="surface"
          >
            <we-icon name="check-circle" color="on-inverse" />
            <Column flex="1" gap="0">
              <we-text fontSize="200" fontWeight="semibold" color="on-inverse">
                Posted to Elm Street
              </we-text>
              <we-text fontSize="150" color="on-inverse-muted">
                Everyone sees it now
              </we-text>
            </Column>
            <we-text fontSize="200" fontWeight="semibold" color="on-inverse">
              Undo
            </we-text>
          </Row>
          <we-alert tone="warning" icon="warning" attr:data-paints="warningSoft warningText">
            The shed key moves to Tom on Sunday.
          </we-alert>
        </Block>
        <Block title="Cards">
          <Column
            bg="surface"
            border="1px solid border"
            r="surface"
            p="surface"
            gap="peers"
            attr:data-paints="surface border"
            attr:data-corners="surface"
          >
            <Row ay="center" gap="related">
              <Column
                ax="center"
                ay="center"
                width="40px"
                height="40px"
                r="item"
                bg="accent-soft"
                gap="0"
                attr:data-paints="accentSoft accentText"
                attr:data-corners="item"
              >
                <we-text fontSize="250" fontWeight="bold" color="accent-text">
                  14
                </we-text>
                <we-text fontSize="50" fontWeight="bold" color="accent-text">
                  DEC
                </we-text>
              </Column>
              <Column gap="0">
                <we-text fontSize="200" fontWeight="semibold">
                  Seed swap
                </we-text>
                <we-text fontSize="150" color="text-muted">
                  Sat · Community hall
                </we-text>
              </Column>
            </Row>
            <we-button variant="outline" size="sm" width="100%">
              See all events
            </we-button>
          </Column>
        </Block>
        <Block title="Lists">
          <Column gap="lines">
            <For each={PEOPLE}>
              {([initials, tone, name, role], i) => (
                <Row
                  ay="center"
                  gap="related"
                  p="200"
                  r="item"
                  bg={i() === 0 ? 'checked' : undefined}
                  attr:data-paints={i() === 0 ? 'checked onChecked' : 'text textMuted'}
                  attr:data-corners="item"
                >
                  <we-avatar initials={initials} tone={tone} fill="vivid" size="sm" />
                  <Column flex="1" gap="0">
                    <we-text fontSize="200" fontWeight="semibold">
                      {name}
                    </we-text>
                    <we-text fontSize="150" color="text-muted">
                      {role}
                    </we-text>
                  </Column>
                  <we-checkbox checked={i() === 0} label={`Choose ${name}`} />
                </Row>
              )}
            </For>
          </Column>
        </Block>
        <Block title="Dialog">
          <Column
            bg="surface-raised"
            border="1px solid border"
            r="surface"
            p="surface"
            gap="peers"
            shadow="lg"
            attr:data-paints="surfaceRaised border shadowColor"
            attr:data-corners="surface"
          >
            <we-text fontSize="350" fontWeight="bold">
              Leave Elm Street?
            </we-text>
            <we-text fontSize="200" color="text-muted">
              Your posts stay. You can ask to join again at any time.
            </we-text>
            <Row gap="related" ax="end">
              <we-button variant="ghost" size="sm">
                Cancel
              </we-button>
              <we-button
                variant="solid"
                tone="danger"
                size="sm"
                attr:data-paints="danger onDanger"
                attr:data-corners="control"
              >
                Leave
              </we-button>
            </Row>
          </Column>
        </Block>
      </Grid>
    </Column>
  );
}

const LADDER = [
  ['Display', 'display', 'Seed swap on Saturday'],
  ['Heading 1', 'heading-xl', 'This week on Elm Street'],
  ['Heading 2', 'heading-lg', 'Jobs for the weekend'],
  ['Heading 3', 'heading-md', 'East beds'],
  [
    'Body',
    'body',
    'The tomatoes by the east fence are ready. Bring a bag on Saturday: there are far more than we can eat, and the courgettes are not slowing down either.',
  ],
  ['Small', 'caption', 'Maya Adeyemi · 2 hours ago · Gardening'],
  ['Label', 'overline', 'Coming up'],
  ['Code', 'code', 'did:key:z6Mk…q4Fa · 0.0.0.0:12000'],
] as const;

/** Every kind of text the theme sets, in order, each in its own variant. */
export function TypeSheet() {
  return (
    <Column
      width="100%"
      height="100%"
      bg="page"
      color="text"
      p="600"
      gap="group"
      overflow="auto"
      attr:data-paints="page text"
    >
      <For each={LADDER}>
        {([name, variant, sample]) => (
          <Row
            ay="baseline"
            gap="group"
            width="100%"
            borderBottom="1px solid divider"
            pb="300"
            attr:data-paints="text divider"
          >
            <Column width="120px" flex="0 0 auto" gap="0">
              <we-text fontSize="200" color="text-muted">
                {name}
              </we-text>
              <we-text fontSize="100" color="text-faint">
                {variant}
              </we-text>
            </Column>
            <we-text variant={variant} flex="1">
              {sample}
            </we-text>
          </Row>
        )}
      </For>
    </Column>
  );
}

/** The sample space at a phone's width, twice: as it opens, and further down. */
export function PhoneSheet() {
  const phone = (view: 'feed' | 'week') => (
    <Column
      width="320px"
      height="660px"
      flex="0 0 auto"
      r="1000"
      border="8px solid border-strong"
      overflow="hidden"
      shadow="xl"
      bg="page"
    >
      <SampleSpace compact view={view} />
    </Column>
  );
  return (
    <Column width="100%" height="100%" ax="center" ay="center" gap="group" overflow="auto" p="400">
      <Row gap="group" ax="center">
        {phone('feed')}
        {phone('week')}
      </Row>
      <we-text fontSize="150" color="text-faint">
        A phone 393 points wide, at a little under its size
      </we-text>
    </Column>
  );
}
