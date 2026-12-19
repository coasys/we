/**
 * The project-management bundle: its two classes, its flow, and that each of its four views draws
 * the seed data — Alice, Bob and Carol planning an open beta, with links under
 * `https://github.com/example/app/`.
 */
import {
  buildValidationContext,
  contextData,
  evaluateExpression,
  listFunctions,
  parseExpression,
  readBundle,
  type SchemaNode,
  type SchemaProp,
  validateSemantic,
  withEntities,
} from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { cartridgeBundles } from '../bundles.ts';
import { BUNDLE_ID, flatten, projectManagementBundle, projectManagementShapes } from './index.ts';
import { FLOW, STEPS, workFlow } from './model.ts';
import { agents, ALICE, BOB, CAROL, HEX } from './sample.ts';
import { backlogView, boardView, goalsView, goalView, itemView, planViews } from './views.ts';

type Entity = {
  extends?: string;
  extractable?: boolean;
  interpretationHint?: string;
  display?: { label?: string };
  properties: Record<string, { type: string; predicate: string; interpretationHint?: string; options?: string[] }>;
  relations?: Record<
    string,
    {
      target: string;
      cardinality: string;
      predicate: string;
      containment?: boolean;
      interpretationHint?: string;
      ordered?: boolean;
    }
  >;
};

const entityOf = (name: string): Entity => {
  const shape = projectManagementShapes.find((s) => s.name === name)!;
  return (shape.manifest as { entities: Record<string, Entity> }).entities[name];
};

describe('the classes', () => {
  it('shows people "Goal" and "Work item" while the stored classes keep their names', () => {
    expect(entityOf('StateOfAffair').display?.label).toBe('Goal');
    expect(entityOf('WorkItem').display?.label).toBe('Work item');
    expect(projectManagementShapes.map((s) => s.name)).toEqual(['StateOfAffair', 'WorkItem']);
  });

  it('tells the AI a goal is a StateOfAffair with modality "intention"', () => {
    const hint = entityOf('StateOfAffair').interpretationHint ?? '';
    expect(hint).toContain('StateOfAffair');
    expect(hint).toContain('modality "intention"');
    expect(entityOf('StateOfAffair').properties.modality.interpretationHint).toContain('"intention" for a goal');
  });

  it('shows no description that names the internal class', () => {
    for (const shape of projectManagementShapes) expect(shape.description).not.toMatch(/state of affair/i);
  });

  it('has the State of Affairs class on its soa:// predicates, extending WeNode', () => {
    const soa = entityOf('StateOfAffair');
    expect(soa.extends).toBe('WeNode');
    expect(soa.extractable).toBe(true);
    expect(Object.fromEntries(Object.entries(soa.properties).map(([k, v]) => [k, v.predicate]))).toEqual({
      title: 'soa://title',
      modality: 'soa://modality',
      description: 'soa://description',
      status: 'soa://status',
      confidence: 'soa://confidence',
      priority: 'soa://priority',
      tags: 'soa://tags',
      source: 'soa://source',
    });
    expect(soa.properties.modality.options).toEqual(['belief', 'observation', 'intention', 'vision', 'plan', 'skill']);
  });

  it('is the goal tree by containment, with no second tree relation', () => {
    const { children, assignees, ...links } = entityOf('StateOfAffair').relations!;
    expect(assignees).toBeDefined();
    expect(children).toMatchObject({ containment: true, ordered: true, cardinality: 'many' });
    expect(Object.keys(links).sort()).toEqual(
      ['blocks', 'contradicts', 'enables', 'refines', 'requires', 'same', 'similar', 'supports'].sort(),
    );
    // Every one is many-valued and keeps the predicate SoA v1 gives it; rel_parent is the containment.
    for (const [name, link] of Object.entries(links)) {
      expect(link).toMatchObject({ target: 'StateOfAffair', cardinality: 'many', predicate: `soa://rel_${name}` });
    }
    expect(JSON.stringify(entityOf('StateOfAffair'))).not.toContain('rel_parent');
  });

  it('has the work item: priority, rank, size, owner, due and link, under a node', () => {
    const item = entityOf('WorkItem');
    expect(item.extends).toBe('WeNode');
    expect(Object.keys(item.properties).sort()).toEqual(
      ['description', 'due', 'link', 'priority', 'rank', 'size', 'title'].sort(),
    );
    expect(item.properties.priority.options).toEqual(['urgent', 'high', 'medium', 'low']);
    expect(item.properties.size.options).toEqual(['S', 'M', 'L']);
    expect(item.properties.rank.type).toBe('number');
  });

  // The owner is a member of the space, never a free string: a string made every distinct spelling
  // ("Josh, Hex", "Josh or James", "all") its own choice, and let a bot be an owner.
  it('has owners and assignees refer to members by DID, one person each, not free text', () => {
    const item = entityOf('WorkItem');
    const goal = entityOf('StateOfAffair');
    expect(item.properties).not.toHaveProperty('owner');
    expect(goal.properties).not.toHaveProperty('assignee');
    for (const relation of [item.relations!.owners, goal.relations!.assignees]) {
      // The DID bag WeNode.participants and mentions are: many agents, not records.
      expect(relation).toMatchObject({ target: '', cardinality: 'many', polymorphic: false });
    }
    expect(goal.relations!.assignees.predicate).toBe('soa://assignee');
  });

  it('tells the AI to give the name as heard, never a group or a bot, and to leave it empty when nobody was named', () => {
    for (const hint of [
      entityOf('WorkItem').relations!.owners.interpretationHint,
      entityOf('StateOfAffair').relations!.assignees.interpretationHint,
    ]) {
      expect(hint).toMatch(/as the transcript names them/i);
      expect(hint).toMatch(/matches each name to exactly one human member/i);
      expect(hint).toMatch(/never a bot/i);
      expect(hint).toMatch(/leave empty/i);
      // The team's own bots are not named in it: the host drops a bot, whoever it is.
      expect(hint).not.toMatch(/hex|nico|josh/i);
    }
  });

  it('keeps the two on separate predicates, so no property of one reads as the other', () => {
    const soa = Object.values(entityOf('StateOfAffair').properties).map((p) => p.predicate);
    const work = Object.values(entityOf('WorkItem').properties).map((p) => p.predicate);
    expect(soa.filter((p) => work.includes(p))).toEqual([]);
  });

  it('says how to read every class, property and relation', () => {
    for (const name of ['StateOfAffair', 'WorkItem']) {
      const entity = entityOf(name);
      expect(entity.interpretationHint, `${name} has no hint`).toBeTruthy();
      for (const [prop, spec] of Object.entries(entity.properties)) {
        expect(spec.interpretationHint, `${name}.${prop} has no hint`).toBeTruthy();
      }
      for (const [rel, spec] of Object.entries(entity.relations ?? {})) {
        expect(spec.interpretationHint, `${name}.${rel} has no hint`).toBeTruthy();
      }
    }
  });
});

