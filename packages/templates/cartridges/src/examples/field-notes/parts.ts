/**
 * The pieces of Field Notes worth taking on their own, each published as a part (`meta.role:
 * 'part'`) with the queries it reads and a few rows to be drawn against before anything is installed.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { G } from './marks.ts';
import { sampleDispatch } from './model.ts';
import { masthead } from './space.ts';
import { plateCard } from './views/archive.ts';
import { DISPATCH_QUERY, featureIndex, RADAR, radarSix, RECENT, recentPanel } from './views/front.ts';

const part = (
  id: string,
  name: string,
  description: string,
  kinds: string[],
  sample: Record<string, unknown>,
  node: SchemaNode,
): TemplateSchema & { id: string } =>
  ({
    schemaVersion: 2,
    id: `field-notes-${id}`,
    meta: { name, description, icon: 'puzzle-piece', role: 'part', recordTypes: kinds, sample },
    ...node,
  }) as TemplateSchema & { id: string };

const ISSUE_SAMPLE = [
  { id: 'fn-issue-053', number: '053', month: 'Dec', year: '2026', tagline: 'Unmapped ground & field obsessive' },
];
const FEATURES = ['salt-marsh-low-water', 'surveyor-paces-hedges', 'weirs-by-ear'];
const NEWEST = ['drove-roads-hawthorn', 'canal-benches-indexed', 'scrap-theodolite', 'counting-lighthouses'];

export const fieldNotesParts: Array<TemplateSchema & { id: string }> = [
  part(
    'masthead',
    'Die-cut masthead',
    'A black slab cut to a tabbed shape, with a two-line wordmark, an index code, the edition and the pages as mono links; it folds to "Index +" on a phone',
    ['Issue'],
    { issue: ISSUE_SAMPLE },
    {
      type: 'Column',
      props: { width: '100%' },
      $queries: { issue: { entity: 'Issue', order: { number: 'desc' }, limit: 1 } },
      $localState: { indexOpen: { type: 'boolean', initial: false } },
      children: [masthead],
    },
  ),
  part(
    'recent-soundings',
    'Recent soundings',
    'A grey panel under a black bar: the newest piece by each of three contributors, kicker and date over a headline',
    ['Dispatch', 'Discipline', 'Contributor'],
    { dispatches: NEWEST.slice(0, 3).map((id) => sampleDispatch(id)) },
    {
      type: 'Column',
      props: { width: '100%', maxWidth: '420px' },
      $queries: { dispatches: DISPATCH_QUERY },
      children: [recentPanel(RECENT)],
    },
  ),
  part(
    'feature-index',
    'Feature index',
    'Numbered lines of the features, each with its discipline at the end, in a ruled panel',
    ['Dispatch', 'Discipline'],
    { dispatches: FEATURES.map((id) => ({ ...sampleDispatch(id), kind: 'feature' })) },
    {
      type: 'Column',
      props: { width: '100%' },
      $queries: { dispatches: { ...DISPATCH_QUERY, where: { kind: 'feature' } } },
      children: [featureIndex('slice(local.dispatches, 0, 5)')],
    },
  ),
  part(
    'plate-grid',
    'Plate grid',
    'Records as plates: the picture with its date stamped on, the discipline mark, the kind, and a big condensed title; grey plates print in colour under the pointer',
    ['Dispatch', 'Discipline'],
    { dispatches: NEWEST.map((id) => sampleDispatch(id, true)) },
    {
      type: 'Grid',
      props: { minChildWidth: '220px', gap: G, ay: 'start', width: '100%' },
      $queries: { dispatches: DISPATCH_QUERY },
      children: [{ type: '$each', props: { items: { $: 'local.dispatches' }, as: 'r' }, children: [plateCard('r')] }],
    },
  ),
  part(
    'radar',
    'On the radar',
    'Six recent pieces in three ruled columns: kicker and date, a headline, the contributor in mono',
    ['Dispatch', 'Discipline', 'Contributor'],
    { dispatches: NEWEST.map((id) => sampleDispatch(id)) },
    {
      type: 'Column',
      props: { width: '100%' },
      $queries: { dispatches: DISPATCH_QUERY },
      children: [radarSix(RADAR)],
    },
  ),
];
