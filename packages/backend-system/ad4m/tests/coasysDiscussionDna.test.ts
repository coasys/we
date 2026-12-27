/**
 * The Coasys bundle's conversation DNA against coasys/social-dna `discussion/v1`, whose files are
 * copied under `fixtures/discussion-v1/`. Each record type is compiled to SHACL as installing it
 * compiles it, and each workflow lowered to the flow the executor is given.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { Literal } from '@coasys/ad4m';
import { describe, expect, it } from 'vitest';

import { compileManifest } from '../src/manifestCompiler';
import { toShaclFlow } from '../src/workflowPort';

/** The parts of the bundle this test reads. */
interface Bundle {
  id: string;
  recordTypes?: { name: string; manifest: Parameters<typeof compileManifest>[0] }[];
  workflows?: Parameters<typeof toShaclFlow>[0][];
  starters?: {
    settings?: { extractionTargets?: string[] };
    records?: { entity: string; fields: { name?: string; appliesTo?: string[] } }[];
  }[];
}

const bundle = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../../bundles/coasys.bundle.json'), 'utf8'),
) as Bundle;

const dna = <T>(file: string): T =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/discussion-v1', file), 'utf8')) as T;

interface DnaProperty {
  path: string;
  name: string;
  datatype?: string;
  min_count: number;
  max_count?: number;
  writable: boolean;
  interpretation_hint: string;
  identity?: boolean;
  target_class_name?: string;
  relation_kind?: string;
  node_kind?: string;
}

interface DnaShape {
  target_class: string;
  interpretation_hint: string;
  properties: DnaProperty[];
}

const CLASSES = ['AgendaItem', 'DiscussionTopic', 'Position', 'Question', 'ActionItem'];

type Compiled = ReturnType<typeof compileManifest>[string];

/** Every record type of the bundle compiled in its order, a later one resolving an earlier one. */
function compileBundle(): Record<string, Compiled> {
  const classes: Record<string, Compiled> = {};
  for (const type of bundle.recordTypes ?? []) {
    Object.assign(
      classes,
      compileManifest(type.manifest, {
        moduleId: `shape/bundle/${bundle.id}/${type.name}`,
        resolveExternal: (name) => classes[name],
      }),
    );
  }
  return classes;
}

const shapeOf = (cls: Compiled) =>
  (cls as unknown as { generateSHACL: () => { shape: import('@coasys/ad4m').SHACLShape } }).generateSHACL().shape;

describe('the Coasys bundle carries the Discussion DNA', () => {
  const classes = compileBundle();

  it('has each of its classes', () => {
    expect((bundle.recordTypes ?? []).map((type) => type.name).sort()).toEqual([...CLASSES].sort());
  });

  /** Fields the bundle adds to a class of the DNA, by predicate: a due date on an action item. */
  const EXTENSIONS: Record<string, string[]> = { ActionItem: ['delivery://due_date'] };

  it.each(CLASSES)('%s matches its social-dna shape', (name) => {
    const expected = dna<DnaShape>(`${name}.json`);
    const shape = shapeOf(classes[name]);

    expect(shape.targetClass).toBe(expected.target_class);
    expect(shape.interpretationHint).toBe(expected.interpretation_hint);

    const byName = <T extends { name?: string }>(rows: T[]) =>
      [...rows].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
    // What the bundle adds on top of the DNA is compared without: WE's own links (a reply, a thread)
    // and the fields named in EXTENSIONS. Anything else that differs is drift.
    const theDna = shape.properties.filter(
      (p) => !p.path?.startsWith('we://') && !(EXTENSIONS[name] ?? []).includes(p.path ?? ''),
    );
    const actual = byName(theDna).map((p) => ({
      name: p.name,
      path: p.path,
      datatype: p.datatype,
      minCount: p.minCount ?? 0,
      maxCount: p.maxCount,
      // The SDK writes no writable flag on a relation, and names its target by the target's shape.
      writable: p.relationKind ? true : p.writable,
      identity: p.identity ?? false,
      hint: p.interpretationHint,
      relation: p.relationKind,
      target: p.class,
      nodeKind: p.nodeKind,
    }));
    expect(actual).toEqual(
      byName(expected.properties).map((p) => ({
        name: p.name,
        path: p.path,
        datatype: p.datatype,
        minCount: p.min_count,
        maxCount: p.max_count,
        writable: p.writable,
        identity: p.identity ?? false,
        hint: p.interpretation_hint,
        relation: p.relation_kind,
        target: p.target_class_name && `conv://${p.target_class_name}Shape`,
        nodeKind: p.node_kind,
      })),
    );
  });
});

