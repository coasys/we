/**
 * Placeholder text in empty text containers: "Type or press '/' for commands…" in a paragraph, the
 * block's kind elsewhere. Pure decorations — the stylesheet draws `data-placeholder` through a
 * pseudo-element, dimmed unless the block is hovered or holds the caret.
 */
import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

import { focusedBlock, indexBlocks } from '../blockIndex';

function placeholderFor(name: string, attrs: Record<string, unknown>, paragraph?: string): string {
  switch (name) {
    case 'paragraph':
      return paragraph ?? "Type or press '/' for commands...";
    case 'list_item':
      return attrs.listType === 'check' ? 'To do' : 'List item';
    case 'blockquote':
      return 'Quote';
    case 'heading':
      // The schema defaults the level to 1.
      return `Heading ${typeof attrs.headingLevel === 'number' ? attrs.headingLevel : 1}`;
    default:
      return '';
  }
}

/**
 * `paragraph` replaces what an empty paragraph says — a one-line composer has no `/` menu to offer.
 * `lead` is what a composer with nothing in it says in its one paragraph — "Share something…" — so
 * an untouched composer reads as a field asking for something; once there is more than that one
 * empty paragraph, each empty one says what it usually does.
 */
export function placeholdersPlugin(paragraph?: string, lead?: string): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const focused = focusedBlock(state);
        const decorations: Decoration[] = [];
        const untouched = !!lead && state.doc.childCount === 1 && state.doc.firstChild?.type.name === 'paragraph';
        for (const { pos, node } of indexBlocks(state.doc)) {
          if (!node.type.isTextblock || node.content.size > 0) continue;
          const text = untouched ? lead : placeholderFor(node.type.name, node.attrs, paragraph);
          if (!text) continue;
          const isFocused = focused?.pos === pos;
          decorations.push(
            Decoration.node(pos, pos + node.nodeSize, {
              class: `we-block-placeholder-empty${isFocused ? ' we-block-placeholder-focused' : ''}${untouched ? ' we-block-placeholder-lead' : ''}`,
              'data-placeholder': text,
            }),
          );
        }
        return DecorationSet.create(state.doc, decorations);
      },
    },
  });
}
