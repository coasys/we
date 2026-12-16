/**
 * Field Notes' chrome: the die-cut masthead, the issue's pages below it, and the footer.
 *
 * The masthead is one black slab cut to a shape — a raised tab at the top left, a notch stepping
 * down under the nav — with the wordmark, the index code, the edition block and the nav on it. It
 * stays at the top while the page scrolls.
 */
import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';
import { VIEWS_MARKER } from '@we/schema-shared';

import { barcode, cq, fl, G, goTo, micro, MONO_FACE, rule, stamp, TOP_ID, withValue } from './marks.ts';
import { QR } from './model.ts';

/**
 * The die shape as one `clip`: the design's SVG path (a 1400×112 box on desktop, 390×75 on a
 * phone) stretched to the masthead, its rounded corners sampled into points.
 */
function dieCut(path: Array<[string, ...number[]]>, w: number, h: number): string {
  const points: Array<[number, number]> = [];
  let at: [number, number] = [0, 0];
  for (const [op, ...n] of path) {
    if (op === 'M' || op === 'L') at = [n[0], n[1]];
    else if (op === 'H') at = [n[0], at[1]];
    else if (op === 'V') at = [at[0], n[0]];
    else if (op === 'Q') {
      const [cx, cy, x, y] = n;
      for (const t of [0.25, 0.5, 0.75]) {
        const u = 1 - t;
        points.push([u * u * at[0] + 2 * u * t * cx + t * t * x, u * u * at[1] + 2 * u * t * cy + t * t * y]);
      }
      at = [x, y];
    }
    points.push(at);
  }
  const pct = (v: number, of: number) => `${+((v / of) * 100).toFixed(2)}%`;
  return `polygon(${points.map(([x, y]) => `${pct(x, w)} ${pct(y, h)}`).join(', ')})`;
}

const DESKTOP_DIE = dieCut(
  [
    ['M', 0, 27],
    ['Q', 0, 17, 10, 17],
    ['H', 291],
    ['Q', 296, 17, 301, 13],
    ['L', 315, 3],
    ['Q', 319, 0, 326, 0],
    ['H', 420],
    ['Q', 425, 0, 429, 3],
    ['L', 439, 9],
    ['Q', 443, 11, 450, 11],
    ['H', 1391],
    ['Q', 1400, 11, 1400, 20],
    ['V', 66],
    ['Q', 1400, 75, 1391, 75],
    ['H', 668],
    ['Q', 661, 75, 657, 79],
    ['L', 629, 104],
    ['Q', 624, 109, 616, 109],
    ['H', 10],
    ['Q', 0, 109, 0, 99],
  ],
  1400,
  112,
);

const MOBILE_DIE = dieCut(
  [
    ['M', 0, 18],
    ['Q', 0, 11, 7, 11],
    ['H', 92],
    ['L', 106, 1],
    ['H', 151],
    ['L', 161, 6],
    ['H', 383],
    ['Q', 390, 6, 390, 13],
    ['V', 47],
    ['Q', 390, 54, 383, 54],
    ['H', 247],
    ['L', 226, 71],
    ['Q', 223, 74, 218, 74],
    ['H', 7],
    ['Q', 0, 74, 0, 67],
  ],
  390,
  75,
);

/** The masthead's height. */
export const MAST = fl(89, 7.6, 137);
const ISSUE = 'first(local.issue)';
const PAGES = "navigation.viewNav.filter(v, v.segment != 'read')";

/** The wordmark: FIELD over NOTES, set tight in Press, the way the die-cut mark is. */
const wordmark: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    onClick: goTo('~/'),
    label: 'Field Notes, this issue',
  },
  children: [
    {
      type: 'we-text',
      props: {
        variant: 'heading-xl',
        tag: 'span',
        color: 'on-inverse',
        fontSize: `clamp(22px, 2.75cqi, 48px)`,
        lineHeight: '0.8',
        letterSpacing: '-0.055em',
        whiteSpace: 'pre-line',
        mdUpProps: { fontSize: fl(26, 2.75, 48) },
      },
      children: ['FIELD\nNOTES'],
    },
  ],
};

/** The index code: a 1-bit square that inverts under the pointer, into the archive. */
const indexCode: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    label: 'Archive index',
    onClick: goTo('~/archive'),
    hoverProps: { filter: 'invert(1)' },
  },
  children: [{ type: 'we-image', props: { src: QR, alt: '', width: fl(37, 3.55, 58), height: fl(37, 3.55, 58) } }],
};

