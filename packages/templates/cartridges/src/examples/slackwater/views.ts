/** Slackwater's pages: the front, the programme, the crew and the way over. */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { shifts } from '../everyday/blocks/rota.ts';
import { questions, steps } from '../everyday/blocks/welcome.ts';
import { place } from '../everyday/part.ts';
import { col, display, t } from '../everyday/ui.ts';
import { coming, crossings, lineUp, name, programme, tideStrip } from './blocks.ts';

const inside = (props: Record<string, unknown>, ...children: SchemaNode[]) =>
  col({ width: '100%', maxWidth: '1520px', mx: 'auto', px: '16px', ...props }, ...children);

const view = (
  segment: string,
  label: string,
  icon: string,
  description: string,
  ...children: SchemaNode[]
): TemplateSchema & { id: string } => ({
  schemaVersion: 2,
  id: `slackwater-${segment}`,
  meta: { name: label, description, icon, role: 'view', segment },
  ...col({ width: '100%', minHeight: '100%' }, ...children),
});

const PAGE = { pt: '28px', pb: '72px', gap: '48px', mdUpProps: { px: '40px', pt: '40px', pb: '96px', gap: '64px' } };
const opening = (title: string, words: string) =>
  col(
    { gap: '12px' },
    display('48px', { tag: 'h1', fontStretch: '70%', mdUpProps: { fontSize: '76px' } }, title),
    t({ fontSize: '18px', color: 'text-muted', maxWidth: '52ch' }, words),
  );

export const views = [
  view(
    'front',
    'Front',
    'waves',
    'The name, the tide over the weekend, an invitation and the line-up.',
    inside(
      { pt: '22px', gap: '14px', mdUpProps: { px: '40px', pt: '30px', gap: '10px' } },
      place(name),
      place(tideStrip),
    ),
    inside({ py: '44px', mdUpProps: { px: '40px', pt: '72px', pb: '64px' } }, place(coming)),
    place(lineUp, { flex: '1' }),
  ),
  view(
    'programme',
    'Programme',
    'microphone-stage',
    'Each day by stage, with the tide and when you can leave.',
    inside(PAGE, place(programme)),
  ),
  view(
    'crew',
    'Crew',
    'clock-user',
    'The shifts, who is on them and which are short.',
    inside(
      PAGE,
      opening('Crew', 'Four hours of work, then the rest of the weekend is yours. Red is short of people.'),
      place(shifts),
    ),
  ),
  view(
    'getting-here',
    'Getting here',
    'path',
    'How to cross, when the road is dry, and what people ask.',
    inside(
      PAGE,
      opening(
        'Getting here',
        'The road to the island is under the sea for most of the day. Plan around that and it is easy.',
      ),
      place(crossings),
      place(steps),
      place(questions),
    ),
  ),
];
