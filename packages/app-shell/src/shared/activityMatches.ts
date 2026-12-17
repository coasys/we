/**
 * What in a space somebody should hear about: an answer to something they wrote, a message naming
 * them, somebody coming to an event they started, people reacting to something they wrote.
 *
 * Nothing here is a record, and nobody writes one to anybody else. Each is worked out from what the
 * space already holds, so it costs the space nothing and goes when what it was about goes. What counts
 * is here, as data in and data out; when to look is `stores/ActivityStore.ts`'s. They are apart so that a
 * backend able to watch a space itself can one day do the looking: the same find has the same id
 * whoever makes it.
 */
import { isoOf } from './interpretation/callExport';
import { relationId } from './spaceSync';

export type ActivityKind = 'reply' | 'mention' | 'going' | 'maybe' | 'reaction';

/** One thing to hear about, in one space. */
export interface ActivityMatch {
  /** The record that is it: the reply, the message, the answer to the event. */
  id: string;
  kind: ActivityKind;
  /** Who did it. */
  author: string;
  /** When, as ISO-8601 UTC. */
  at: string;
  /** What they said; '' for an answer to an event. */
  text: string;
  /** What it was about, in a few words: the event, or how the thing answered begins. '' for a mention. */
  about: string;
  /** The record to open for it: what the conversation is about, the event, or the message naming them. */
  opens: string;
  /** What kind of record that is, where the rows read say so. */
  opensKind?: string;
  /**
   * For reactions, which are one find per thing reacted to however many people did: how many people
   * besides `author`, the latest, reacted to it.
   */
  others?: number;
}

/** What a space's rows are judged on: the newest of it, the person's own, and who said they would come. */
export interface ActivityRows {
  /** The newest posts, messages and replies, whoever wrote them. */
  recent: readonly Record<string, unknown>[];
  /** The newest things the person wrote, each with the reactions on it (`signals`) where they were asked for. */
  mine: readonly Record<string, unknown>[];
  /** The newest answers to events. */
  rsvps: readonly Record<string, unknown>[];
}

/** A field as text; '' for anything else. */
const said = (value: unknown): string => (typeof value === 'string' ? value : '');

const idsIn = (value: unknown): string[] =>
  (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]).map(relationId).filter(Boolean);

/** A record in a few words: its title, or the first words of it. */
function named(row: Record<string, unknown>): string {
  if (typeof row.title === 'string' && row.title.trim()) return row.title.trim();
  const words = said(row.textContent).split(/\s+/).filter(Boolean);
  return words.length > 8 ? `${words.slice(0, 8).join(' ')}…` : words.join(' ');
}

/** The finds in a space for whoever goes by `ownDids`, newest first, each record once. */
export function activityMatches({ recent, mine, rsvps }: ActivityRows, ownDids: readonly string[]): ActivityMatch[] {
  const me = new Set(ownDids);
  const wrote = new Map(mine.map((row) => [String(row.id), row]));
  const found: ActivityMatch[] = [];
  for (const row of recent) {
    const author = said(row.author);
    if (!author || me.has(author)) continue;
    const answered = idsIn(row.respondsTo)
      .map((id) => wrote.get(id))
      .find(Boolean);
    const names = idsIn(row.mentions).some((did) => me.has(did));
    // An answer that also names them is an answer: one thing happened.
    if (!answered && !names) continue;
    found.push({
      id: String(row.id),
      kind: answered ? 'reply' : 'mention',
      author,
      at: isoOf(row.createdAt),
      text: said(row.textContent),
      about: answered ? named(answered) : '',
      // An answer deep in a thread opens the thread: an answer has no page that says what it answers.
      opens: (answered && idsIn(row.inThread)[0]) || String((answered ?? row).id),
    });
  }
  for (const row of rsvps) {
    const agent = said(row.agent);
    const event = wrote.get(relationId(row.node));
    if (!agent || me.has(agent) || !event || event.kind !== 'event') continue;
    if (row.kind !== 'going' && row.kind !== 'maybe') continue;
    found.push({
      id: String(row.id),
      kind: row.kind,
      author: agent,
      at: isoOf(row.createdAt),
      text: '',
      about: named(event),
      opens: String(event.id),
      opensKind: 'event',
    });
  }
  /*
    Reactions, one find per thing reacted to rather than one per reaction: ten people liking a post is
    one thing that happened to it. Its id is the thing's, so a later reaction moves the same find
    rather than adding one; when it happened is the latest reaction, so it is news again then.
  */
  for (const row of mine) {
    const latest = new Map<string, string>();
    for (const signal of Array.isArray(row.signals) ? (row.signals as Record<string, unknown>[]) : []) {
      const author = said(signal.author);
      if (!author || me.has(author)) continue;
      const at = isoOf(signal.createdAt);
      if (at > (latest.get(author) ?? '')) latest.set(author, at);
    }
    if (!latest.size) continue;
    const [author, at] = [...latest].sort((a, b) => (a[1] < b[1] ? 1 : -1))[0];
    found.push({
      id: `reactions:${String(row.id)}`,
      kind: 'reaction',
      author,
      at,
      text: '',
      about: named(row),
      opens: String(row.id),
      opensKind: said(row.kind) || undefined,
      others: latest.size - 1,
    });
  }
  const kinds = new Map([...recent, ...mine].map((row) => [String(row.id), said(row.kind)]));
  for (const match of found) match.opensKind ??= kinds.get(match.opens) || undefined;
  return found.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/**
 * What the read marker saying how far somebody has looked in a space is kept under: the space's own
 * collection, and a word for what of it was read. A marker on the collection alone already means its
 * messages. A space's template that shows the same things keeps its marker here too, so reading them in
 * either place reads them in both.
 */
export const activityMarkerNode = (root: string): string => `${root}/notifications`;
