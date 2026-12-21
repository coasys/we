/**
 * One theme's page: the theme put on a sample space, then everything it decides, each drawn in it:
 * its colours by the part of the screen they paint, its type, WE's own controls, its corners and
 * depth, and the other looks of the template it came with.
 *
 * Everything inside the bordered stages is the theme; everything around them is the look on screen,
 * so the page reads the same whichever theme it shows. Named in the address by its id on the Themes
 * shelf (`?id=hollyhock/garden`).
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { gatePrompt } from '@we/template-kit';

import { templateCard, themeCard } from './cards';
import { askToAdapt, caret, crumb, pageBar } from './detail';
import { DETAILS, withLibrary } from './library';
import { tag, textureBox } from './pieces';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

const when = (condition: string, then: SchemaNode, otherwise?: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then, ...(otherwise && { else: otherwise }) },
});

const row = (props: Record<string, SchemaProp>, children: SchemaNode[]): SchemaNode => ({
  type: 'Row',
  props,
  children,
});
const col = (props: Record<string, SchemaProp>, children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props,
  children,
});
const icon = (name: SchemaProp, props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-icon',
  props: { name, ...props },
});

const TO_THEMES = { $invoke: 'navigation.navigate', args: ['~/examples', { query: { show: 'themes' } }] };

const topBar = pageBar({ label: 'Back to the themes', onClick: TO_THEMES }, [
  crumb('Themes', TO_THEMES),
  caret,
  crumb({ $: 'look.name' }),
]);

/** A stage: a bordered box drawn in the theme, its texture over it alone. */
const stage = (children: SchemaNode[], props: Record<string, SchemaProp> = {}): SchemaNode =>
  textureBox(
    {
      type: 'Column',
      theme: { $: 'look.overrides' },
      props: { bg: 'page', color: 'text', width: '100%', ...props },
      children,
    },
    { width: '100%', r: '800', border: '1px solid border' },
  );

/* ------------------------------------------------------------------------------------------------
   The sample space
   ------------------------------------------------------------------------------------------------ */

const navItem = (name: string, glyph: string, on = false, dot = false): SchemaNode =>
  row(
    {
      gap: 'control',
      ay: 'center',
      px: 'item',
      py: 'item',
      r: 'pill',
      bg: on ? 'selected' : 'transparent',
      color: on ? 'on-selected' : 'text-muted',
    },
    [
      icon(glyph, { size: 'sm' }),
      text([name], { fontSize: '200', fontWeight: on ? 'medium' : 'regular', flex: '1' }),
      ...(dot ? [col({ width: '6px', height: '6px', r: 'full', bg: 'warning' }, [])] : []),
    ],
  );

const post = (initials: string, name: string, meta: string, badge: [string, string], body: string, foot = false) =>
  col({ bg: 'surface', border: '1px solid border', r: '600', p: '400', gap: 'control' }, [
    row({ gap: 'control', ay: 'center' }, [
      { type: 'we-avatar', props: { fill: 'vivid', initials, hash: name, size: 'sm' } },
      col({ gap: '0', flex: '1', minWidth: '0' }, [
        text([name], { fontSize: '200', fontWeight: 'medium' }),
        text([meta], { variant: 'footnote', color: 'text-muted' }),
      ]),
      { type: 'we-badge', props: { size: 'xs', tone: badge[1] }, children: [badge[0]] },
    ]),
    text([body], { fontSize: '200' }),
    ...(foot
      ? [
          row({ gap: 'surface', ay: 'center', color: 'text-muted' }, [
            text(['#harvest'], { fontSize: '100', color: 'accent-text', fontWeight: 'medium' }),
            row({ gap: 'tight', ay: 'center' }, [icon('heart', { size: 'xs' }), text(['12'], { fontSize: '100' })]),
            row({ gap: 'tight', ay: 'center' }, [
              icon('chat-circle', { size: 'xs' }),
              text(['4'], { fontSize: '100' }),
            ]),
          ]),
        ]
      : []),
  ]);