describe('the Work flow', () => {
  it('has five steps in order and five moves', () => {
    expect(workFlow.name).toBe(FLOW);
    expect(workFlow.entities).toEqual(['WorkItem']);
    expect(workFlow.states.map((s) => s.name)).toEqual([...STEPS]);
    expect(workFlow.transitions.map((t) => `${t.from} → ${t.name} → ${t.to}`)).toEqual([
      'Backlog → Make ready → Ready',
      'Ready → Start → Doing',
      'Doing → Ask for review → Review',
      'Review → Finish → Done',
      'Review → Send back → Doing',
    ]);
    for (const state of workFlow.states) expect(state.hint, `${state.name} has no hint`).toBeTruthy();
  });
});

describe('the bundle', () => {
  const bundle = projectManagementBundle();

  it('reads cleanly, as its own bundle with shapes, a flow and its views and nothing else', () => {
    const read = readBundle(JSON.parse(JSON.stringify(bundle)));
    expect(read.problems).toEqual([]);
    expect(bundle.id).toBe('project-management');
    expect(bundle.name).toBe('Project management');
    expect(bundle.recordTypes?.map((t) => t.name)).toEqual(['StateOfAffair', 'WorkItem']);
    expect(bundle.workflows?.map((f) => f.name)).toEqual(['Work']);
    expect(bundle.templates?.map((t) => t.id)).toEqual(['goals', 'goal', 'backlog', 'board', 'item']);
    expect(bundle.app).toBeUndefined();
    expect(bundle.theme).toBeUndefined();
    expect(bundle.display).toEqual({ spaces: 'theirs' });
  });

  it('is one of the bundles built into a deployment', () => {
    expect(cartridgeBundles().map((b) => b.id)).toContain(BUNDLE_ID);
  });

  it('has views that are valid as the bundle carries them, once its shapes are known', () => {
    const context = withEntities(buildValidationContext(contextData), ['StateOfAffair', 'WorkItem']);
    const errors = (bundle.templates ?? []).flatMap((view) =>
      validateSemantic(view, context)
        .errors.filter((e) => e.severity === 'error')
        .map((e) => `${view.id}: ${e.path}: ${e.message}`),
    );
    expect(errors).toEqual([]);
  });

  it('has views that say what they draw, and are views', () => {
    for (const view of planViews) {
      expect(view.meta.role).toBe('view');
      expect(view.meta.draws?.length).toBeGreaterThan(0);
      expect(view.meta.name).toBeTruthy();
      expect(view.meta.icon).toBeTruthy();
    }
  });

  it('has the lists draw the space in the plan slot, and a page for one record draw that record only', () => {
    const metaOf = (id: string) => planViews.find((v) => v.id === id)!.meta;
    for (const list of ['goals', 'backlog', 'board']) {
      // Only the plan slot offers them: the other parts that show the space do not.
      expect(metaOf(list).draws).toEqual([{ subject: 'space', slot: 'plan' }]);
      expect(metaOf(list).contexts).toBeUndefined();
    }
    // A page for a record draws that shape, so the record page and the inspector find it. A page for one
    // record does not draw the space.
    expect(metaOf('goal').draws).toEqual([{ subject: 'record', entity: 'StateOfAffair' }]);
    expect(metaOf('item').draws).toEqual([{ subject: 'record', entity: 'WorkItem' }]);
    // Both suit a page and the inspector, so the inspector shows them for a record of their shape.
    expect(metaOf('goal').contexts).toEqual(['page', 'panel']);
    expect(metaOf('item').contexts).toEqual(['page', 'panel']);
    for (const view of planViews) expect(view.meta).not.toHaveProperty('within');
  });

  it('has views that read the record as subject.id, never the address', () => {
    for (const view of [goalView, itemView]) {
      const source = JSON.stringify(view);
      expect(source).not.toContain('navigation.params');
      expect(source).not.toContain('setParam');
      expect(source).toContain('subject.id');
    }
  });

  // The desktop app has no browser Back: the record page carries its own, as the generic page does.
  // Only there: in the inspector the page is beside the canvas it was opened on.
  it('gives a page for one record a Back of its own on the record page only', () => {
    for (const view of [goalView, itemView]) {
      const back = (view.children as SchemaNode[])[0] as {
        type: string;
        props: { condition: { $: string }; then: unknown };
      };
      expect(back.type).toBe('$if');
      expect(back.props.condition.$).toBe("'record' in navigation.segments");
      expect(JSON.stringify(back.props.then)).toContain('"$invoke":"navigation.back"');
    }
  });

  it('opens every item and goal with navigation.navigate to the record page, never setParam', () => {
    type Invoke = { $invoke?: string; args?: unknown[] };
    /** Every invocation in a view, wherever it sits. */
    const invokes = (value: unknown, found: Invoke[] = []): Invoke[] => {
      if (Array.isArray(value)) value.forEach((entry) => invokes(entry, found));
      else if (value && typeof value === 'object') {
        if (typeof (value as Invoke).$invoke === 'string') found.push(value as Invoke);
        Object.values(value).forEach((entry) => invokes(entry, found));
      }
      return found;
    };
    const opens = (view: string) =>
      invokes(planViews.find((v) => v.id === view)).filter(
        (call) => call.$invoke === 'navigation.navigate' && String(call.args?.[0]).startsWith('~/record/'),
      );

    // The lists open work and goals, and the goal page opens its own work and its smaller goals.
    expect(opens('goals').map((call) => call.args?.[0])).toEqual(
      expect.arrayContaining(['~/record/WorkItem', '~/record/StateOfAffair']),
    );
    expect(opens('backlog').map((call) => call.args?.[0])).toContain('~/record/WorkItem');
    expect(opens('board').map((call) => call.args?.[0])).toContain('~/record/WorkItem');
    expect(opens('goal').map((call) => call.args?.[0])).toEqual(
      expect.arrayContaining(['~/record/WorkItem', '~/record/StateOfAffair']),
    );
    // Each link names the record's id as the query, which is the address the record page reads.
    for (const view of planViews)
      for (const call of opens(view.id))
        expect(call.args?.[1]).toEqual({ $: expect.stringMatching(/^\{ query: \{ id: \w+\.id \} \}$/) });

    // No view sets a parameter to open a record, and a pressed row never targets `view-plan` for one.
    for (const view of planViews)
      for (const call of invokes(view).filter((entry) => entry.$invoke === 'navigation.setParam'))
        expect(['item', 'goal']).not.toContain(call.args?.[0]);
  });
});

