/**
 * What each of the assistant's tools is, for the reply that shows its steps: the icon its step is
 * drawn with, what it says while it runs and once it has, and what kind of thing it did, which the
 * folded steps line counts ("4 steps · read 2, changed 9 records, made 1 view").
 *
 * One table, so a new tool gets its icon and its words in one place. A tool not named here is drawn
 * with a plain dot and its name, which is how a missing row shows up.
 */
import type { AgentStep } from '@we/components/solid';

/** What a step did, as the summary line counts it. */
export type StepKind = 'read' | 'records' | 'view' | 'part' | 'template' | 'look' | 'type' | 'flow' | 'rules' | 'other';

interface StepEntry {
  icon: string;
  kind: StepKind;
  /** Whether the step made something new, rather than changed what was there. */
  makes?: boolean;
  doing: string;
  done: string;
}

const READ = (icon: string, doing: string, done: string): StepEntry => ({ icon, kind: 'read', doing, done });

const STEPS: Record<string, StepEntry> = {
  // Reading and looking.
  template_read: READ('layout', 'Reading the layout', 'Read the layout'),
  theme_read: READ('palette', 'Looking at the look', 'Looked at the look'),
  flow_read: READ('flow-arrow', 'Reading a flow', 'Read a flow'),
  flow_list: READ('flow-arrow', 'Looking at the flows', 'Looked at the flows'),
  policy_read: READ('shield-check', 'Reading the rules', 'Read the rules'),
  describe_space: READ('database', 'Looking at what this space holds', 'Looked at what this space holds'),
  describe_perspective: READ('database', 'Looking at what this space holds', 'Looked at what this space holds'),
  look_at_page: READ('eye', 'Looking at the page', 'Looked at the page'),
  find_records: READ('magnifying-glass', 'Looking up records', 'Looked up records'),
  instance_query: READ('magnifying-glass', 'Looking up records', 'Looked up records'),
  read_record: READ('file-text', 'Reading a record', 'Read a record'),
  instance_get: READ('file-text', 'Reading a record', 'Read a record'),
  instance_transcript: READ('chat-circle', 'Reading a conversation', 'Read a conversation'),
  get_children: READ('tree-structure', 'Reading what a record holds', 'Read what a record holds'),
  query_links: READ('link', 'Reading links', 'Read links'),
  find_building_blocks: READ('books', 'Looking in the library', 'Looked in the library'),
  find_examples: READ('sparkle', 'Looking at what is built in', 'Looked at what is built in'),
  read_example: READ('sparkle', 'Reading a built-in design', 'Read a built-in design'),
  list_operations: READ('list-bullets', 'Looking at what can be done', 'Looked at what can be done'),
  get_documentation: READ('book-open', 'Reading the documentation', 'Read the documentation'),
  // Records.
  create_record: { icon: 'plus', kind: 'records', makes: true, doing: 'Adding a record', done: 'Added a record' },
  instance_create: { icon: 'plus', kind: 'records', makes: true, doing: 'Adding a record', done: 'Added a record' },
  update_record: { icon: 'pencil-simple', kind: 'records', doing: 'Changing a record', done: 'Changed a record' },
  instance_update: { icon: 'pencil-simple', kind: 'records', doing: 'Changing a record', done: 'Changed a record' },
  move_record: { icon: 'arrow-right', kind: 'records', doing: 'Moving a record on', done: 'Moved a record on' },
  delete_record: { icon: 'trash', kind: 'records', doing: 'Removing a record', done: 'Removed a record' },
  instance_remove: { icon: 'trash', kind: 'records', doing: 'Removing a record', done: 'Removed a record' },
  write_post: { icon: 'chat-text', kind: 'records', makes: true, doing: 'Writing a post', done: 'Wrote a post' },
  run_operation: { icon: 'lightning', kind: 'records', doing: 'Doing it', done: 'Did it' },
  // Kinds of record.
  define_model: {
    icon: 'database',
    kind: 'type',
    makes: true,
    doing: 'Making a record type',
    done: 'Made a record type',
  },
  extend_model: { icon: 'plus-square', kind: 'type', doing: 'Adding a field', done: 'Added a field' },
  update_schema: { icon: 'database', kind: 'type', doing: 'Changing a record type', done: 'Changed a record type' },
  // Layout.
  template_create: { icon: 'layout', kind: 'view', makes: true, doing: 'Making a view', done: 'Made a view' },
  template_update: { icon: 'layout', kind: 'template', doing: 'Changing the layout', done: 'Changed the layout' },
  use_part: { icon: 'puzzle-piece', kind: 'part', makes: true, doing: 'Placing a part', done: 'Placed a part' },
  keep_part: { icon: 'archive', kind: 'other', doing: 'Keeping a part', done: 'Kept a part' },
  // Look.
  theme_create: { icon: 'palette', kind: 'look', makes: true, doing: 'Making a look', done: 'Made a look' },
  theme_update: { icon: 'palette', kind: 'look', doing: 'Changing the look', done: 'Changed the look' },
  // Flows and rules.
  flow_save: { icon: 'flow-arrow', kind: 'flow', doing: 'Setting a flow up', done: 'Set a flow up' },
  policy_update: { icon: 'shield-check', kind: 'rules', doing: 'Changing the rules', done: 'Changed the rules' },
  // The rest.
  use_kept: { icon: 'archive', kind: 'other', doing: 'Bringing something in', done: 'Brought something in' },
  keep_in_library: {
    icon: 'archive',
    kind: 'other',
    doing: 'Keeping it in the library',
    done: 'Kept it in the library',
  },
  share_space: { icon: 'share-network', kind: 'other', doing: 'Sharing the space', done: 'Shared the space' },
  offer_choices: { icon: 'list-checks', kind: 'other', doing: 'Putting options to you', done: 'Put options to you' },
  point_at: { icon: 'hand-pointing', kind: 'other', doing: 'Pointing it out', done: 'Pointed it out' },
  show: { icon: 'eye', kind: 'other', doing: 'Showing you', done: 'Showed you' },
  open_in_library: {
    icon: 'books',
    kind: 'other',
    doing: 'Opening it in the library',
    done: 'Opened it in the library',
  },
  ui_invoke: { icon: 'cursor-click', kind: 'other', doing: 'Opening it', done: 'Opened it' },
  undo_last_change: { icon: 'arrow-u-up-left', kind: 'other', doing: 'Putting it back', done: 'Put it back' },
};