const event = (day: string, name: string, where: string): SchemaNode =>
  row({ gap: 'control', ay: 'center' }, [
    col({ width: '40px', py: '100', r: 'control', bg: 'accent-soft', color: 'accent-text', ax: 'center', gap: '0' }, [
      text([day], { fontSize: '300', fontWeight: 'semibold', lineHeight: 'tight' }),
      text(['DEC'], { fontSize: '50', fontWeight: 'semibold' }),
    ]),
    col({ gap: '0', minWidth: '0' }, [
      text([name], { fontSize: '200', fontWeight: 'medium' }),
      text([where], { variant: 'footnote', color: 'text-muted' }),
    ]),
  ]);

const sideCard = (title: string, children: SchemaNode[]): SchemaNode =>
  col({ bg: 'surface', border: '1px solid border', r: '600', p: '400', gap: 'control' }, [
    text([title], { variant: 'overline', color: 'text-muted' }),
    ...children,
  ]);

const sampleSpace: SchemaNode = row({ minHeight: '460px', ay: 'stretch' }, [
  col(
    {
      width: '200px',
      flexShrink: 0,
      bg: 'chrome',
      borderRight: '1px solid border',
      p: '300',
      gap: 'tight',
      display: 'none',
      smUpProps: { display: 'flex' },
    },
    [
      row({ gap: 'control', ay: 'center', p: '200', mb: '200' }, [
        { type: 'we-avatar', props: { fill: 'vivid', initials: 'Elm Street', hash: 'elm', size: 'sm', r: 'control' } },
        col({ gap: '0' }, [
          text(['Elm Street'], { fontSize: '200', fontWeight: 'medium' }),
          text(['128 members'], { variant: 'footnote', color: 'text-muted' }),
        ]),
      ]),
      navItem('Home', 'house', true),
      navItem('Posts', 'chat-circle', false, true),
      navItem('Events', 'calendar-blank'),
      navItem('Members', 'users'),
      navItem('Guides', 'book-open'),
      col({ flex: '1' }, []),
      row({ gap: 'control', ay: 'center', p: '200' }, [
        { type: 'we-avatar', props: { fill: 'vivid', initials: 'You', hash: 'you', size: 'xs' } },
        text(['You'], { fontSize: '200', color: 'text-muted' }),
      ]),
    ],
  ),
  col({ flex: '1', minWidth: '0', p: 'surface', gap: 'surface' }, [
    col({ gap: 'tight' }, [
      text(['This week on Elm Street'], { variant: 'heading-md' }),
      text(['Seed swap on Saturday, and the new beds are in.'], { color: 'text-muted', fontSize: '200' }),
    ]),
    row(
      { gap: 'control', ay: 'center', bg: 'field', border: '1px solid field-border', r: 'pill', p: '100', pl: '200' },
      [
        { type: 'we-avatar', props: { fill: 'vivid', initials: 'JW', hash: 'jw', size: 'xs' } },
        text(['Share something…'], { flex: '1', color: 'placeholder', fontSize: '200' }),
        { type: 'we-button', props: { variant: 'solid', size: 'sm', r: 'pill' }, children: ['Post'] },
      ],
    ),
    post(
      'MA',
      'Maya Adeyemi',
      '2 hours ago · Gardening',
      ['New', 'warning'],
      'The tomatoes by the east fence are ready. Bring a bag on Saturday: there are far more than we can eat.',
      true,
    ),
    post(
      'TK',
      'Tom Kerr',
      'Yesterday · Notices',
      ['Done', 'success'],
      'Water butts are connected. Thanks to everyone who helped dig on Sunday.',
    ),
  ]),
  col(
    {
      width: '240px',
      flexShrink: 0,
      p: '400',
      pl: '0',
      gap: 'surface',
      display: 'none',
      lgUpProps: { display: 'flex' },
    },
    [
      sideCard('Coming up', [
        event('14', 'Seed swap', 'Sat · Community hall'),
        event('21', 'Winter planting', 'Sun · East beds'),
        { type: 'we-button', props: { variant: 'outline', size: 'sm', r: 'pill' }, children: ['See all events'] },
      ]),
      sideCard('Jobs this week', [
        { type: 'we-checkbox', props: { checked: true }, children: ['Turn the compost'] },
        { type: 'we-checkbox', children: ['Fix the shed door'] },
      ]),
    ],
  ),
]);

