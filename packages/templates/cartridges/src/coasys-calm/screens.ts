import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { HOLARCHY, HOLARCHY_JOINS, type Kind, KIND_LABEL, type Space, SUGGESTIONS, TRANSCRIPT } from './data.ts';
import { brainGraph, emptyGraph, hazeLayer, holarchyGraph, type Mode, orbOverlay, orbRadius } from './graphs.ts';
import { drawing, link, type Mark, type Node, orbMarks } from './orbs.ts';
import {
  appBar,
  avatar,
  card,
  col,
  dot,
  eyebrow,
  field,
  icon,
  iconButton,
  kindTag,
  muted,
  panel,
  pill,
  row,
  screen,
  sheet,
  text,
} from './parts.ts';
import { coasysGlowDark, coasysGlowLight, KIND_COLOURS } from './themes.ts';

const PATH = ['Riverside', 'October pilot'];

/** A section of a panel or sheet: a tracked eyebrow over what belongs to it. */
const section = (title: string, ...body: SchemaNode[]): SchemaNode => col({ gap: '200' }, eyebrow(title), ...body);

/** A choice of one among a few, drawn as pills. */
const choice = (options: string[], chosen: string): SchemaNode =>
  row({ gap: '150', wrap: true }, ...options.map((o) => pill(o, { pressed: o === chosen, primary: o === chosen })));

// 1 · Holarchy ------------------------------------------------------------------------------------

const holarchy = (mode: Mode): SchemaNode =>
  screen(holarchyGraph({ mode }), appBar({ path: ['Universe'], zoomedOut: true, basicsOnly: true }));

/** The bar of a screen inside a space: the space's own small ringed orb opens the path. No ribbon runs under the bar. */
const spaceBar = (mode: Mode, options: Parameters<typeof appBar>[0]): SchemaNode[] => [
  appBar({ ...options, orb: mode }),
];

// 1b · Opening ------------------------------------------------------------------------------------

/**
 * The holarchy a moment after pressing October pilot: its orb has grown to fill the window and its
 * circle is becoming the canvas, cards showing inside. The other spaces are pushed out and fade at
 * the edges; the ribbon from Riverside community still flows into it.
 */
const opening = (mode: Mode): SchemaNode => {
  // The exact midpoint (t = 0.5) between 01-holarchy and 08-brain.
  const home = HOLARCHY.find((s) => s.current)!;
  const diskR = 215;
  // The orb's rings have grown to twice their usual stand-off: 42px out, instead of 21.
  const big: Node = { x: 640, y: 570, r: diskR + 42 };
  const shrink = 0.85;
  // Every other space is half way between its place in the holarchy and the window's edge, in the same
  // order round October pilot, smaller (x0.85) and faded to about half. Placed by hand so no ribbon
  // runs through a name.
  const MID: Record<string, [number, number]> = {
    coasys: [100, 215],
    holochain: [470, 128],
    riverside: [800, 225],
    melbourne: [1130, 150],
    regen: [1365, 345],
    garden: [1260, 650],
    workshop: [105, 790],
  };
  const BOW: Record<string, number> = { 'coasys>riverside': 0.1, 'riverside>october': 0.2, 'riverside>garden': -0.25 };
  const mid = new Map<string, Space>();
  for (const s of HOLARCHY) if (!s.current) mid.set(s.id, { ...s, x: MID[s.id]![0], y: MID[s.id]![1] });
  const node = (id: string): Node => {
    if (id === home.id) return big;
    const s = mid.get(id)!;
    return { x: s.x, y: s.y, r: orbRadius(s) * shrink };
  };
  const marks: Mark[] = [];
  let n = 0;
  // The holarchy's ribbons, all still drawn; the ones into October pilot already bend toward the arch of the space view.
  for (const s of HOLARCHY)
    for (const parent of s.parents ?? []) {
      const intoOrb = s.id === home.id || parent === home.id;
      const base = intoOrb ? 0.14 : (n++ % 2 ? -1 : 1) * 0.1;
      // Three ribbons are bowed by hand so none crosses a name: Coasys to Riverside dips under the Holochain
      // name, and Riverside's ribbons to October pilot and to Garden group leave the orb sideways, clear of
      // the name that sits under it.
      const bow = BOW[`${parent}>${s.id}`] ?? base;
      // Riverside's ribbon to October pilot starts at the orb's left side, so it clears the name under the orb.
      const from =
        parent === 'riverside' && s.id === 'october'
          ? { ...node(parent), x: node(parent).x - 80, y: node(parent).y + 6, r: 0 }
          : node(parent);
      marks.push(...link(mode, from, node(s.id), bow));
    }
  for (const [a, b] of HOLARCHY_JOINS) marks.push(...link(mode, node(a), node(b), (n++ % 2 ? -1 : 1) * 0.1, 'joined'));
  for (const s of mid.values()) {
    marks.push(...orbMarks({ cx: s.x, cy: s.y, r: orbRadius(s) * shrink, mode, preview: s.preview, faded: true }));
  }
  marks.push(...orbMarks({ cx: big.x, cy: big.y, r: diskR, mode, bare: true, selected: true, ringScale: 2 }));
  return screen(
    hazeLayer(
      mode,
      drawing(marks),
      // The same cards in the same places as 08-brain, at a fixed scale, centred in the orb.
      brainGraph({
        mode,
        layer: true,
        box: { x: big.x - diskR, y: big.y - diskR, w: diskR * 2, h: diskR * 2 },
        scale: 0.4,
      }),
      ...[...mid.values()].flatMap((s) =>
        orbOverlay(s, false, true, orbRadius(s) * shrink, false, s.id === 'riverside'),
      ),
    ),
    appBar({ path: PATH, orb: mode, midway: true }),
  );
};