/** ISSUE 053 / barcode / DEC / 2026, behind a hairline. */
const edition: SchemaNode = {
  type: 'Column',
  props: {
    display: 'none',
    gap: '4px',
    pl: cq(1),
    borderLeft: '1px solid #777777',
    smUpProps: { display: 'flex' },
  },
  children: [
    withValue(
      ISSUE,
      'issue',
      {
        type: 'we-text',
        props: { fontFamily: MONO_FACE, fontSize: fl(7, 0.66, 11), lineHeight: '1', letterSpacing: '0.02em' },
        children: [{ $: '`ISSUE ${issue.number}`' }],
      },
      barcode({ width: fl(45, 4.9, 86), height: '13px' }, '#e5e5e5'),
      {
        type: 'we-text',
        props: { fontFamily: MONO_FACE, fontSize: fl(7, 0.66, 11), lineHeight: '1', letterSpacing: '0.02em' },
        children: [{ $: '`${upper(issue.month)} / ${issue.year}`' }],
      },
    ),
  ],
};

/** The pages, as nav links: mono capitals, the one you are on held underlined. */
const nav: SchemaNode = {
  type: 'Row',
  props: {
    display: 'none',
    width: '52%',
    alignSelf: 'start',
    ax: 'between',
    ay: 'center',
    pt: '1.4%',
    gap: '300',
    mdUpProps: { display: 'flex' },
  },
  children: [
    {
      type: '$each',
      props: { items: { $: PAGES }, as: 'page' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            onClick: goTo({ $: '`~/${page.segment}`' }),
          },
          children: [
            {
              type: 'we-text',
              props: {
                fontFamily: MONO_FACE,
                fontWeight: '700',
                fontSize: fl(13, 1.22, 22),
                lineHeight: '1',
                letterSpacing: '-0.065em',
                textTransform: 'uppercase',
                color: 'on-inverse',
                py: '5px',
                textDecoration: {
                  $: "navigation.templateSegments[0] == page.segment ? 'underline' : 'none'",
                },
                hoverProps: { textDecoration: 'underline' },
              },
              children: [{ $: 'page.label' }],
            },
          ],
        },
      ],
    },
  ],
};

/** The small grey square in the notch, with a stamp on it. */
const registrationTick: SchemaNode = {
  type: 'Row',
  props: {
    display: 'none',
    position: 'absolute',
    left: '40.5%',
    bottom: '19%',
    width: fl(13, 1.45, 25),
    height: fl(13, 1.45, 25),
    bg: '#c9c9c9',
    ax: 'center',
    ay: 'center',
    mdUpProps: { display: 'flex' },
  },
  children: [stamp(2, '#191919', '80%')],
};

/** On a phone the nav folds into "INDEX +", which opens a dark card of the same links. */
const mobileIndex: SchemaNode = {
  type: 'Column',
  props: { position: 'relative', alignSelf: 'start', pt: '14px', mdUpProps: { display: 'none' } },
  children: [
    {
      type: 'we-button',
      props: { variant: 'bare', onClick: { $toggleLocal: 'indexOpen' } },
      children: [
        {
          type: 'we-text',
          props: { variant: 'label', fontSize: '15px', color: 'on-inverse' },
          children: [{ $: "local.indexOpen ? 'Index −' : 'Index +'" }],
        },
      ],
    },
  ],
};

const mobileCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'local.indexOpen' },
    then: {
      type: 'Column',
      props: {
        position: 'absolute',
        top: '64px',
        right: '12px',
        zIndex: 2,
        width: 'min(260px, 80cqi)',
        px: '15px',
        py: '8px',
        bg: 'surface-inverse',
        color: 'on-inverse',
        border: '1px solid #d8d8d8',
        r: '4px',
        shadow: 'md',
        pointerEvents: 'auto',
      },
      children: [
        {
          type: '$each',
          props: { items: { $: PAGES }, as: 'page' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'bare',
                width: '100%',
                textAlign: 'left',
                py: '11px',
                borderBottom: '1px solid #545454',
                onClick: [{ $setLocal: 'indexOpen', value: false }, ...goTo({ $: '`~/${page.segment}`' })],
              },
              children: [
                { type: 'we-text', props: { variant: 'label', fontSize: '22px' }, children: [{ $: 'page.label' }] },
              ],
            },
          ],
        },
      ],
    },
    enterTransition: [{ type: 'fade', duration: 150 }],
  },
};

