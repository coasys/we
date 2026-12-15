/**
 * The declaration: one long page. An introduction, a preface, each principle over its own living
 * drawing, the references, then the declaration itself with the sign-on form and its signatories.
 *
 * Every word on it is a record (see `content.ts`), so the same page reads any declaration a space
 * writes: a sixth principle is a sixth section, drawn in the first pattern again with a seed of its
 * own. The rail follows the reader through `onInView` on each part, which sets `local.at`; the index
 * lights the part being read and inks the rule under every part already read, and the signet in the
 * rail turns to the chapter's pattern. When the reader reaches the declaration the page floods to its
 * inverse, the declaration's green, and the floating button goes.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { signatories, signFlow } from './sign.ts';
import {
  AT,
  BODY,
  CHAPTER,
  chars,
  DECLARATION_AT,
  DISPLAY,
  display,
  ems,
  FLOOD_TRANSITION,
  GUTTER,
  label,
  labelLink,
  LEDE,
  MEASURE,
  MEASURE_MD,
  PAGE_BG,
  PAGE_INK,
  patternOf,
  prose,
  rail,
  REFERENCES_AT,
  RULE,
  scrollTo,
  SERIES,
  SIGN_ID,
  signButton,
  SMALL,
  text,
} from './ui.ts';

const $ = (source: string) => ({ $: source });

const INTRO = "find(local.texts, { kind: 'introduction' })";
const PREFACE = "find(local.texts, { kind: 'preface' })";
const REFERENCES = "find(local.texts, { kind: 'references' })";
const DECLARATION = "find(local.texts, { kind: 'declaration' })";

export const QUERIES = {
  texts: { entity: 'CollectionBlock', where: { kind: ['introduction', 'preface', 'references', 'declaration'] } },
  principles: { entity: 'CollectionBlock', where: { kind: 'principle' }, order: { createdAt: 'asc' } },
  topics: { entity: 'Topic', order: { name: 'asc' } },
  signatures: { entity: 'Signature', include: { interests: true }, order: { createdAt: 'asc' }, subscribe: true },
};

const reached = (at: string) => ({ $setLocal: 'at', value: $(at) });

/** The right-hand reading column: full width on a phone, two-thirds of the page beside the rail. */
const column = (children: SchemaNode[], props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'Column',
  props: { width: MEASURE, alignSelf: 'end', gap: '1em', mdUpProps: { width: MEASURE_MD }, ...props },
  children,
});

const introduction: SchemaNode = {
  type: 'Column',
  props: { id: 'introduction', px: GUTTER, pb: 'clamp(82px, 14vh, 165px)', onInView: reached('0') },
  children: [
    {
      type: 'Row',
      props: { ax: 'between', ay: 'center', gap: '15px', pt: '24px' },
      children: [label(['Introduction']), labelLink('The declaration', 'arrow-down-right', scrollTo('declaration'))],
    },
    display([$(`${INTRO}.title`)], { maxWidth: chars(16, DISPLAY), mt: 'clamp(56px, 10vh, 110px)', mb: '42px' }),
    {
      type: 'Column',
      props: { borderTop: RULE, py: '22px' },
      children: [
        prose(`${INTRO}.description`, {
          fontSize: LEDE,
          lineHeight: '1.3',
          letterSpacing: '-0.012em',
          fontWeight: '360',
          maxWidth: chars(42, LEDE),
        }),
      ],
    },
    column(
      [
        prose(`${INTRO}.textContent`),
        labelLink('Sign the declaration', 'arrow-up-right', scrollTo(SIGN_ID), {
          mt: '12px',
          alignSelf: 'start',
        }),
      ],
      { borderTop: RULE, pt: '20px', mt: '42px' },
    ),
  ],
};

const preface: SchemaNode = {
  type: 'Column',
  props: { id: 'principles', onInView: reached('0') },
  children: [
    text([$(`${PREFACE}.title`)], {
      tag: 'h2',
      px: GUTTER,
      py: '32px',
      borderTop: RULE,
      fontSize: SERIES,
      fontWeight: '400',
      lineHeight: '1.12',
      letterSpacing: '-0.025em',
      color: 'inherit',
    }),
    {
      type: 'Column',
      props: { px: GUTTER, pb: '48px' },
      children: [
        prose(`${PREFACE}.textContent`, {
          fontSize: 'clamp(15px, 1.15cqi, 18px)',
          lineHeight: '1.4',
          maxWidth: ems(28, 'clamp(15px, 1.15cqi, 18px)'),
        }),
      ],
    },
  ],
};

/**
 * A principle's drawing: the n-th principle in the n-th pattern; past the fifth, the patterns again
 * with a seed of the principle's own, so no two are drawn alike.
 */
const drawing = (props: Record<string, unknown>): SchemaNode => ({
  type: 'we-field',
  props: {
    pattern: $(patternOf('index')),
    seed: $('index < 5 ? null : hash(principle.id, 100000)'),
    color: 'inherit',
    ...props,
  },
});

