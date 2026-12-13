/**
 * A Blank slate space in memory, as the persona eval runs the assistant in it: the space, its own
 * copy of the Blank slate template, and the host the assistant's tools write through — defining a
 * kind of record by the wizard's own rules, and Template and Theme records read and written as the
 * app reads and writes them.
 *
 * Shared by the eval and its CI test, so the test's "an untouched space fails every check" is about
 * the same space the eval starts from.
 */
import type { RecordHost } from '@we/agent-tools';
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { validateManifest } from '@we/backend-shared';
import { registerCoreBlocks } from '@we/block-shared';
import {
  asFileField,
  type DatasetProxy,
  decodeTemplateFile,
  encodeTemplateFile,
  getEntity,
  getRegisteredEntityNames,
} from '@we/entities';
import { blankSlateTemplate } from '@we/template-default';

import { draftFromDefinition, draftToManifest } from '../../src/shared/shapes/shapeDraft';
import type { SpaceSnapshot } from './personas';

type Row = Record<string, unknown> & { id: string };
type Model = {
  create(d: unknown, data: Record<string, unknown>): Promise<Row>;
  update(d: unknown, id: string, data: Record<string, unknown>): Promise<unknown>;
  findOne(d: unknown, q: Record<string, unknown>): Promise<Row | null>;
  findAll(d: unknown, q?: Record<string, unknown>): Promise<Row[]>;
};
const model = (name: string) => getEntity(name) as unknown as Model;

export const ME = 'did:eval:person';

let registered = false;

export interface EvalSpace {
  dataset: DatasetProxy;
  templateRecordId: string;
  /** The space's own kinds of record, as `define_model` made them. */
  models: string[];
  defineModel: (definition: Parameters<typeof draftFromDefinition>[0]) => Promise<string>;
  records: RecordHost;
  /** The person's library: their root dataset, where kept parts and things go. */
  library: DatasetProxy;
  snapshot: (turn: { tools: string[]; reply: string }) => Promise<SpaceSnapshot>;
}

export async function blankSlateSpace(name = 'New space'): Promise<EvalSpace> {
  if (!registered) {
    registerCoreBlocks();
    registered = true;
  }
  const ports = createInMemoryBackendPorts(
    { selfId: () => ME },
    {
      agent: { id: ME, unlocked: true },
      datasets: [
        { id: 'space', name },
        { id: 'root', name: 'we-root' },
      ],
    },
  );
  const dataset = (await ports.lifecycle.get('space'))!.handle as DatasetProxy;
  const library = (await ports.lifecycle.get('root'))!.handle as DatasetProxy;
  const root = await model('CollectionBlock').create(dataset, { kind: 'channel', mode: 'feed' });
  await model('Space').create(dataset, { name, root: root.id });

  // The space's own copy, as the Blank slate starter writes it.
  const copy = { ...structuredClone(blankSlateTemplate), id: 'blank-slate-eval' };
  const template = await model('Template').create(dataset, {
    name: copy.meta.name,
    description: copy.meta.description,
    icon: copy.meta.icon,
    origin: 'starter',
    slug: copy.id,
    version: 1,
    schema: asFileField(encodeTemplateFile(copy)),
  });

  const models: string[] = [];
  const defineModel: EvalSpace['defineModel'] = async (definition) => {
    const lowered = draftToManifest(draftFromDefinition(definition), crypto.randomUUID());
    if (!lowered.ok) throw new Error(lowered.errors.join(' '));
    const gate = validateManifest(lowered.manifest, { externalEntities: getRegisteredEntityNames() });
    if (!gate.valid) throw new Error(gate.errors.map((e) => e.message).join(' '));
    ports.schemas.declareInDataset(dataset, gate.manifest, { moduleId: 'shape' });
    const declared = Object.keys(gate.manifest.entities)[0];
    models.push(declared);
    return declared;
  };

  const records: RecordHost = {
    async read(entity, id) {
      const row = await model(entity).findOne(dataset, { where: { id } });
      return row ? { id, className: entity, properties: row } : undefined;
    },
    async write(entity, id, properties) {
      await model(entity).update(dataset, id, properties);
    },
    async create(entity, place, properties) {
      return (await model(entity).create(place === 'library' ? library : dataset, properties)).id;
    },
  };

  async function snapshot(turn: { tools: string[]; reply: string }): Promise<SpaceSnapshot> {
    const counts: Record<string, number> = {};
    for (const entity of getRegisteredEntityNames()) {
      const Model = getEntity(entity) as unknown as Partial<Model> | undefined;
      if (!Model?.findAll) continue;
      const rows = await Model.findAll(dataset).catch(() => [] as Row[]);
      const kept = entity === 'CollectionBlock' ? rows.filter((r) => r.kind !== 'assistant') : rows;
      if (kept.length) counts[entity] = kept.length;
    }
    const stored = await model('Template').findOne(dataset, { where: { id: template.id } });
    const themes = await model('Theme').findAll(dataset);
    return {
      models: [...models],
      counts,
      template: stored ? JSON.stringify(decodeTemplateFile(stored.schema as never)) : '',
      templateVersion: Number(stored?.version) || 1,
      themes: themes.length,
      tools: turn.tools,
      reply: turn.reply,
    };
  }

  return { dataset, templateRecordId: template.id, models, defineModel, records, library, snapshot };
}
