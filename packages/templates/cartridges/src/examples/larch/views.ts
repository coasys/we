/** Larch House's pages: the house itself, how it decides, the chores and the fund. */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { rota, turns } from '../everyday/blocks/rota.ts';
import { thanks } from '../everyday/blocks/today.ts';
import { place } from '../everyday/part.ts';
import { col, display } from '../everyday/ui.ts';
import { book, fund, houseAnswers, lanes, thisWeek } from './blocks.ts';

const inside = (props: Record<string, unknown>, ...children: SchemaNode[]) =>
  col({ width: '100%', maxWidth: '1240px', mx: 'auto', px: '400', ...props }, ...children);
const PAGE = { pt: '500', pb: '72px', gap: '800', mdUpProps: { px: '700', pt: '650', pb: '1000', gap: '900' } };

const view = (
  segment: string,
  label: string,
  icon: string,
  description: string,
  ...children: SchemaNode[]
): TemplateSchema & { id: string } => ({
  schemaVersion: 2,
  id: `larch-${segment}`,
  meta: { name: label, description, icon, role: 'view', segment },
  ...col({ width: '100%', minHeight: '100%' }, ...children),
});
const title = (words: string) => display('42px', { tag: 'h1', mdUpProps: { fontSize: '60px' } }, words);

export const views = [
  view(
    'house',
    'House',
    'buildings',
    'What the house is being asked, with a light for everybody who agrees, and the week below.',
    inside({ pt: '450', mdUpProps: { px: '700', pt: '650' } }, place(houseAnswers)),
    col(
      { width: '100%', flex: '1', bg: 'surface-sunken', borderTop: '400 solid border-strong' },
      inside({ pt: '30px', pb: '850', mdUpProps: { px: '700', pt: '750', pb: '72px' } }, place(thisWeek)),
    ),
  ),
  view(
    'decisions',
    'Decisions',
    'signpost',
    'What is being talked over, what is put to the house, and the book of what was settled.',
    inside(PAGE, place(lanes), place(book)),
  ),
  view(
    'chores',
    'Chores',
    'broom',
    'The week’s jobs and whose turn it is.',
    inside(PAGE, title('Chores'), place(rota), place(turns)),
  ),
  view(
    'fund',
    'Fund',
    'piggy-bank',
    'What is put by, and thank-yous.',
    inside(PAGE, title('Fund'), place(fund), place(thanks)),
  ),
];
