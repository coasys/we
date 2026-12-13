/**
 * The examples WE ships: whole designs, each a cartridge with the labels, note and parts that make it
 * an example. Written out under `bundles/examples/` by the bundle script; read by the app on demand.
 */
import { EXAMPLE_FORMAT, type ExampleEntry, summariseExample } from '@we/schema-shared';

import { toBundle } from '../cartridge.ts';
import type { Example } from './example.ts';
import { fieldNotes } from './field-notes/index.ts';
import { hollyhock } from './hollyhock/index.ts';
import { sharedGround } from './shared-ground/index.ts';

export type { Example, ExampleLabels } from './example.ts';

export const examples: Example[] = [fieldNotes, sharedGround, hollyhock];

/** An example as the catalog holds it. */
export function toExampleEntry(example: Example): ExampleEntry {
  const { cartridge } = example;
  const entry = {
    format: EXAMPLE_FORMAT,
    id: cartridge.id,
    name: cartridge.name,
    description: cartridge.description,
    icon: cartridge.spaceTemplate.meta?.icon ?? 'layout',
    labels: example.labels,
    note: example.note,
    ...(example.credit ? { credit: example.credit } : {}),
    parts: example.parts,
    bundle: toBundle(cartridge),
    sample: {
      route: cartridge.sample.route,
      agents: cartridge.sample.agents as unknown as Array<Record<string, unknown>>,
      records: cartridge.sample.records as unknown as Array<Record<string, unknown>>,
    },
  };
  return { ...entry, contents: summariseExample(entry).contents };
}

export const exampleFileName = (id: string) => `${id}.example.json`;
