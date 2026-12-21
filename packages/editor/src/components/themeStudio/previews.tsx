/**
 * The studio's other previews: one of every control, the type ladder, and the sample space on a
 * phone. Each fills its box and is drawn in whatever theme that box wears; each painted part is
 * marked the way the sample space's are (`paints`), so clicking one says what paints it.
 */
import { Column, Grid, Row } from '@we/components/solid';
import { For, type JSX } from 'solid-js';

import { paints, SampleSpace } from './SampleSpace';

function Block(props: { title: string; children: JSX.Element }) {
  return (
    <Column
      bg="surface"
      border="1px solid border"
      r="surface"
      p="surface"
      gap="peers"
      width="100%"
      {...paints('surface border', 'surface')}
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
    <Column width="100%" height="100%" bg="page" color="text" p="500" overflow="auto" {...paints('page text')}>
      <Grid columns={3} gap="group" width="100%">
        <Block title="Buttons">
          <Row gap="related" wrap ay="center">
            <we-button variant="solid" size="sm" {...paints('accent onAccent', 'control')}>
              Post
            </we-button>
            <we-button variant="soft" size="sm" {...paints('accentSoft accentText', 'control')}>
              Save draft
            </we-button>
            <we-button variant="outline" size="sm" {...paints('borderStrong text', 'control')}>
              Cancel
            </we-button>
            <we-button variant="ghost" size="sm" {...paints('text surfaceHover', 'control')}>
              Skip
            </we-button>
          </Row>
          <Row gap="related" wrap ay="center">
            <we-button variant="solid" size="sm" disabled>
              Disabled
            </we-button>
            <we-button variant="outline" tone="danger" size="sm" {...paints('dangerText', 'control')}>
              Leave space
            </we-button>
            <we-button variant="solid" size="sm" square label="Add" {...paints('accent onAccent', 'control')}>
              <we-icon name="plus" />
            </we-button>
          </Row>
        </Block>
        <Block title="Fields">
          <we-input value="Seed swap" size="sm" {...paints('fieldBorder text', 'input')} />
          <we-input value="Winter plan" size="sm" {...paints('focus fieldBorderHover text', 'input')} />
          <we-input placeholder="Search Elm Street…" size="sm" {...paints('placeholder fieldBorder', 'input')} />
        </Block>
        <Block title="Choices">
          <Row gap="related" ay="center" wrap>
            <we-switch checked {...paints('accent controlSurface')} />
            <we-switch {...paints('controlSurface')} />
            <we-checkbox checked {...paints('accent onAccent text')}>
              Turn the compost
            </we-checkbox>
          </Row>
          <Row gap="related" ay="center">
            <we-radio checked name="studio-often" {...paints('accent text')}>
              Weekly
            </we-radio>
            <we-radio name="studio-often" {...paints('fieldBorder text')}>
              Monthly
            </we-radio>
          </Row>
          <we-slider value={60} label="Amount" {...paints('accent controlSurface')} />
        </Block>
        <Block title="Tabs and menus">
          <we-tabs selectedKey="posts" {...paints('accentText border text')}>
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
            {...paints('surfaceRaised border', 'surface')}
          >
            <we-menu-item>
              <we-icon name="pencil-simple" slot="start" />
              Edit
            </we-menu-item>
            <we-menu-item selected {...paints('selected onSelected', 'item')}>
              <we-icon name="push-pin" slot="start" />
              Pin to top
            </we-menu-item>
            <we-menu-item tone="danger" {...paints('dangerText', 'item')}>
              <we-icon name="trash" slot="start" />
              Delete
            </we-menu-item>
          </Column>
        </Block>
        <Block title="Tags and badges">
          <Row gap="related" wrap>
            <we-badge tone="warning" size="sm" {...paints('warningSoft warningText', 'control')}>
              New
            </we-badge>
            <we-badge tone="success" size="sm" {...paints('successSoft successText', 'control')}>
              Done
            </we-badge>
            <we-badge tone="accent" size="sm" {...paints('accentSoft accentText', 'control')}>
              Steward
            </we-badge>
            <we-badge tone="danger" size="sm" {...paints('dangerSoft dangerText', 'control')}>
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
            {...paints('surfaceInverse onInverse onInverseMuted', 'surface')}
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
          <we-alert tone="warning" icon="warning" {...paints('warningSoft warningText')}>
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
            {...paints('surface border', 'surface')}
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
                {...paints('accentSoft accentText', 'item')}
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
                  {...paints(i() === 0 ? 'checked onChecked' : 'text textMuted', 'item')}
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
            {...paints('surfaceRaised border shadowColor', 'surface')}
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
              <we-button variant="solid" tone="danger" size="sm" {...paints('danger onDanger', 'control')}>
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
      {...paints('page text')}
    >
      <For each={LADDER}>
        {([name, variant, sample]) => (
          <Row
            ay="baseline"
            gap="group"
            width="100%"
            borderBottom="1px solid divider"
            pb="300"
            {...paints('text divider')}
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