/** A step's entry, or a plain one naming the tool. */
export function stepEntry(tool: string): StepEntry {
  return STEPS[tool] ?? { icon: 'dot-outline', kind: 'other', doing: `Using ${tool}`, done: `Used ${tool}` };
}

/** A step in words: what it is doing, or did, and what it aimed at. */
export function stepLine(step: AgentStep): string {
  const entry = stepEntry(step.tool);
  const words =
    step.outcome === 'running'
      ? entry.doing
      : step.outcome === 'error'
        ? `${entry.doing} failed`
        : step.outcome === 'stopped'
          ? `${entry.doing} (stopped)`
          : entry.done;
  return step.target ? `${words}: ${step.target}` : words;
}

const NOUN: Partial<Record<StepKind, [string, string]>> = {
  records: ['record', 'records'],
  view: ['view', 'views'],
  part: ['part', 'parts'],
  type: ['record type', 'record types'],
  flow: ['flow', 'flows'],
};

/**
 * The steps folded to a line: how many, then what they came to, read first, then what was made, then
 * what was changed. "4 steps · read 2, changed 9 records, made 1 view".
 */
export function stepsSummary(steps: readonly AgentStep[]): string {
  const parts = stepParts(steps);
  const head = steps.length === 1 ? '1 step' : `${steps.length} steps`;
  return parts.length ? `${head} · ${parts.join(', ')}` : head;
}

/** What a reply changed, without what it read: under the card of what it made ("Made 1 view, changed 9 records"). */
export function changesSummary(steps: readonly AgentStep[]): string {
  const said = stepParts(steps)
    .filter((part) => !part.startsWith('read '))
    .join(', ');
  return said ? said[0].toUpperCase() + said.slice(1) : '';
}

function stepParts(steps: readonly AgentStep[]): string[] {
  const done = steps.filter((s) => s.outcome === 'ok');
  const count = (pick: (s: AgentStep) => boolean) => done.filter(pick).length;
  const parts: string[] = [];
  const read = count((s) => stepEntry(s.tool).kind === 'read');
  if (read) parts.push(`read ${read}`);
  for (const [kind, [one, many]] of Object.entries(NOUN) as [StepKind, [string, string]][]) {
    const made = count((s) => stepEntry(s.tool).kind === kind && !!stepEntry(s.tool).makes);
    const changed = count((s) => stepEntry(s.tool).kind === kind && !stepEntry(s.tool).makes);
    if (kind === 'records') {
      if (made + changed) parts.push(`changed ${made + changed} ${made + changed === 1 ? one : many}`);
      continue;
    }
    if (made) parts.push(`made ${made} ${made === 1 ? one : many}`);
    if (changed) parts.push(`changed ${changed === 1 ? `a ${one}` : `${changed} ${many}`}`);
  }
  if (count((s) => stepEntry(s.tool).kind === 'template')) parts.push('changed the layout');
  if (count((s) => stepEntry(s.tool).kind === 'look')) parts.push('changed the look');
  if (count((s) => stepEntry(s.tool).kind === 'rules')) parts.push('changed the rules');
  return parts;
}