/* ------------------------------------------------------------------------------------------------
   Colours: one swatch a role, the colour drawn in the theme and named under it
   ------------------------------------------------------------------------------------------------ */

interface Swatch {
  name: string;
  role: string;
  /** Draw "Aa" in this role on `ground`, rather than filling with it. */
  ink?: boolean;
  ground?: string;
}

const swatch = ({ name, role, ink, ground }: Swatch): SchemaNode =>
  col({ bg: 'surface', border: '1px solid border', r: '600', overflow: 'hidden', minWidth: '0' }, [
    textureBox(
      {
        type: 'Column',
        theme: { $: 'look.overrides' },
        props: {
          height: '56px',
          width: '100%',
          bg: ink ? (ground ?? 'surface') : role,
          color: ink ? role : 'text',
          ax: 'center',
          ay: 'center',
        },
        children: ink ? [text(['Aa'], { fontSize: '500', tag: 'span' })] : [],
      },
      { width: '100%' },
    ),
    col({ px: 'item', py: 'item', gap: '0' }, [
      text([name], { fontSize: '200' }),
      text([role], { fontFamily: 'mono', fontSize: '50', color: 'accent-text', truncate: true }),
    ]),
  ]);

const swatchGroup = (title: string, sub: string, swatches: Swatch[]): SchemaNode =>
  col({ gap: 'related' }, [
    row({ gap: 'control', ay: 'baseline' }, [
      text([title], { fontSize: '200' }),
      text([sub], { variant: 'footnote', color: 'text-faint' }),
    ]),
    {
      type: 'Grid',
      props: { columns: { $: "surface.tier == 'base' ? 2 : surface.tier == 'lg' ? 6 : 4" }, gap: 'control' },
      children: swatches.map(swatch),
    },
  ]);

const section = (glyph: string, title: SchemaProp, sub: string, children: SchemaNode[]): SchemaNode =>
  col({ gap: 'surface', minWidth: '0' }, [
    col({ gap: 'tight' }, [
      row({ gap: 'related', ay: 'center' }, [
        icon(glyph, { color: 'text-muted' }),
        text([title as never], { tag: 'h2', fontSize: '400', fontWeight: 'medium' }),
      ]),
      text([sub], { variant: 'footnote', color: 'text-muted' }),
    ]),
    ...children,
  ]);

const colours = section('palette', 'Colours', 'Every colour the theme sets, by the part of the screen it paints.', [
  swatchGroup('Surfaces', 'Back to front', [
    { name: 'Chrome', role: 'chrome' },
    { name: 'Page', role: 'page' },
    { name: 'Surface', role: 'surface' },
    { name: 'Sunken', role: 'surface-sunken' },
    { name: 'Field', role: 'field' },
    { name: 'Border', role: 'border' },
  ]),
  swatchGroup('Text', 'On a surface', [
    { name: 'Text', role: 'text', ink: true },
    { name: 'Muted', role: 'text-muted', ink: true },
    { name: 'Faint', role: 'text-faint', ink: true },
    { name: 'Accent text', role: 'accent-text', ink: true },
  ]),
  swatchGroup('Accent', 'Actions and what is selected', [
    { name: 'Accent', role: 'accent' },
    { name: 'Hover', role: 'accent-hover' },
    { name: 'Soft', role: 'accent-soft' },
    { name: 'On accent', role: 'on-accent', ink: true, ground: 'accent' },
  ]),
  swatchGroup('Status', 'What happened', [
    { name: 'Success', role: 'success' },
    { name: 'Signal', role: 'warning' },
    { name: 'Danger', role: 'danger' },
  ]),
]);

/* ------------------------------------------------------------------------------------------------
   Type
   ------------------------------------------------------------------------------------------------ */

