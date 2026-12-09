import { readFileSync } from 'node:fs';

/**
 * Topics: questions about the spec family as a whole, rather than about one spec, each a document the
 * map opens in its panel from a button above it. A topic names the cards it is about, and pressing it
 * keeps those cards whole and fades the rest, as pressing a card keeps its neighbours.
 *
 * Each document is a markdown file in `topics/`, its first line the title (`# …`). The panel shows its
 * prose as markdown and each fenced block of code in the same viewer as a card's examples. A paragraph
 * or list item is one line in the file: the markdown is read with every line break kept.
 */

/** A run of prose, or one fenced block of code. */
export type TopicBlock = { kind: 'text'; markdown: string } | { kind: 'code'; language: string; code: string };

export interface Topic {
  /** Unlike any card's or line's key, so one selection names either. */
  key: string;
  /** The button's label, short. */
  label: string;
  /** A Phosphor name. */
  icon: string;
  /** The cards it is about, by key. */
  about: string[];
  /** The document's own title, from its first line. */
  title: string;
  blocks: TopicBlock[];
}

/** A document's title and blocks: prose between fences as markdown, each fence as code. */
export function readTopic(source: string): { title: string; blocks: TopicBlock[] } {
  const [first, ...rest] = source.trim().split('\n');
  if (!first?.startsWith('# ')) throw new Error(`a topic starts with its title, not "${first}"`);
  const blocks: TopicBlock[] = [];
  let prose: string[] = [];
  let code: string[] | null = null;
  let language = '';
  const flush = () => {
    const markdown = prose.join('\n').trim();
    if (markdown) blocks.push({ kind: 'text', markdown });
    prose = [];
  };
  for (const line of rest) {
    if (line.startsWith('```')) {
      if (code === null) {
        flush();
        code = [];
        language = line.slice(3).trim();
      } else {
        blocks.push({ kind: 'code', language, code: code.join('\n') });
        code = null;
      }
    } else if (code !== null) code.push(line);
    else prose.push(line);
  }
  if (code !== null) throw new Error('a fence in a topic is never closed');
  flush();
  return { title: first.slice(2).trim(), blocks };
}

const topic = (file: string, rest: Omit<Topic, 'title' | 'blocks'>): Topic => ({
  ...rest,
  ...readTopic(readFileSync(new URL(`./topics/${file}`, import.meta.url), 'utf-8')),
});

export const TOPICS: Topic[] = [
  topic('json-syntax.md', {
    key: 'topic:json-syntax',
    label: 'Why JSON',
    icon: 'brackets-curly',
    about: ['p:records', 'p:query', 'p:operations', 'p:policy', 'p:authorship', 'p:workflows', 'p:bridges'],
  }),
  /*
    The waist and the connectors: the core and Bridges, each side's binding of the core, and the two
    plug points a connector is loaded through.
  */
  topic('both-paths.md', {
    key: 'topic:both-paths',
    label: 'Why neutral',
    icon: 'hourglass',
    about: [
      'p:records',
      'p:query',
      'p:bridges',
      'p:we:manifest',
      'p:we:query',
      'p:we:backend',
      'p:coasys:07',
      'p:ad4m:model-query',
      'p:ad4m:languages',
    ],
  }),
];
