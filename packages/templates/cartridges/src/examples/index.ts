/**
 * The examples WE ships: whole designs, each a cartridge with the labels, note and parts that make it
 * an example. Written out under `bundles/examples/` by the bundle script; read by the app on demand.
 */
import { bundleFormatVersionFor, EXAMPLE_FORMAT, type ExampleEntry, summariseExample } from '@we/schema-shared';

import { type AssetFile, takeOutAssets } from '../assetFiles.ts';
import { toBundle } from '../cartridge.ts';
import { arkhive } from './arkhive/index.ts';
import { everyday } from './everyday/index.ts';
import type { Example } from './example.ts';
import { fieldNotes } from './field-notes/index.ts';
import { hollyhock } from './hollyhock/index.ts';
import { larch } from './larch/index.ts';
import { sharedGround } from './shared-ground/index.ts';
import { slackwater } from './slackwater/index.ts';

export type { Example, ExampleLabels } from './example.ts';

export const examples: Example[] = [everyday, fieldNotes, sharedGround, hollyhock, arkhive, slackwater, larch];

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

/**
 * An example as its file is written: {@link toExampleEntry} with its larger files taken out, into
 * `files` (see `assetFiles.ts`). The bundle lists its own files, so it reads as a bundle alone; the
 * entry lists the ones its parts and sample refer to.
 */
export function toExampleFile(example: Example, files: Map<string, AssetFile> = new Map()): ExampleEntry {
  const { bundle, parts, sample, contents, ...rest } = toExampleEntry(example);
  const fromBundle = takeOutAssets(bundle, files);
  const fromRest = takeOutAssets({ parts, sample }, files);
  const withAssets = Object.keys(fromBundle.assets).length
    ? { ...fromBundle.value, assets: fromBundle.assets }
    : fromBundle.value;
  return {
    ...rest,
    parts: fromRest.value.parts,
    bundle: { ...withAssets, formatVersion: bundleFormatVersionFor(withAssets) },
    sample: fromRest.value.sample,
    ...(Object.keys(fromRest.assets).length ? { assets: fromRest.assets } : {}),
    contents,
  };
}

export const exampleFileName = (id: string) => `${id}.example.json`;