export const masthead: SchemaNode = {
  type: 'Row',
  props: {
    position: 'sticky',
    top: '0',
    zIndex: 60,
    width: '100%',
    height: '75px',
    flexShrink: '0',
    mb: G,
    bg: 'surface-inverse',
    color: 'on-inverse',
    clip: MOBILE_DIE,
    ax: 'between',
    ay: 'center',
    pl: '5%',
    pr: '5%',
    mdUpProps: { height: MAST, clip: DESKTOP_DIE, pl: '1.9%', pr: '3.15%' },
  },
  children: [
    {
      type: 'Row',
      props: { ay: 'center', gap: fl(14, 1.35, 24), mt: '1%', alignSelf: 'center', mdUpProps: { mt: '0.6%' } },
      children: [wordmark, indexCode, edition],
    },
    nav,
    mobileIndex,
    registrationTick,
  ],
};

/** The footer: a greyed spectrum strip beside the way back. */
const footer: SchemaNode = {
  type: 'Row',
  props: { width: '100%', gap: G, mt: cq(1), pt: cq(1.5), pb: cq(1), wrap: true, ay: 'center' },
  children: [
    {
      type: 'Row',
      props: {
        flex: '1 1 300px',
        minHeight: '29px',
        r: '3px',
        bgImage:
          'linear-gradient(90deg, #3b2a6b, #1c5fa8 18%, #1f9e8f 34%, #8fbf3a 50%, #f2c230 64%, #e8692c 80%, #b0234a)',
        filter: 'grayscale(1)',
      },
    },
    {
      type: 'Row',
      props: { flex: '1 1 300px', ax: 'between', ay: 'center', gap: cq(1), wrap: true },
      children: [
        withValue(ISSUE, 'issue', {
          type: 'we-button',
          props: { variant: 'bare', onClick: goTo('~/') },
          children: [
            {
              type: 'we-text',
              props: { variant: 'label', fontSize: fl(12, 0.98, 18), hoverProps: { textDecoration: 'underline' } },
              children: [{ $: '`Field Notes / Issue ${issue.number}`' }],
            },
          ],
        }),
        {
          type: 'we-button',
          props: { variant: 'bare', onClick: goTo('~/archive') },
          children: [
            {
              type: 'we-text',
              props: { variant: 'label', fontSize: fl(12, 0.98, 18), hoverProps: { textDecoration: 'underline' } },
              children: ['Archive index'],
            },
          ],
        },
        {
          type: 'we-button',
          props: { variant: 'bare', onClick: { $invoke: 'viewState.scrollToId', args: [TOP_ID] } },
          children: [
            {
              type: 'we-text',
              props: { variant: 'label', fontSize: fl(12, 0.98, 18), hoverProps: { textDecoration: 'underline' } },
              children: ['Back to top ↑'],
            },
          ],
        },
      ],
    },
  ],
};

export const fieldNotesSpace: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'field-notes',
  meta: {
    name: 'Field Notes',
    description: 'A community journal laid out like a printed one: an issue of slots, an archive, a reader',
    icon: 'newspaper',
    requires: { catalogs: { core: '^1' }, contracts: { navigation: '^0.5', 'view-state': '^0.3' } },
  },
  type: 'Column',
  props: { bg: 'page', minHeight: '100%', width: '100%' },
  $queries: {
    issue: { entity: 'Issue', order: { number: 'desc' }, limit: 1 },
  },
  $localState: { indexOpen: { type: 'boolean', initial: false } },
  children: [{ type: '$routes' }],
  routes: [
    {
      path: '/space/:spaceId',
      type: 'Column',
      props: {
        id: TOP_ID,
        width: '100%',
        maxWidth: '2048px',
        mx: 'auto',
        px: fl(8, 0.72, 15),
        pt: fl(10, 1.1, 22),
        position: 'relative',
      },
      children: [masthead, mobileCard, { type: '$routes' }, rule('text', '2px'), footer],
      routes: [{ path: VIEWS_MARKER }],
    },
  ],
};

/** The rubric under the masthead: two or three things spread across, over a hairline. */
export const rubric = (items: SchemaNode[]): SchemaNode => ({
  type: 'Row',
  props: {
    ax: 'between',
    ay: 'center',
    gap: '20px',
    pt: '8px',
    pb: '12px',
    borderBottom: '1px solid #777777',
    width: '100%',
  },
  children: items,
});

export const rubricText = (children: unknown[]) => micro(children, { fontSize: fl(10, 0.85, 14) });

/** A rubric entry that goes somewhere: the same small print, underlined under the pointer. */
export const rubricLink = (children: unknown[], onClick: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick },
  children: [micro(children, { fontSize: fl(10, 0.85, 14), hoverProps: { textDecoration: 'underline' } })],
});
