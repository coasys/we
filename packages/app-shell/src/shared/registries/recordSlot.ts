/**
 * The record page as a view slot.
 *
 * The host mounts a page for one record beside a space template's views (`RECORD_ROUTE_PATH`). What it
 * draws by default is decided in rungs — the template's own map, a view that says it draws the type,
 * the generic page (see `recordViews.ts` in the schema system). Made a slot, a reader can choose
 * another view that draws the record shown (`?view-record=<view id>`), and a community can make one
 * the default for a type of record (`Space.slotViews['record:<Entity>[:<kind>]']`), with no template
 * involved: every space template gets it, as every one gets the page.
 */
import type { SchemaNode } from '@we/schema-shared';
import { VIEW_SLOT } from '@we/schema-shared';

/** The slot's id: the address parameter is `view-record`, a community choice `record:<Entity>`. */
export const RECORD_SLOT = 'record';

/** The record the page is for: the entity in the path, the id and the kind in the query. */
export const RECORD_SUBJECT =
  "{ type: 'record', entity: last(navigation.segments), id: navigation.params.id, kind: navigation.params.kind }";

/** The page's body as a slot whose default is `body`. */
export function recordSlot(body: SchemaNode): SchemaNode {
  return {
    type: VIEW_SLOT,
    props: {
      id: RECORD_SLOT,
      label: 'Record page',
      accepts: { subject: 'record' },
      subject: { $: RECORD_SUBJECT },
      default: body,
    },
  };
}
