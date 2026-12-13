/**
 * A kept or shared template, part or view drawn small on its card, from the record's own schema file.
 *
 * A part is drawn with the example rows kept with it (`meta.sample`), standing in for the queries
 * that would read them where it is put: the marketplace and the library are not in any space, and a
 * card of a post list with no posts in it shows nothing of what was kept. Anything else is drawn as
 * it is, reading what it would read where the card is.
 */
import { partWithSamples } from '@we/agent-tools';
import { decodeTemplateFile } from '@we/entities';
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { createMemo, Show } from 'solid-js';

import { TemplatePreview } from './TemplatePreview';

export interface TemplateRecordPreviewProps {
  /** The record's `schema` field: the template file as stored, or already read. */
  schema: unknown;
  /** The tallest the drawing may be, in pixels. */
  maxHeight?: number;
}

export function TemplateRecordPreview(props: TemplateRecordPreviewProps) {
  const template = createMemo<SchemaNode | undefined>(() => {
    const read =
      props.schema && typeof props.schema === 'object' && 'type' in props.schema
        ? (props.schema as TemplateSchema)
        : decodeTemplateFile<TemplateSchema>(props.schema);
    if (!read) return undefined;
    return read.meta?.role === 'part' ? partWithSamples(read) : read;
  });
  return (
    <Show when={template()}>
      {(drawn) => <TemplatePreview template={drawn()} maxHeight={props.maxHeight ?? 160} />}
    </Show>
  );
}

export default TemplateRecordPreview;
