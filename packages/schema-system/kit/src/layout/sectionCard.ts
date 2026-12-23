import type { SchemaNode } from '@we/schema-shared';

export interface SectionCardOptions {
  /** Text, or an expression for it (`{ $: … }`). */
  title: string | { $: string };
  /** The line under the title saying what the section is for. */
  description?: string | { $: string };
  /** Shown at the right of the title row — a spinner, a count, an action. */
  aside?: SchemaNode;
  children: SchemaNode[];
}

/**
 * A titled block of settings or facts, on a card.
 *
 * The unit both the About and Settings routes are built from, six times over between them, with the
 * title/description pair hand-written each time. The `aside` slot exists because one of those six
 * needed a saving spinner beside the title and had to restructure the header to get one.
 */
export function sectionCard(opts: SectionCardOptions): SchemaNode {
  const heading: SchemaNode = {
    type: 'Column',
    // Beside an aside, the heading keeps a readable measure: the aside drops below it rather than squeeze it.
    props: { gap: '100', ...(opts.aside ? { flex: '1 1 240px' } : {}) },
    children: [
      { type: 'we-text', props: { variant: 'heading-md' }, children: [opts.title] },
      ...(opts.description ? [{ type: 'we-text', children: [opts.description] } as SchemaNode] : []),
    ],
  };

  return {
    type: 'Card',
    props: { bg: 'surface', border: '1px solid border' },
    children: [
      opts.aside
        ? {
            type: 'Row',
            props: { ax: 'between', ay: 'center', gap: '300', wrap: true },
            children: [heading, opts.aside],
          }
        : heading,
      ...opts.children,
    ],
  };
}