interface DnaLink {
  source: string;
  predicate: string;
  target: string;
}

/** What `flows.json` says of one flow, in the terms WE's workflows use. */
function dnaFlow(name: string) {
  const links = dna<DnaLink[]>('flows.json');
  const read = (target: string) => String(Literal.fromUrl(target).get());
  const of = (source: string, predicate: string) =>
    links.filter((l) => l.source === source && l.predicate === predicate).map((l) => l.target);
  const flow = links.find((l) => l.predicate === 'ad4m://flowName' && read(l.target) === name)!.source;
  const states = of(flow, 'ad4m://hasState').map((state) => ({
    name: read(of(state, 'ad4m://stateName')[0]),
    hint: read(of(state, 'ad4m://interpretationHint')[0]),
  }));
  const stateName = (uri: string) => read(of(uri, 'ad4m://stateName')[0]);
  return {
    hint: read(of(flow, 'ad4m://interpretationHint')[0]),
    entities: JSON.parse(read(of(flow, 'ad4m://inputTypes')[0])) as string[],
    states,
    transitions: of(flow, 'ad4m://hasTransition').map((t) => ({
      name: read(of(t, 'ad4m://actionName')[0]),
      from: stateName(of(t, 'ad4m://fromState')[0]),
      to: stateName(of(t, 'ad4m://toState')[0]),
    })),
  };
}

describe('the Coasys bundle’s workflows are the Discussion DNA’s flows', () => {
  const sorted = <T>(rows: T[]) => [...rows].map((row) => JSON.stringify(row)).sort();

  it('carries both', () => {
    expect((bundle.workflows ?? []).map((w) => w.name).sort()).toEqual(['ConversationTopic', 'Delivery']);
  });

  it.each(['ConversationTopic', 'Delivery'])('%s has its states, moves and hints', (name) => {
    const expected = dnaFlow(name);
    const workflow = bundle.workflows!.find((w) => w.name === name)!;

    expect(workflow.hint).toBe(expected.hint);
    expect(workflow.entities).toEqual(expected.entities);
    // In the order the DNA lists them. Its state values are not compared: a WE workflow has none, and
    // numbers its states by this order, which keeps `parked` off the main line.
    expect(workflow.states.map(({ name: state, hint }) => ({ name: state, hint }))).toEqual(
      expected.states.map(({ name: state, hint }) => ({ name: state, hint })),
    );
    expect(sorted(workflow.transitions.map((t) => ({ name: t.name, from: t.from, to: t.to })))).toEqual(
      sorted(expected.transitions),
    );
    // No guards in the DNA: nothing beyond one ask moves a record.
    const flow = toShaclFlow(workflow);
    expect(flow.states.filter((s) => s.consensusRule || s.requires?.length)).toEqual([]);
  });
});

describe('a new Coasys space reads calls into the Discussion DNA', () => {
  const [starter] = bundle.starters ?? [];
  const targets = starter?.settings?.extractionTargets ?? [];

  it('targets events, connections and every class of the DNA, and no TaskBlock', () => {
    expect([...targets].sort()).toEqual([...CLASSES, 'EventBlock', 'Relationship'].sort());
  });

  // An action item from a call can be assigned and reviewed, as a hand-made task can.
  it.each(['Assigned', 'Reviewing'])('the %s involvement applies to tasks and action items', (name) => {
    const involvement = starter?.records?.find((r) => r.entity === 'InvolvementType' && r.fields.name === name);
    expect(involvement?.fields.appliesTo).toEqual(['TaskBlock', 'ActionItem']);
  });
});