// ─── Drawing the views with the seed data ───────────────────────────────────────────────────────

const { goals, items } = flatten();

/** The Work flow as the store holds it: one run per work item, at the step the seed puts it. */
const runs = items.map((item) => ({ record: item.id, state: item.at }));

interface Drawn {
  /** Every string drawn, in order: text, badges, button labels. */
  texts: string[];
  /** Every address a link points at. */
  hrefs: string[];
}

/**
 * Draw a view the way the renderer does, down to what a person reads: `$if` picks a branch, `$each`
 * repeats, and every `{ $ }` is evaluated over the store roots a space gives. Text and links are
 * collected; nothing is styled.
 */
function draw(
  view: SchemaNode,
  roots: Record<string, unknown>,
  local: Record<string, unknown> = {},
  /** The space's records: the seed's, or what it holds before anyone has added any. */
  data: { goals: unknown[]; items: unknown[] } = { goals, items },
): Drawn {
  const out: Drawn = { texts: [], hrefs: [] };
  const state = {
    ...Object.fromEntries(
      Object.entries((view as { $localState?: Record<string, { initial?: unknown }> }).$localState ?? {}).map(
        ([key, spec]) => [key, spec.initial],
      ),
    ),
    ...local,
  };
  const queries = (view as { $queries?: Record<string, unknown> }).$queries ?? {};
  const lists: Record<string, unknown> = {
    goals: data.goals,
    items: data.items,
    one: [...(data.items as typeof items), ...(data.goals as typeof goals)].filter((w) => w.id === recordId(roots)),
  };
  for (const name of Object.keys(queries)) state[name] ??= lists[name] ?? [];

  const all: Record<string, unknown> = { ...roots, local: state };
  const evaluate = (source: string, scope: Record<string, unknown>) =>
    evaluateExpression(parseExpression(source), {
      root: (name) => ({ bound: name in scope || name in all, value: name in scope ? scope[name] : all[name] }),
      call: (name, args) =>
        listFunctions()
          .find((f) => f.name === name)
          ?.impl(args, { context: {}, stores: {} }),
    });
  const value = (prop: SchemaProp | undefined, scope: Record<string, unknown>): unknown =>
    prop && typeof prop === 'object' && !Array.isArray(prop) && '$' in prop
      ? evaluate((prop as { $: string }).$, scope)
      : prop;

  const walk = (node: unknown, scope: Record<string, unknown>): void => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      out.texts.push(node);
      return;
    }
    if (Array.isArray(node)) return node.forEach((child) => walk(child, scope));
    const n = node as SchemaNode;
    if (typeof n !== 'object') return;
    if ('$' in n && typeof (n as { $?: unknown }).$ === 'string') {
      const v = evaluate((n as { $: string }).$, scope);
      if (v !== undefined && v !== null && v !== '') out.texts.push(String(v));
      return;
    }
    const props = (n.props ?? {}) as Record<string, SchemaProp>;
    if (n.type === '$if') {
      walk(value(props.condition, scope) ? props.then : props.else, scope);
      return;
    }
    if (n.type === '$each') {
      const list = (value(props.items, scope) as unknown[]) ?? [];
      list.forEach((entry, index) => {
        walk(n.children, { ...scope, [String(props.as)]: entry, index });
      });
      return;
    }
    if (n.type === 'we-link') {
      const href = value(props.href, scope);
      if (href) out.hrefs.push(String(href));
    }
    if (n.type === 'we-modal' || n.type === 'formModal') return;
    // A modal's dialog is closed until a button opens it, so its words are not on the page.
    if (props.open !== undefined && !value(props.open, scope)) return;
    walk(n.children, scope);
  };
  walk((view as { children?: unknown }).children, {});
  return out;
}