// 2 · Settings ------------------------------------------------------------------------------------

/** Settings is a page, not an overlay: below the app bar it fills the window, with no canvas behind it. */
const settings = (_mode: Mode): SchemaNode => {
  const item = (label: string, chosen: boolean, trailing?: string): SchemaNode =>
    row(
      {
        px: '300',
        py: '200',
        gap: '200',
        ax: 'between',
        r: 'surface',
        bg: chosen ? 'surface-raised' : 'transparent',
        border: chosen ? '1px solid border' : '1px solid transparent',
      },
      text(label, { fontWeight: chosen ? 'semibold' : 'regular', color: chosen ? 'text' : 'text-muted' }),
      ...(trailing ? [icon(trailing, { color: 'text-muted' })] : []),
    );
  // we-input's own label is not drawn in bare mode, so each field carries a visible label above it.
  const labelled = (label: string, input: SchemaNode): SchemaNode =>
    col({ gap: '100' }, text(label, { fontWeight: 'semibold', color: 'text-muted' }), input);
  return {
    type: 'Column',
    props: { position: 'relative', width: '100%', height: '100%', overflow: 'hidden', bg: 'page' },
    children: [
      appBar({ path: PATH, settingsOpen: true }),
      row(
        { position: 'absolute', top: '60px', bottom: '0', left: '0', right: '0', ay: 'start', bg: 'page' },
        col(
          { width: '300px', p: '400', gap: '200', height: '100%', borderRight: '1px solid border', bg: 'surface' },
          pill('Back to canvas', { icon: 'arrow-left', soft: true }),
          col(
            { gap: '50', pt: '300' },
            eyebrow('Settings'),
            col(
              { gap: '50', pt: '150' },
              item('Profile', true),
              item('Appearance', false),
              item('Devices and connection', false, 'arrow-square-out'),
            ),
          ),
        ),
        col(
          { flex: '1', px: '800', py: '600', gap: '500', ax: 'start' },
          col(
            { width: '640px', gap: '500' },
            text('Profile', { variant: 'heading-lg', tag: 'h1' }),
            row(
              { gap: '500', ay: 'start' },
              avatar('JO', 'xl'),
              col(
                { gap: '300', flex: '1' },
                labelled('Name', field('Name', 'Josh')),
                labelled('About you', field('About you', 'Building calmer tools for groups.')),
                labelled('Username', field('Username', 'josh')),
              ),
            ),
            row({ ax: 'end', gap: '200' }, pill('Log out'), pill('Save', { primary: true })),
          ),
        ),
      ),
    ],
  };
};

// 3 · New space -----------------------------------------------------------------------------------

const newSpace = (mode: Mode): SchemaNode =>
  screen(
    holarchyGraph({ mode }),
    appBar({ path: ['Universe'], zoomedOut: true, basicsOnly: true }),
    sheet(
      940,
      card(
        { flex: '1' },
        eyebrow('Start a space'),
        text('Make a place for your group', { variant: 'heading-md', tag: 'h2' }),
        field('Name', 'Design review'),
        field('What is it for?', 'Looking at the October pilot designs together'),
        section('Kind of group', choice(['Discussions', 'Projects', 'Blank'], 'Discussions')),
        row({ gap: '200' }, muted('Inside'), pill('October pilot', { soft: true, icon: 'tree-structure' })),
        row({ ax: 'end' }, pill('Start space', { primary: true })),
      ),
      card(
        { flex: '1' },
        eyebrow('Join a space'),
        text('Someone invited you?', { variant: 'heading-md', tag: 'h2' }),
        field('Invite link', '', 'Paste the link here'),
        row({ gap: '200', ay: 'center' }, muted('or'), pill('Scan a code', { icon: 'qr-code' })),
        row({ ax: 'end' }, pill('Join space', { primary: true })),
      ),
    ),
  );