/** One principle: its number and title at the top, its words at the foot, its drawing behind. */
const principle: SchemaNode = {
  type: 'Column',
  props: {
    id: $('principle.id'),
    position: 'relative',
    minHeight: 'clamp(760px, 100svh, 1100px)',
    px: GUTTER,
    pt: '26px',
    pb: '40px',
    gap: '12px',
    borderTop: RULE,
    overflow: 'hidden',
    bg: PAGE_BG,
    transition: FLOOD_TRANSITION,
    onInView: reached('index + 1'),
    mdUpProps: { gap: 'clamp(80px, 12vh, 150px)' },
  },
  children: [
    // Beside the rail the drawing fills the section behind the words.
    drawing({
      position: 'absolute',
      top: '0',
      right: '0',
      bottom: '0',
      left: '0',
      display: 'none',
      mdUpProps: { display: 'block' },
    }),
    {
      type: 'Column',
      props: {
        position: 'relative',
        alignSelf: 'start',
        maxWidth: '100%',
        py: '20px',
        pr: GUTTER,
        bg: PAGE_BG,
        transition: FLOOD_TRANSITION,
      },
      children: [
        label([$("`Principle ${index < 9 ? '0' : ''}${index + 1}`")]),
        text([$('principle.title')], {
          tag: 'h3',
          mt: '14px',
          maxWidth: chars(18, CHAPTER),
          fontSize: CHAPTER,
          fontWeight: '400',
          lineHeight: '1.06',
          letterSpacing: '-0.03em',
          color: 'inherit',
        }),
      ],
    },
    // On a phone it is a band of its own between the title and the words, as the section is too
    // narrow to draw behind them. Two placements, not one moved: a position does not change by tier.
    drawing({
      position: 'relative',
      width: '100%',
      height: 'clamp(260px, 72cqi, 340px)',
      flexShrink: '0',
      mdUpProps: { display: 'none' },
    }),
    column(
      [
        text([$('principle.description')], { fontSize: BODY, fontWeight: '480', lineHeight: '1.32', color: 'inherit' }),
        prose('principle.textContent'),
      ],
      {
        position: 'relative',
        mt: 'auto',
        py: '20px',
        // Its paper reaches a gutter past the words on each side, so the drawing clears them.
        px: GUTTER,
        mx: `calc(-1 * ${GUTTER})`,
        width: `calc(${MEASURE} + 2 * ${GUTTER})`,
        bg: PAGE_BG,
        transition: FLOOD_TRANSITION,
        mdUpProps: { width: `calc(${MEASURE_MD} + 2 * ${GUTTER})` },
      },
    ),
  ],
};

/**
 * The references keep the paper when the page floods: their links are drawn in the accent's text
 * role, which is measured against the page and would not read on the green.
 */
const references: SchemaNode = {
  type: 'Row',
  props: {
    id: 'references',
    bg: 'page',
    color: 'text',
    ax: 'between',
    ay: 'baseline',
    gap: '8px',
    wrap: true,
    px: GUTTER,
    pt: '24px',
    pb: '32px',
    borderTop: RULE,
    onInView: reached(REFERENCES_AT),
  },
  children: [
    label(['References'], { fontSize: '12px' }),
    column([prose(`${REFERENCES}.textContent`, { fontSize: SMALL, lineHeight: '1.45' })]),
  ],
};

const declaration: SchemaNode = {
  type: 'Column',
  props: { id: 'declaration', borderTop: RULE, pb: 'clamp(56px, 12vh, 140px)', onInView: reached(DECLARATION_AT) },
  children: [
    text([$('`The ${spaceSettings.currentSpace.name} Declaration`')], {
      tag: 'h2',
      px: GUTTER,
      py: '32px',
      borderBottom: RULE,
      fontSize: SERIES,
      fontWeight: '400',
      lineHeight: '1.12',
      letterSpacing: '-0.025em',
      color: 'inherit',
    }),
    {
      type: 'Column',
      props: { px: GUTTER },
      children: [
        display([$(`${DECLARATION}.title`)], {
          maxWidth: chars(13, DISPLAY),
          mt: 'clamp(54px, 9vh, 100px)',
          mb: '48px',
        }),
        column([
          prose(`${DECLARATION}.textContent`),
          text([$(`${DECLARATION}.description`)], {
            fontSize: BODY,
            fontWeight: '480',
            lineHeight: '1.32',
            color: 'inherit',
          }),
        ]),
        signFlow,
        signatories,
      ],
    },
  ],
};

export const declarationView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'shared-ground-declaration',
  meta: {
    name: 'Declaration',
    description: 'The principles, the declaration and its signatories, as one page',
    icon: 'scroll',
    role: 'view',
    segment: 'declaration',
    requires: {
      catalogs: { core: '^1' },
      contracts: {
        'record-types': '^0.6',
        identity: '^0.5',
        navigation: '^0.5',
        'space-settings': '^0.6',
        'view-state': '^0.2',
      },
    },
  },
  // A wrapping row: the rail takes the whole width on a phone, so the page wraps under it; beside
  // it on a wide page. (`direction` does not tier, so this is how a stack becomes two columns.)
  type: 'Row',
  props: {
    width: '100%',
    minHeight: '100%',
    wrap: true,
    ay: 'start',
    bg: PAGE_BG,
    color: PAGE_INK,
    transition: FLOOD_TRANSITION,
  },
  $queries: QUERIES,
  $localState: {
    // Where the reader is: see AT in ui.ts.
    at: { type: 'number', initial: 0 },
    indexOpen: { type: 'boolean', initial: false },
    // The principles under the introduction in the index, open until the reader folds them away.
    chaptersOpen: { type: 'boolean', initial: true },
  },
  children: [
    rail('home'),
    {
      type: 'Column',
      props: { flex: '1 1 auto', minWidth: '0', width: '100%', mdUpProps: { width: '0' } },
      children: [
        introduction,
        preface,
        { type: '$each', props: { items: $('local.principles'), as: 'principle' }, children: [principle] },
        references,
        declaration,
      ],
    },
    signButton,
  ],
};

/** For the parts: what the page reads, so a part lifted from it can carry the same. */
export { AT, DECLARATION, INTRO };
