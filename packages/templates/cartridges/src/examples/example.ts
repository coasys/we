/**
 * An example: a whole design to learn from, borrow from, or start a space with.
 *
 * Its body is a cartridge — space template, views, themes, the kinds of record it is about and
 * sample content — so it installs the way any app does. What makes it an example is what sits
 * beside that: the labels a person (or the assistant) finds it by, a note on what makes the design
 * work, and the parts of it worth taking on their own.
 *
 * Examples are a catalog, not a seed: nothing here joins the built-in registries, so no picker
 * offers every example as a template. They are read on demand, from the library's Examples source
 * and the assistant's `find_examples`.
 */
import type { ExampleLabels, TemplateSchema } from '@we/schema-shared';

import type { Cartridge } from '../cartridge.ts';

/** What an example is found by: see `ExampleLabels` in @we/schema-shared. */
export type { ExampleLabels };

export interface Example {
  cartridge: Cartridge;
  labels: ExampleLabels;
  /** A few sentences on what makes the design work, for a person deciding and a model adapting it. */
  note: string;
  /** Where the design came from, when it is studied from somebody's work, and on what terms. */
  credit?: string;
  /**
   * Pieces worth taking alone (`meta.role: 'part'`), each with the example rows it is drawn
   * against (`meta.sample`) and the kinds it reads (`meta.recordTypes`).
   */
  parts: Array<TemplateSchema & { id: string }>;
}