// 4 · Empty space ---------------------------------------------------------------------------------

const step = (name: string, hint: string, glyph: string, action: string, primary = false): SchemaNode =>
  row(
    { gap: '300', py: '200' },
    row({ width: '40px', height: '40px', r: 'full', bg: 'surface-sunken', ax: 'center', ay: 'center' }, icon(glyph)),
    col({ flex: '1', gap: '0' }, text(name, { fontWeight: 'semibold' }), muted(hint, { variant: 'footnote' })),
    pill(action, { primary }),
  );

const emptySpace = (mode: Mode): SchemaNode =>
  screen(
    emptyGraph(),
    ...spaceBar(mode, { path: [...PATH, 'Design review'] }),
    row(
      { position: 'absolute', top: '60px', bottom: '0', left: '0', right: '0', ax: 'center', ay: 'center', zIndex: 4 },
      card(
        { width: '520px', p: '600' },
        eyebrow('Design review'),
        text('A new space. Where do you want to start?', { variant: 'heading-md', tag: 'h2' }),
        col(
          { gap: '0' },
          step('Start a call', 'Talk it through; Coasys keeps what matters.', 'phone', 'Start', true),
          step('Invite people', 'Share a link to this space.', 'user-plus', 'Invite'),
          step('Add a note', 'Put the first card on the canvas.', 'note-pencil', 'Add'),
        ),
      ),
    ),
  );

// 5 · DNA -----------------------------------------------------------------------------------------

const kindChip = (kind: Kind | undefined, label: string, mode: Mode, chosen: boolean): SchemaNode => ({
  type: 'we-button',
  props: { variant: chosen ? 'soft' : 'outline', size: 'sm', ...(chosen ? { pressed: true } : {}) },
  children: [...(kind ? [dot(KIND_COLOURS[mode][kind], '8px')] : []), label],
});

const dna = (mode: Mode): SchemaNode =>
  screen(
    brainGraph({ mode, lit: 'topic', box: { x: 470, y: 100, w: 940, h: 760 } }),
    ...spaceBar(mode, { path: PATH, active: 'dna' }),
    panel(
      'left',
      420,
      'Social DNA',
      undefined,
      section(
        'Kinds',
        row(
          { gap: '100', wrap: true },
          kindChip('topic', 'Topic', mode, true),
          kindChip(undefined, 'Position', mode, false),
          kindChip('question', 'Question', mode, false),
          kindChip('action', 'Action item', mode, false),
          kindChip(undefined, 'Agenda item', mode, false),
          pill('New kind', { icon: 'plus', size: 'sm' }),
        ),
      ),
      row(
        { gap: '200' },
        col({ flex: '1', minWidth: '0' }, field('Name', 'Topic')),
        col({ flex: '1', minWidth: '0' }, field('Colour', 'Teal')),
      ),
      section(
        'What it is',
        {
          type: 'we-textarea',
          props: {
            rows: 2,
            value: 'One thing the group goes back and forth on, such as a question, a proposal or a problem.',
          },
        },
        muted('Coasys reads this when it listens to a call.', { variant: 'footnote' }),
      ),
      section(
        'Fields',
        ...['Title', 'Summary', 'Clarity'].map((f) =>
          row(
            { py: '100', borderBottom: '1px solid border', ax: 'between' },
            text(f),
            icon('dots-six-vertical', { color: 'text-faint' }),
          ),
        ),
        pill('Add a field', { icon: 'plus', size: 'sm' }),
      ),
      section(
        'Moves through',
        row(
          { gap: '100', wrap: true },
          ...['Raised', 'Discussing', 'Resonant', 'Parked'].map((s) => pill(s, { soft: true, size: 'sm' })),
        ),
      ),
      section('From calls', choice(['Ask me first', 'Add by itself', 'Never'], 'Ask me first')),
      section(
        'More',
        row(
          { gap: '100', wrap: true },
          pill('Views', { size: 'sm' }),
          pill('Templates', { size: 'sm' }),
          pill('The full map', { size: 'sm' }),
        ),
      ),
    ),
  );

