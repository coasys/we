/**
 * GENERATED from src/manifest/Signal.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Ad4mModel, Flag, Model, Property } from '@coasys/ad4m';

@Model({ name: 'Signal', namespace: 'we://' })
export class Signal extends Ad4mModel {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://Signal' })
  flag: string = '';

  @Property({ through: 'we://signal_type_id' })
  signalTypeId: string = '';

  @Property({ through: 'we://value', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  value: number = 0;
}