const typeRow = (label: string, detail: SchemaProp, sample: SchemaNode, last = false): SchemaNode =>
  row(
    {
      gap: '600',
      ay: 'start',
      px: 'surface',
      py: '400',
      wrap: true,
      ...(last ? {} : { borderBottom: '1px solid border' }),
    },
    [
      col({ gap: '0', width: '180px', flexShrink: 0 }, [
        text([label], { fontSize: '100', fontWeight: 'semibold' }),
        text([detail as never], { variant: 'footnote', color: 'text-muted' }),
      ]),
      col({ flex: '1', minWidth: '240px' }, [sample]),
    ],
  );

const DISPLAY = { $: 'look.display' };
const BODY = { $: 'look.body' };

const type = section('text-aa', 'Type', 'Its faces, set the ways WE sets them.', [
  stage([
    typeRow('Heading', DISPLAY, text(['A garden that grows with its people'], { variant: 'heading-xl' })),
    typeRow('Title', DISPLAY, text(['Seed swap this Saturday'], { variant: 'heading-md' })),
    typeRow(
      'Body',
      BODY,
      text(
        [
          'Bring a bag and whatever you have spare. Tea is on the community hall from ten, and the east beds are open for anyone who wants to help plant.',
        ],
        { variant: 'body' },
      ),
    ),
    typeRow('Label', BODY, text(['Coming up · 14 December'], { variant: 'overline', color: 'text-muted' })),
    row(
      { gap: 'region', ay: 'end', px: 'surface', py: '400', wrap: true },
      ['100', '200', '300', '400', '500', '600', '800', '900'].map((step) =>
        col({ gap: '0', ax: 'center' }, [
          text(['Ag'], { fontSize: step, fontWeight: 'semibold', lineHeight: 'tight' }),
          text([step], { fontSize: '50', color: 'text-faint', fontFamily: 'mono' }),
        ]),
      ),
    ),
  ]),
]);

/* ------------------------------------------------------------------------------------------------
   Controls, and shape and depth
   ------------------------------------------------------------------------------------------------ */

const button = (
  label: string,
  variant: string,
  extra: Record<string, SchemaProp> = {},
  glyph?: string,
): SchemaNode => ({
  type: 'we-button',
  props: { variant, size: 'sm', ...extra },
  children: [...(glyph ? [icon(glyph, { slot: 'start' })] : []), label],
});

const controls = section('squares-four', 'Controls', 'WE’s own pieces, as this theme draws them.', [
  stage(
    [
      row({ gap: 'control', ay: 'center', wrap: true }, [
        button('Join the space', 'solid'),
        button('Follow', 'soft'),
        button('Share', 'outline'),
        button('Cancel', 'ghost'),
        button('Remove', 'outline', { tone: 'danger' }, 'trash'),
      ]),
      row({ gap: 'region', ay: 'center', wrap: true }, [
        {
          type: 'we-input',
          props: { placeholder: 'Search posts…', width: '260px' },
          children: [icon('magnifying-glass', { slot: 'start' })],
        },
        row({ gap: 'related', ay: 'center' }, [
          { type: 'we-switch', props: { checked: true, label: 'Notify me' } },
          text(['Notify me'], { fontSize: '200' }),
        ]),
        { type: 'we-checkbox', props: { checked: true }, children: ['Going'] },
      ]),
      row({ gap: 'region', ay: 'center', wrap: true }, [
        row({ gap: 'surface', borderBottom: '1px solid border' }, [
          text(['Posts'], { fontSize: '200', fontWeight: 'medium', pb: 'item', borderBottom: '200 solid accent' }),
          text(['Events'], { fontSize: '200', color: 'text-muted', pb: 'item' }),
          text(['Members'], { fontSize: '200', color: 'text-muted', pb: 'item' }),
        ]),
        row({ gap: 'related', ay: 'center' }, [
          { type: 'we-badge', props: { size: 'xs', tone: 'accent' }, children: ['3 new'] },
          { type: 'we-badge', props: { size: 'xs', tone: 'success' }, children: ['Done'] },
          { type: 'we-badge', props: { size: 'xs', tone: 'warning' }, children: ['Live'] },
          { type: 'we-badge', props: { size: 'xs', tone: 'danger' }, children: ['Overdue'] },
        ]),
        row(
          { gap: '0', ay: 'center' },
          ['MA', 'TK', 'RS'].map((who) => ({
            type: 'we-avatar',
            props: { fill: 'vivid', initials: who, hash: who, size: 'xs', ml: who === 'MA' ? '0' : '-150' },
          })),
        ),
      ]),
    ],
    { p: 'surface', gap: 'surface' },
  ),
]);