// 6 · Calls ---------------------------------------------------------------------------------------

const calls = (mode: Mode): SchemaNode =>
  screen(
    brainGraph({ mode, box: { x: 30, y: 100, w: 960, h: 760 } }),
    ...spaceBar(mode, { path: PATH, active: 'call', live: true }),
    panel(
      'right',
      400,
      'Calls',
      undefined,
      pill('Start a call', { primary: true, icon: 'phone' }),
      section(
        'Live now',
        row(
          { gap: '300', p: '300', r: 'surface', border: '1px solid border' },
          { type: 'we-animated-icon', props: { name: 'live' } },
          col(
            { flex: '1', gap: '0' },
            text('Planning sync', { fontWeight: 'semibold' }),
            muted('3 people', { variant: 'footnote' }),
          ),
          pill('Join', { primary: true, size: 'sm' }),
        ),
      ),
      section(
        'Earlier',
        row(
          { gap: '300', p: '300', r: 'surface', border: '1px solid border' },
          col(
            { flex: '1', gap: '0' },
            text('22 Dec', { fontWeight: 'semibold' }),
            muted('9 kept · 2 waiting', { variant: 'footnote' }),
          ),
          pill('Open', { size: 'sm' }),
        ),
      ),
    ),
  );

// 7 · In a call -----------------------------------------------------------------------------------

const tile = (initials: string, name: string, speaking = false): SchemaNode =>
  col(
    {
      flex: '1',
      height: '84px',
      r: 'surface',
      bg: 'surface-sunken',
      ax: 'center',
      ay: 'center',
      gap: '50',
      border: speaking ? '2px solid accent' : '1px solid border',
    },
    avatar(initials, 'md'),
    muted(name, { variant: 'footnote' }),
  );

const suggestion = (s: (typeof SUGGESTIONS)[number], mode: Mode): SchemaNode =>
  col(
    { p: '300', gap: '150', r: 'surface', border: `1.5px dashed ${KIND_COLOURS[mode][s.kind]}` },
    kindTag(s.kind, mode),
    text(s.title, { fontWeight: 'semibold' }),
    muted(`from ${s.from} at ${s.at}${s.detail ? ` · ${s.detail}` : ''}`, { variant: 'footnote' }),
    row({ gap: '100' }, pill('Keep', { primary: true, size: 'sm', icon: 'check' }), pill('Skip', { size: 'sm' })),
  );

const inCall = (mode: Mode): SchemaNode =>
  screen(
    brainGraph({
      mode,
      box: { x: 440, y: 100, w: 580, h: 700 },
      only: ['schedule', 'venue', 'length', 'who-books', 'brief', 'invites'],
      space: false,
    }),
    ...spaceBar(mode, { path: PATH, active: 'call', live: true }),
    panel(
      'left',
      400,
      'Planning sync',
      row({ gap: '150' }, text('12:04', { variant: 'footnote', color: 'text-muted' }), pill('Leave', { size: 'sm' })),
      row({ gap: '100' }, tile('AN', 'Ana', true), tile('JO', 'Josh'), tile('NI', 'Nico')),
      section(
        'Transcript',
        col(
          { gap: '200' },
          ...TRANSCRIPT.map((line) =>
            col(
              { gap: '0' },
              row(
                { gap: '150' },
                text(line.who, { fontWeight: 'semibold', variant: 'footnote' }),
                muted(line.at, { variant: 'footnote' }),
              ),
              text(line.text, { variant: 'footnote' }),
            ),
          ),
        ),
      ),
      row(
        { gap: '100', ax: 'center', pt: '200' },
        iconButton('microphone', 'Mute'),
        iconButton('video-camera', 'Camera'),
        iconButton('monitor-arrow-up', 'Share screen'),
        pill('Transcription on', { soft: true, size: 'sm', icon: 'closed-captioning' }),
      ),
    ),
    panel(
      'right',
      380,
      'Suggestions',
      row({ gap: '100' }, text('3 waiting', { variant: 'footnote', color: 'accent-text', fontWeight: 'semibold' })),
      ...SUGGESTIONS.map((s) => suggestion(s, mode)),
      muted('Added by itself: 2 positions, 1 agenda item', { variant: 'footnote' }),
    ),
  );

// 8 · Brain ---------------------------------------------------------------------------------------