/** The record a page is about: its subject, as the view reads it. */
const recordId = (roots: Record<string, unknown>) => (roots as { subject: { id: string } }).subject.id;

/**
 * The space's people as the identity contract answers: one DID per member, a profile each (a bot's
 * says `kind: 'bot'`), and a profile for a second device of Alice's under that device's own DID.
 */
const LAPTOP = 'did:pm:alice-laptop';
const identity = {
  memberDids: agents.map((a) => a.did),
  profiles: [
    ...agents.map((a) => ({ did: a.did, name: a.firstName, ...(a.kind ? { kind: a.kind } : {}) })),
    { did: LAPTOP, name: 'Alice' },
  ],
  ownDids: [ALICE],
};

/** `handed`: the record is the subject, as the inspector and the record page hand it. Absent: the plan slot's. */
const roots = (handed?: { entity: string; id: string }, people = identity) => ({
  subject: handed ? { type: 'record', ...handed } : { type: 'space', id: 'space' },
  navigation: { params: {}, spacePath: '/space/plan' },
  workflows: { runs: { [FLOW]: runs }, moves: { [FLOW]: {} } },
  identity: people,
});

describe('the four views, drawn with the seed data', () => {
  it('draws the goals as an outline: each goal, the work under it and how much is done', () => {
    const { texts } = draw(goalsView, roots());
    for (const goal of goals.slice(0, 6)) expect(texts).toContain(goal.title);
    expect(texts).toContain('Sign in with a passkey on a new phone');
    // A goal says how much of its work is done, counting the work in the goals under it.
    expect(texts).toContain('2 of 4 done'); // People can talk in a space
    expect(texts).toContain('2 of 15 done'); // Launch the open beta
    expect(texts).toContain('Add work item');
    // A grandchild shows in its own place, not only under the root.
    expect(texts).toContain('Draw goals as a tree on the canvas');
  });

  it('draws the backlog in rank order, without what is done, with its links', () => {
    const { texts, hrefs } = draw(backlogView, roots());
    const titles = items.filter((w) => w.at !== 'Done').map((w) => w.title);
    expect(titles).toHaveLength(13);
    const drawn = texts.filter((text) => titles.includes(text));
    expect(drawn).toEqual(titles);
    expect(texts).not.toContain('Join a call from a shared link');
    // The goal path under each title.
    expect(texts).toContain('Launch the open beta › Identity works on every device');
    expect(hrefs.length).toBeGreaterThan(5);
    for (const href of hrefs) expect(href.startsWith('https://github.com/example/app/')).toBe(true);
    expect(texts).toContain('#12');
    expect(texts).toContain('#47');
  });

  it('draws the board as the five steps of the Work flow, each with its cards', () => {
    const { texts } = draw(boardView, roots());
    for (const step of STEPS) expect(texts).toContain(step);
    // Doing holds three, and each card names its goal.
    expect(texts).toContain('Write the call down as a transcript');
    expect(texts).toContain('Show who is speaking');
    // The owners the filter offers are the space's people, each once.
    for (const owner of ['Alice', 'Bob', 'Carol']) expect(texts.filter((t) => t === owner)).toEqual([owner]);
  });

  // What went wrong in the real space: every distinct owner string was a choice, bots included.
  it('offers each human member once in the Owner filter, however many items they have, and no bot', () => {
    const crowded = items.map((item, index) => ({
      ...item,
      // Alice on every item, once under a second device too; Hex, a bot, on every other one.
      owners: [ALICE, ...(index % 2 ? [HEX] : []), ...(index % 3 ? [LAPTOP] : [])],
    }));
    for (const view of [backlogView, boardView]) {
      const { texts } = draw(view, roots(), {}, { goals, items: crowded });
      expect(texts.filter((t) => t === 'Owner')).toHaveLength(1);
      for (const person of ['Alice', 'Bob', 'Carol']) expect(texts.filter((t) => t === person)).toEqual([person]);
      expect(texts).not.toContain('Hex');
      expect(texts.join('|')).not.toContain('did:');
    }
  });

  it('narrows to a person by their DID, and never by a name that two members could share', () => {
    const { texts } = draw(backlogView, roots(), { fOwner: BOB });
    const mine = items.filter((w) => w.at !== 'Done' && w.owners.includes(BOB)).map((w) => w.title);
    const all = items.filter((w) => w.at !== 'Done').map((w) => w.title);
    expect(mine.length).toBeGreaterThan(0);
    expect(texts.filter((t) => all.includes(t))).toEqual(mine);
  });

  it('says "Someone" for an owner whose profile has not arrived, never the DID', () => {
    const item = { ...items[0], owners: ['did:pm:stranger'] };
    const { texts } = draw(
      itemView,
      roots({ entity: 'WorkItem', id: item.id }, identity),
      {},
      {
        goals,
        items: [item],
      },
    );
    expect(texts).toContain('Someone');
    expect(texts.join('|')).not.toContain('did:pm:stranger');
  });

  it('does not draw a bot as the owner of a work item', () => {
    const item = { ...items[0], owners: [HEX] };
    const { texts } = draw(itemView, roots({ entity: 'WorkItem', id: item.id }), {}, { goals, items: [item] });
    expect(texts).not.toContain('Hex');
    expect(texts).toContain('No owner');
  });

  it('draws a shared work item with both owners by name', () => {
    const item = { ...items[0], owners: [ALICE, BOB] };
    const { texts } = draw(itemView, roots({ entity: 'WorkItem', id: item.id }), {}, { goals, items: [item] });
    expect(texts).toEqual(expect.arrayContaining(['Alice', 'Bob']));
  });

  it('draws who carries a goal by name, and not a bot', () => {
    const goal = { ...goals[1], assignees: [CAROL, HEX] };
    const { texts } = draw(
      goalView,
      roots({ entity: 'StateOfAffair', id: goal.id }),
      {},
      {
        goals: [goals[0], goal],
        items: [],
      },
    );
    expect(texts).toContain('Carried by');
    expect(texts).toContain('Carol');
    expect(texts).not.toContain('Hex');
  });

  it('draws one work item with its step, link, owner, due date and goal', () => {
    const item = items.find((w) => w.title === 'Link a second device from a QR code')!;
    const { texts, hrefs } = draw(itemView, roots({ entity: 'WorkItem', id: item.id }));
    expect(texts).toContain(item.title);
    expect(texts).toContain(item.description);
    expect(hrefs).toContain('https://github.com/example/app/pull/47');
    expect(texts).toContain('#47');
    expect(texts).toContain('Bob');
    expect(texts).toContain('2026-12-16');
    expect(texts).toContain('Identity works on every device');
    // The five steps as buttons, to move it to any of them.
    for (const step of STEPS) expect(texts).toContain(step);
  });

  it('offers a new goal and a new work item where there is nothing yet, each saying what to do', () => {
    const none = { goals: [], items: [] };
    const goalsPage = draw(goalsView, roots(), {}, none).texts;
    expect(goalsPage).toContain('No goals yet. Add the first one.');
    expect(goalsPage).toContain('New goal');
    expect(draw(backlogView, roots(), {}, none).texts).toEqual(
      expect.arrayContaining(['New work item', 'No work yet. Add the first work item.']),
    );
    const boardPage = draw(boardView, roots(), {}, none).texts;
    expect(boardPage).toContain('No work yet. Add the first work item to the Backlog column.');
    // On the Backlog column, and nowhere else.
    expect(boardPage.filter((text) => text === 'New work item')).toHaveLength(1);
  });

  it('puts the ways to add on a goal, and keeps the New buttons when there is work', () => {
    expect(draw(goalsView, roots()).texts).toEqual(
      expect.arrayContaining(['New goal', 'Add a smaller goal', 'Add work item']),
    );
    expect(draw(backlogView, roots()).texts).toContain('New work item');
    expect(draw(boardView, roots()).texts).toContain('New work item');
  });

  it('makes a goal or a work item under no goal with the plain create op', () => {
    const creates = (view: SchemaNode) => {
      const found: { entity: unknown; hasParent: boolean }[] = [];
      const visit = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (!node || typeof node !== 'object') return;
        const n = node as { $invoke?: string; args?: unknown[] };
        if (n.$invoke === 'record.create') found.push({ entity: n.args?.[0], hasParent: n.args?.length === 3 });
        Object.values(node).forEach(visit);
      };
      visit(view);
      return found;
    };
    expect(creates(goalsView)).toEqual(
      expect.arrayContaining([
        { entity: 'WorkItem', hasParent: true },
        { entity: 'StateOfAffair', hasParent: true },
        { entity: 'StateOfAffair', hasParent: false },
      ]),
    );
    expect(creates(goalsView)).toHaveLength(3);
    for (const view of [backlogView, boardView])
      expect(creates(view)).toEqual([{ entity: 'WorkItem', hasParent: false }]);
  });

  it('draws nothing of a work item when it is handed no record', () => {
    const { texts } = draw(itemView, roots());
    expect(texts).not.toContain('Link a second device from a QR code');
  });

  it('draws one goal: its path, its progress, the work under it and the smaller goals', () => {
    const goal = goals.find((g) => g.title === 'Identity works on every device')!;
    const { texts } = draw(goalView, roots({ entity: 'StateOfAffair', id: goal.id }));
    expect(texts).toContain(goal.title);
    expect(texts).toContain('Launch the open beta');
    expect(texts).toContain('Link a second device from a QR code');
    expect(texts).toContain('Add work item');
    // A leaf goal is not broken down yet, and says so.
    const leafGoal = goals.find((g) => g.title === 'Sign in with a passkey on a new phone');
    if (leafGoal)
      expect(draw(goalView, roots({ entity: 'StateOfAffair', id: leafGoal.id })).texts).toContain(
        'Not broken down yet.',
      );
    // Handed no record it draws none.
    expect(draw(goalView, roots()).texts).not.toContain(goal.title);
  });
});