const shapeSample = (label: string, detail: string, drawn: SchemaNode): SchemaNode =>
  col({ gap: 'related', minWidth: '0' }, [
    col({ height: '64px', ay: 'center' }, [drawn]),
    col({ gap: '0' }, [
      text([label], { fontSize: '100', fontWeight: 'semibold' }),
      text([detail], { variant: 'footnote', color: 'text-muted' }),
    ]),
  ]);

const shape = section('circle-half', 'Shape and depth', 'Corners, shadows and how tightly things sit.', [
  stage(
    [
      {
        type: 'Grid',
        props: { columns: { $: "surface.tier == 'base' ? 2 : 5" }, gap: 'region' },
        children: [
          shapeSample(
            'Cards',
            'Their corners',
            col({ height: '56px', bg: 'surface', border: '1px solid border', r: '700' }, []),
          ),
          shapeSample('Buttons', 'The solid one', button('Button', 'solid', { width: '100%' })),
          shapeSample('Fields', 'A text box', { type: 'we-input', props: { placeholder: 'Field', width: '100%' } }),
          shapeSample('Avatars', 'Round', {
            type: 'we-avatar',
            props: { fill: 'vivid', initials: 'Maya Adeyemi', hash: 'maya', size: 'lg' },
          }),
          shapeSample(
            'Shadows',
            'Small, medium, large',
            row(
              { gap: 'control' },
              ['sm', 'md', 'lg'].map((s) =>
                col({ width: '36px', height: '36px', r: '500', bg: 'surface', shadow: s }, []),
              ),
            ),
          ),
        ],
      },
    ],
    { p: 'surface' },
  ),
]);

/* ------------------------------------------------------------------------------------------------
   Beside the stages
   ------------------------------------------------------------------------------------------------ */

/** The template it came with, from the shelf. */
const EXAMPLE = `find(${DETAILS}, { id: look.exampleId })`;
/** Its template's other looks. */
const SIBLINGS = 'lib.themes.filter(t, t.exampleId == look.exampleId && t.id != look.id)';

const fact = (label: string, value: string, condition = 'true'): SchemaNode =>
  when(
    condition,
    row({ ax: 'between', gap: 'surface', py: 'item', borderTop: '1px solid border', minWidth: '0' }, [
      text([label], { fontSize: '200', color: 'text-muted', flexShrink: 0 }),
      text([{ $: value }], { fontSize: '200', textAlign: 'end', truncate: true }),
    ]),
  );

const labelRow = (label: string, values: string): SchemaNode =>
  when(
    `count(${values}) > 0`,
    row({ gap: 'surface', ay: 'start', py: '100' }, [
      text([label], { fontSize: '200', color: 'text-muted', width: '96px', flexShrink: 0 }),
      row({ gap: 'tight', wrap: true }, [
        { type: '$each', props: { items: { $: values }, as: 'value' }, children: [tag({ $: 'value' })] },
      ]),
    ]),
  );

