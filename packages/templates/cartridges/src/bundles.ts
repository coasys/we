import type { Bundle } from '@we/schema-shared';

import { toBundle } from './cartridge.ts';
import { coasys } from './coasys/index.ts';
import { coasysCore } from './coasys-core/index.ts';
import { coasysNext } from './coasys-next/index.ts';
import { fieldGuide } from './field-guide/index.ts';
import { projectManagementBundle } from './project-management/index.ts';
import { toolLibrary } from './tool-library/index.ts';

/** Every cartridge, and the project-management bundle, as the bundle checked in under `bundles/`. */
export const cartridgeBundles = (): Bundle[] => [
  toBundle(fieldGuide),
  toBundle(toolLibrary),
  toBundle(coasys),
  toBundle(coasysNext),
  toBundle(coasysCore),
  projectManagementBundle(),
];

/** What a bundle's file is called — `<id>.bundle.json`, the name a seed's `bundles` entry resolves to. */
export const bundleFileName = (id: string): string => `${id}.bundle.json`;
