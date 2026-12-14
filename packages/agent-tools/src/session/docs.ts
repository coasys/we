/**
 * get_documentation — read a documentation topic: how templates are written (`template`, and the
 * topics it lists), how a look is set (`theme`).
 *
 * The template and theme tools carry their documentation (`RecordToolset.docs`) and tell the model
 * to read it before a first edit. A conversation that offers those tools without this one leaves
 * that instruction with no way to follow it, and the model goes looking for the documentation in
 * the template itself. The editor's chat has its own copy of this tool (`DOCS_TOOL`); this is the
 * one for a conversation WE runs.
 */
import type { SessionToolset } from '../core/conversation';
import type { RecordToolset } from '../core/toolset';
import { DOCS_TOOL } from '../records/template/templateRequest';

export function createDocsToolset(sources: RecordToolset[]): SessionToolset {
  const withDocs = sources.flatMap((source) => (source.docs ? [source.docs] : []));
  return {
    tools: [
      {
        name: DOCS_TOOL,
        description:
          'Read a documentation topic by its path. `template` is how a layout is written and lists the other ' +
          'topics, such as `template/core/expressions` or `template/components/we-button`; `theme` is every ' +
          'setting a look has. Read `template` before a first change to a layout.',
        parameters: { type: 'object', properties: { topic: { type: 'string' } }, required: ['topic'] },
        writes: false,
      },
    ],
    async call(_name, args) {
      const topic = typeof args.topic === 'string' ? args.topic.trim() : '';
      for (const docs of withDocs) {
        const text = await docs.read(topic);
        if (text) return { text };
      }
      return { text: `Error: No topic "${topic}". The \`template\` topic lists them all.` };
    },
  };
}
