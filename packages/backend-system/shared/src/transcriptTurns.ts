/**
 * A conversation's records read back as {@link TranscriptTurn}s: what counts as a turn, and the order
 * turns are in. One decision, made here, so what interpretation is shown and what a transcript export
 * writes cannot disagree about which lines a conversation held or in what order.
 *
 * Pure: the caller reads the records — the container's children, each with its `thread`, which is
 * where the replies to it are — and hands them over as rows.
 *
 * Every agent transcribes only their own microphone, so a record's author *is* its speaker and no
 * diarization is involved.
 */
import type { TranscriptTurn } from './interpretation';

/**
 * What counts as input: what a person said or wrote, by the `source` a message records — said aloud,
 * typed, or a spoken line somebody corrected.
 *
 * Everything else is left out, and that is the point rather than a side effect. A bot writing into a
 * space does not know the field, so its replies, digests and summaries arrive with none — and bot
 * output read back in as input loops: a summary that mentions three tasks is extracted into three
 * more, which paraphrase past exact-match de-duplication. People bring raw material in; a bot that
 * wants to make a record writes the record.
 */
export const TURN_SOURCES = ['spoken', 'typed', 'corrected'] as const;

/**
 * Whatever a read hands back for `createdAt`, as ISO-8601 — epoch milliseconds far more often than a
 * string, but not always. A turn with a malformed timestamp is worse than no turn: the timestamp is
 * what makes a turn identifiable to a processed-turn cursor, so a bad one can make the same sentence
 * look new forever.
 */
function isoTimestamp(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString();
  if (typeof value === 'string' && value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return null;
}

/** The rows and every member of their threads, each once — the replies said under each line. */
function withThreads(rows: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  const seen = new Set<string>();
  const out: Record<string, unknown>[] = [];
  const add = (row: unknown) => {
    if (!row || typeof row !== 'object') return;
    const record = row as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id : '';
    if (id && seen.has(id)) return;
    if (id) seen.add(id);
    out.push(record);
  };
  for (const row of rows) {
    add(row);
    if (Array.isArray(row.thread)) for (const member of row.thread) add(member);
  }
  return out;
}

/**
 * The turns in a conversation's rows and their threads, in the order they were said.
 *
 * Rows with no text, no author or no usable timestamp are dropped — each of those makes a turn either
 * meaningless or unidentifiable. A call held about a line is in its thread too; it carries no text,
 * so it is left out the same way.
 *
 * Ordered by the moment each agent's own machine stamped the record, with the speaker as a tiebreak.
 * That is not a correct ordering and cannot be made one from here: every agent stamps with their own
 * clock, so two peers a few seconds apart produce replies before questions. Fixing it needs a logical
 * clock on the utterance. What the tiebreak does fix is the half that was gratuitous: equal
 * timestamps came out in whatever order the reads returned, so two agents reading the same call could
 * see a different transcript. Same input, same order, on every machine.
 */
export function turnsOf(rows: readonly Record<string, unknown>[]): TranscriptTurn[] {
  const turns: TranscriptTurn[] = [];
  for (const row of withThreads(rows)) {
    const text = typeof row.text === 'string' ? row.text.trim() : '';
    const speaker = typeof row.author === 'string' ? row.author : '';
    const timestamp = isoTimestamp(row.createdAt);
    if (!text || !speaker || !timestamp) continue;
    // Carried where the record says so. A consumer that renders these is asserting somebody's words;
    // this is what lets it say which of them were spoken aloud.
    const source = typeof row.source === 'string' ? row.source : '';
    if (!(TURN_SOURCES as readonly string[]).includes(source)) continue;
    turns.push({ speaker, text, timestamp, source });
  }
  return turns.sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.speaker.localeCompare(b.speaker));
}

/**
 * One turn as a line of plain text: a name, a time, and what they said — how a transcript is written
 * to a file, alone or inside a longer report.
 *
 * A text file has no badges, so what is not speech says so in words. A typed line and a mended one
 * would otherwise both pass as verbatim, in the artefact most likely to be quoted back. Marked only
 * where there is something to say — an annotation on every spoken line would be noise.
 */
export function transcriptLine(turn: TranscriptTurn, nameFor: (did: string) => string): string {
  const mark = turn.source === 'typed' ? ' (typed)' : turn.source === 'corrected' ? ' (corrected)' : '';
  return `${nameFor(turn.speaker)}, ${turn.timestamp}${mark}: ${turn.text}`;
}