describe('the owner picker on a work item and a goal', () => {
  /** The picker as the item page and the goal page draw it, found in the view. */
  const pickerIn = (view: unknown, relation: string): SchemaNode | undefined => {
    const found: SchemaNode[] = [];
    const visit = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(visit);
      const n = node as SchemaNode;
      if (n.type === 'DropdownMenu') found.push(n);
      visit(n.children);
      for (const prop of Object.values(n.props ?? {})) visit(prop);
    };
    visit(view);
    return found.find((n) => JSON.stringify(n.props?.onSelect).includes(`"${relation}"`));
  };

  const evaluate = (source: string, scope: Record<string, unknown>) =>
    evaluateExpression(parseExpression(source), {
      root: (name) => ({ bound: name in scope, value: scope[name] }),
      call: (name, args) =>
        listFunctions()
          .find((f) => f.name === name)
          ?.impl(args, { context: {}, stores: {} }),
    });
  const itemsOf = (menu: SchemaNode, record: Record<string, unknown>) =>
    evaluate((menu.props!.items as { $: string }).$, { identity, item: record, goal: record }) as Array<{
      id: string;
      label: string;
      checked: boolean;
    }>;

  it('is on the work item page and on the goal page', () => {
    expect(pickerIn(itemView, 'owners')).toBeDefined();
    expect(pickerIn(goalView, 'assignees')).toBeDefined();
  });

  it('offers each human member once, the viewer as "(you)", no bot, and ticks who has it', () => {
    const menu = pickerIn(itemView, 'owners')!;
    const offered = itemsOf(menu, { id: 'w', owners: [BOB] });
    expect(offered.map((o) => o.label)).toEqual(['Alice (you)', 'Bob', 'Carol']);
    expect(offered.map((o) => o.id)).toEqual([ALICE, BOB, CAROL]);
    expect(offered.filter((o) => o.checked).map((o) => o.id)).toEqual([BOB]);
    expect(JSON.stringify(offered)).not.toContain(HEX);
  });

  it('keeps a person who has left the space in the menu while they hold the item, so they can be taken off', () => {
    const offered = itemsOf(pickerIn(itemView, 'owners')!, { id: 'w', owners: ['did:pm:left', HEX] });
    const gone = offered.find((o) => o.id === 'did:pm:left');
    expect(gone).toMatchObject({ label: 'Someone', checked: true });
    expect(offered.find((o) => o.id === HEX)).toBeUndefined();
  });

  it('writes the whole DID list: pressing an unticked member adds them, a ticked one takes them off', () => {
    for (const [view, relation, scope] of [
      [itemView, 'owners', 'item'],
      [goalView, 'assignees', 'goal'],
    ] as const) {
      const menu = pickerIn(view, relation)!;
      const action = menu.props!.onSelect as { $invoke: string; args: unknown[] };
      const [entity, id, fields] = action.args as [string, { $: string }, Record<string, { $: string }>];
      expect(action.$invoke).toBe('record.update');
      expect(entity).toBe(relation === 'owners' ? 'WorkItem' : 'StateOfAffair');
      expect(evaluate(id.$, { [scope]: { id: 'r1' } })).toBe('r1');
      const next = (held: string[], arg: { id: string; checked: boolean }) =>
        evaluate(fields[relation].$, { [scope]: { id: 'r1', [relation]: held }, arg });
      expect(next([ALICE], { id: BOB, checked: false })).toEqual([ALICE, BOB]);
      expect(next([ALICE, BOB], { id: ALICE, checked: true })).toEqual([BOB]);
      expect(next([BOB], { id: BOB, checked: false })).toEqual([BOB]);
    }
  });
});
