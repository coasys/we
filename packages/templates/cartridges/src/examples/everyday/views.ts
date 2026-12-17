/** The pages: each a column of blocks, two abreast where there is room for it. */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { bringing, ideas, recommended } from './blocks/choose.ts';
import { decided, decision } from './blocks/decide.ts';
import { findADate, whatsOn } from './blocks/events.ts';
import { lessons, progress, timetable } from './blocks/programme.ts';
import { rota, shifts, turns } from './blocks/rota.ts';
import { lending, rooms } from './blocks/share.ts';
import { comingUp, greeting, nextUp, stats, target, thanks, yourJobs } from './blocks/today.ts';
import { hero, invitation, made, noticeBoard, people, questions, steps } from './blocks/welcome.ts';
import { board, projects } from './blocks/work.ts';
import { type Block, place } from './part.ts';
import { col, HEADING_SIZE } from './ui.ts';

type Section = Block | [main: Block[], side: Block[]];
const GAP = { gap: '44px', mdUpProps: { gap: '56px' } };

/** A wide column and a narrow one, under each other on a phone. */
const beside = ([main, side]: [Block[], Block[]]): SchemaNode =>
  col(
    { width: '100%', gap: '44px', mdUpProps: { direction: 'row', gap: '48px', ay: 'start' } },
    col({ flex: '1.55 1 0', minWidth: '0', width: '100%', ...GAP }, ...main.map((b) => place(b))),
    col({ flex: '1 1 0', minWidth: '0', width: '100%', ...GAP }, ...side.map((b) => place(b))),
  );

/** The page's first heading, at the size of a page's title. The same block keeps its own size alone. */
const titled = (node: SchemaNode): SchemaNode => {
  let done = false;
  const walk = (n: SchemaNode): SchemaNode => {
    if (done || !n || typeof n !== 'object') return n;
    const { tag, fontSize } = (n.props ?? {}) as { tag?: string; fontSize?: string };
    if (n.type === 'we-text' && tag?.startsWith('h')) {
      done = true;
      // One already drawn larger, the greeting's and the hero's, is a title as it stands.
      if (fontSize !== HEADING_SIZE) return n;
      return { ...n, props: { ...n.props, tag: 'h1', fontSize: '38px', mdUpProps: { fontSize: '56px' } } };
    }
    return n.children ? { ...n, children: (n.children as SchemaNode[]).map(walk) } : n;
  };
  return walk(node);
};

const view = (
  segment: string,
  name: string,
  icon: string,
  description: string,
  sections: Section[],
): TemplateSchema & { id: string } => ({
  schemaVersion: 2,
  id: `everyday-${segment}`,
  meta: { name, description, icon, role: 'view', segment },
  ...col(
    {
      width: '100%',
      maxWidth: '1180px',
      mx: 'auto',
      px: '16px',
      pt: '24px',
      pb: '72px',
      ...GAP,
      mdUpProps: { px: '32px', pt: '40px', pb: '96px', gap: '56px' },
    },
    ...sections
      .map((s) => (Array.isArray(s) ? beside(s) : place(s)))
      .map((node, at) => (at === 0 ? titled(node) : node)),
  ),
});

export const views = [
  view('today', 'Today', 'sun-horizon', 'The week, the next thing on, your jobs and what is coming up.', [
    greeting,
    nextUp,
    stats,
    [
      [yourJobs, noticeBoard],
      [comingUp, thanks],
    ],
    target,
  ]),
  view(
    'events',
    'What’s on',
    'ticket',
    'Everything ahead with who is coming, and days to choose between, and who is bringing what.',
    [whatsOn, findADate, bringing],
  ),
  view('work', 'Work', 'kanban', 'Projects and the week’s jobs.', [projects, board]),
  view('rota', 'Rota', 'calendar-check', 'Who is doing what this week, and the shifts that need people.', [
    rota,
    shifts,
    turns,
  ]),
  view('decide', 'Decide', 'scales', 'What is open, what people would like next, and what was settled.', [
    [[decision, ideas], [decided]],
  ]),
  view('share', 'Share', 'handshake', 'Things to borrow, rooms to book and what members recommend.', [
    lending,
    rooms,
    recommended,
  ]),
  view('programme', 'Programme', 'microphone-stage', 'A day by stage, and a course in order.', [
    timetable,
    [[lessons], [progress]],
  ]),
  view('welcome', 'Welcome', 'flag-banner', 'What this place is, for somebody new.', [
    hero,
    steps,
    made,
    [[questions], [people]],
    invitation,
  ]),
];
