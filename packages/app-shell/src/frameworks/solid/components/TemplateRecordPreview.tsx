/**
 * A kept or shared template, part or view drawn small on its card, from the record's own schema file.
 *
 * A part is drawn with the example rows kept with it (`meta.sample`), standing in for the queries
 * that would read them where it is put: the marketplace and the library are not in any space, and a
 * card of a post list with no posts in it shows nothing of what was kept. Anything else is drawn as
 * it is, reading what it would read where the card is.
 */
import type { SamplePerson } from '@shared/sampleBag';
import { onlySamples, partWithSamples } from '@we/agent-tools';
import { decodeTemplateFile } from '@we/entities';
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { createMemo, Show } from 'solid-js';

import { TemplatePreview } from './TemplatePreview';

export interface TemplateRecordPreviewProps {
  /** The record's `schema` field: the template file as stored, or already read. */
  schema: unknown;
  /** The tallest the drawing may be, in pixels. */
  maxHeight?: number;
  /** How wide it is laid out before it is scaled. 0: as wide as the room it is given. */
  layoutWidth?: number;
  /** Cut to what is drawn, rather than showing the page's empty side. */
  fitContent?: boolean;
  /** Let a part that only draws be hovered and scrolled. One that does anything stays a picture. */
  interactive?: boolean;
  /**
   * Read nothing from the space on screen: a query with no example rows answers with none. For a part
   * from the library, whose records the space may have no model for, and would be refused out loud.
   */
  samplesOnly?: boolean;
  /** Said in place of a drawing that shows nothing. */
  empty?: string;
  /** Who its example rows are by and about: see `TemplatePreview`'s `people`. */
  people?: readonly SamplePerson[];
  /** The space it is drawn as being in, by name. */
  space?: string;
}

export function TemplateRecordPreview(props: TemplateRecordPreviewProps) {
  const template = createMemo<SchemaNode | undefined>(() => {
    const read =
      props.schema && typeof props.schema === 'object' && 'type' in props.schema
        ? (props.schema as TemplateSchema)
        : decodeTemplateFile<TemplateSchema>(props.schema);
    if (!read) return undefined;
    const drawn = read.meta?.role === 'part' ? partWithSamples(read) : read;
    return props.samplesOnly ? onlySamples(drawn) : drawn;
  });
  return (
    <Show when={template()}>
      {(drawn) => (
        <TemplatePreview
          template={drawn()}
          maxHeight={props.maxHeight ?? 160}
          layoutWidth={props.layoutWidth}
          fitContent={props.fitContent}
          interactive={props.interactive}
          empty={props.empty}
          people={props.people}
          space={props.space}
        />
      )}
    </Show>
  );
}

export default TemplateRecordPreview;