const legend = (mode: Mode): SchemaNode =>
  row(
    { position: 'absolute', top: '76px', left: '16px', gap: '100', zIndex: 4 },
    ...(['topic', 'question', 'action'] as Kind[]).map((k) => kindChip(k, KIND_LABEL[k], mode, false)),
  );

const tools = (): SchemaNode =>
  row(
    { position: 'absolute', bottom: '20px', left: '0', right: '0', ax: 'center', zIndex: 4 },
    row(
      { gap: '100', p: '100', bg: 'surface', r: 'control', border: '1px solid border' },
      pill('Select', { soft: true, icon: 'cursor', size: 'sm' }),
      pill('Note', { icon: 'note-pencil', size: 'sm' }),
      pill('Connect', { icon: 'line-segment', size: 'sm' }),
      iconButton('minus', 'Zoom out'),
      iconButton('plus', 'Zoom in'),
    ),
  );

const brain = (mode: Mode): SchemaNode =>
  screen(
    brainGraph({ mode, box: { x: 60, y: 130, w: 1320, h: 650 } }),
    ...spaceBar(mode, { path: PATH }),
    legend(mode),
    tools(),
  );

// 9 · Card selected -------------------------------------------------------------------------------

const cardSelected = (mode: Mode): SchemaNode =>
  screen(
    brainGraph({ mode, selected: 'invites', box: { x: 30, y: 130, w: 960, h: 700 } }),
    ...spaceBar(mode, { path: PATH }),
    legend(mode),
    panel(
      'right',
      400,
      'Send the invites',
      undefined,
      row({ gap: '200', ay: 'center' }, kindTag('action', mode), muted('Owner: Josh', { variant: 'footnote' })),
      section(
        'Where it stands',
        row(
          { gap: '100', wrap: true },
          pill('Identified', { soft: true, size: 'sm' }),
          muted('→'),
          pill('Committed', { primary: true, size: 'sm' }),
          muted('→'),
          pill('Done', { size: 'sm' }),
        ),
      ),
      section(
        'From the call',
        col(
          { p: '300', r: 'surface', bg: 'surface-sunken', gap: '100' },
          text('“Yes, I will send them by Friday.”', { italic: true }),
          muted('Josh, 22 Dec at 12:05', { variant: 'footnote' }),
        ),
      ),
      section(
        'Replies',
        col(
          { gap: '200' },
          ...[
            ['AN', 'Ana', 'Thanks. Ten seats: six from Riverside, four of us.'],
            ['NI', 'Nico', 'I will send you the Riverside list today.'],
          ].map(([initials, name, reply]) =>
            row(
              { gap: '200', ay: 'start' },
              avatar(initials!, 'sm'),
              col(
                { gap: '0', flex: '1' },
                text(name!, { fontWeight: 'semibold', variant: 'footnote' }),
                text(reply!, { variant: 'footnote' }),
              ),
            ),
          ),
        ),
      ),
      row(
        { gap: '100', wrap: true, mt: 'auto' },
        pill('Arrange children', { size: 'sm' }),
        pill('Connect', { size: 'sm' }),
        pill('Open', { size: 'sm', primary: true }),
      ),
    ),
    tools(),
  );

/** The space template of one look: nine routes, one per screen. Nothing else is in the space. */
export function calmSpace(id: string, mode: Mode): TemplateSchema & { id: string } {
  return {
    schemaVersion: 2,
    id,
    meta: {
      name: 'Coasys Calm',
      description: 'Mockups of a calmer Coasys: one graph with everything on top of it.',
      icon: 'tree-structure',
      requires: { catalogs: { core: '^1' } },
    },
    type: 'Column',
    // The look rides on the root: `we-render --bare` does not apply a fixture's theme, a node's own `theme` it does.
    theme: (mode === 'light' ? coasysGlowLight : coasysGlowDark).overrides,
    props: { bg: 'page', width: '100%', height: '100%' },
    children: [{ type: '$routes' }],
    routes: [
      { path: '/', ...holarchy(mode) },
      { path: '/mock/holarchy', ...holarchy(mode) },
      { path: '/mock/opening', ...opening(mode) },
      { path: '/mock/settings', ...settings(mode) },
      { path: '/mock/new-space', ...newSpace(mode) },
      { path: '/mock/empty-space', ...emptySpace(mode) },
      { path: '/mock/dna', ...dna(mode) },
      { path: '/mock/calls', ...calls(mode) },
      { path: '/mock/in-call', ...inCall(mode) },
      { path: '/mock/brain', ...brain(mode) },
      { path: '/mock/card-selected', ...cardSelected(mode) },
    ],
  } as TemplateSchema & { id: string };
}