const side: SchemaNode = col({ gap: 'region', minWidth: '0' }, [
  col({ gap: 'related' }, [
    row({ gap: 'related', ay: 'center', color: 'accent-text' }, [
      icon('palette', { size: 'sm' }),
      text(['Theme · Built in'], { variant: 'overline' }),
    ]),
    text([{ $: 'look.name' }], { tag: 'h1', variant: 'heading-lg' }),
    text([{ $: "'The look ' + look.example + ' comes with: ' + look.display + ' over ' + look.body + '.'" }], {
      color: 'text-muted',
      lineHeight: 'relaxed',
    }),
  ]),
  col({ bg: 'surface', border: '1px solid border', r: '700', p: '400', gap: 'control' }, [
    {
      type: 'we-button',
      props: {
        variant: 'solid',
        width: '100%',
        onClick: {
          $invoke: 'navigation.navigate',
          args: ['~/examples/template', { $: '{ query: { id: look.exampleId, theme: look.themeId } }' }],
        },
      },
      children: [icon('layout', { slot: 'start' }), { $: "'See it on ' + look.example" }],
    },
    askToAdapt({ width: '100%' }, 'Ask the assistant to adapt it'),
  ]),
  col({ gap: '0' }, [
    fact('Sides', "look.mode + ' only'"),
    fact('Fonts', "look.display == look.body ? look.body : look.display + ', ' + look.body"),
    fact('Made for', 'look.example'),
  ]),
  col({ gap: '0' }, [
    labelRow('Mood', 'look.labels.mood'),
    labelRow('Community', 'look.labels.community'),
    labelRow('Density', 'look.labels.density ? [look.labels.density] : []'),
  ]),
  when(
    EXAMPLE,
    col({ gap: 'control' }, [
      row({ gap: 'related', ay: 'center', color: 'text-muted' }, [
        icon('package', { size: 'sm' }),
        text(['Included in'], { variant: 'overline' }),
      ]),
      { type: '$single', props: { item: { $: EXAMPLE }, as: 'home' }, children: [templateCard('home')] },
    ]),
  ),
]);

const others = when(
  `count(${SIBLINGS}) > 0`,
  section('swatches', { $: "'Other looks in ' + look.example" }, 'Pick one to compare.', [
    {
      type: 'Grid',
      props: { columns: { $: "surface.tier == 'base' ? 1 : 3" }, gap: 'region' },
      children: [{ type: '$each', props: { items: { $: SIBLINGS }, as: 'other' }, children: [themeCard('other')] }],
    },
  ]),
);

/* ------------------------------------------------------------------------------------------------
   The page
   ------------------------------------------------------------------------------------------------ */

const page: SchemaNode = col({ width: '100%', minHeight: '100%', bg: 'chrome' }, [
  topBar,
  col(
    {
      px: 'gutter',
      /* pinned: no family: page body top and bottom */ py: '500',
      smUpProps: { px: '600', py: '700' },
      flex: '1',
    },
    [
      {
        type: 'Grid',
        props: {
          width: '100%',
          maxWidth: '1280px',
          mx: 'auto',
          template: { $: "surface.tier == 'lg' ? 'minmax(0, 1fr) 320px' : 'minmax(0, 1fr)'" },
          gap: '700',
          ay: 'start',
        },
        children: [
          col({ gap: '800', minWidth: '0' }, [
            col({ gap: 'control' }, [
              row({ gap: 'related', ay: 'center', color: 'text-muted' }, [
                icon('eye', { size: 'sm' }),
                text(['On a sample space'], { fontSize: '200', flex: '1' }),
                icon({ $: "look.mode == 'Dark' ? 'moon' : 'sun'" }, { size: 'sm' }),
                text([{ $: "look.mode + ' only'" }], { fontSize: '200' }),
              ]),
              stage([sampleSpace], { overflow: 'hidden', r: '800' }),
            ]),
            colours,
            type,
            controls,
            shape,
            others,
          ]),
          col({ gap: 'region', minWidth: '0', lgUpProps: { position: 'sticky', top: '76px' } }, [side]),
        ],
      },
    ],
  ),
]);

const notFound = gatePrompt({
  icon: 'magnifying-glass',
  iconColor: 'text-faint',
  title: 'That theme is not here',
  body: 'It may have been taken out of this version of the app.',
  fill: false,
  gap: 'peers',
  bodyWidth: '360px',
  children: [{ type: 'we-button', props: { variant: 'soft', onClick: TO_THEMES }, children: ['See the themes'] }],
});

const LOOK = 'find(lib.themes, { id: navigation.params.id })';

export const themeDetailRoute: SchemaNode = col({ width: '100%', minHeight: '100%', bg: 'chrome' }, [
  withLibrary([
    { type: '$single', props: { item: { $: LOOK }, as: 'look' }, children: [page] },
    when(`count(${DETAILS}) > 0 && !${LOOK}`, col({ p: '700' }, [notFound])),
  ]),
]);
