/**
 * What each of the assistant's replies did, kept in full for a developer to read — a developer
 * feature, for working out why a reply went wrong.
 *
 * ## Why the stored reply is not enough
 *
 * The conversation keeps, in the space, what a member needs to follow it: the request, the words of
 * the reply, a line for each step and how it ended. Why a reply went wrong is usually in what that
 * leaves out — the arguments the model gave a tool, everything the tool answered, how long each part
 * took, the warnings logged along the way. All of it passes through the reply while it runs and is
 * dropped when it ends. This keeps it.
 *
 * ## What is kept
 *
 * For each reply this client ran: when, the request and whether it was spoken, the space as the reply
 * found it (and left it), the model, what the person was allowed to change, each of the model's turns
 * (what it said, each call with its arguments and what the call answered, how long each took), the
 * outcome, every record written, and what was logged to the console as a warning or an error while
 * it ran. The instructions the model was given are kept once — the latest — rather than with every
 * reply: they are long and the same from one reply to the next.
 *
 * In `localStorage`, rewritten as each turn and each step ends, so a reload or a crash mid-reply
 * keeps what led up to it. The last {@link KEEP}, and a tool's answer is cut at {@link ANSWER_CHARS}.
 *
 * ## Gates
 *
 * The build decides whether any of this exists — `DEV_FEATURES` (`@we/module-shared`) is false in a
 * production build, and the host passes no trace to the assistant there. `sessionStore.devTools`
 * decides whether the copy buttons show.
 */
import type { AgentConversationResult, AssistantPermissions } from '@we/agent-tools';
import type { AgentStep, ConversationReply, ConversationRequest, ConversationTurn } from '@we/backend-shared';
import { DEV_FEATURES } from '@we/module-shared';

/** Whether any of this exists at all — the build, and nothing else. */
export const assistantTraceAvailable = DEV_FEATURES;

const STORAGE_KEY = 'we.assistant.traces';
const PROMPT_KEY = 'we.assistant.traces.prompt';

/** How many replies are kept: enough for a session of trying things, small enough to store. */
export const KEEP = 20;

/** Where a tool's answer is cut: a whole template is rarely what a diagnosis turns on. */
export const ANSWER_CHARS = 4000;

/** One call the model asked for, with what it answered. */
export interface TracedCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** What the call answered, as the model read it. Absent while it runs, or if it never ran. */
  answer?: string;
  outcome?: AgentStep['outcome'];
  ms?: number;
}

/** One of the model's turns. */
export interface TracedRound {
  at: number;
  /** How long the model took to answer; absent while it is answering. */
  ms?: number;
  text: string;
  finish?: ConversationReply['finish'];
  calls: TracedCall[];
  /** Why the model could not be reached, or failed. */
  error?: string;
}

/** The space, as the reply found it or left it. */
export interface TracedSpace {
  id: string;
  name: string;
  isNew: boolean;
  templateRecordId?: string;
  /** What was on screen: the template, whose it is, and the app around it. */
  showing?: string;
}

export interface ReplyTrace {
  /** The reply's message id, which the conversation draws it by. */
  message: string;
  conversation: string;
  started: number;
  ended?: number;
  request: string;
  spoken: boolean;
  before: TracedSpace;
  after?: TracedSpace;
  model?: string;
  may: AssistantPermissions;
  /** The tools the model was offered. */
  tools: string[];
  /** How long the instructions were, in characters. */
  promptChars?: number;
  rounds: TracedRound[];
  outcome?: AgentConversationResult['outcome'];
  error?: string;
  wrote?: AgentConversationResult['wrote'];
  logs: string[];
}

/** A reply being traced: what the assistant calls as the reply runs. */
export interface ReplyRecorder {
  /** The model's `converse`, wrapped so each turn is kept. */
  converse(inner: (request: ConversationRequest) => Promise<ConversationReply>): typeof inner;
  /** A step's news, by its index among the reply's calls. */
  step(index: number, step: AgentStep): void;
  model(name: string): void;
  finish(result: AgentConversationResult, after: TracedSpace): void;
}

export interface AssistantTrace {
  /** Start keeping a reply. `turns` is the array the conversation adds its calls and answers to. */
  start(input: {
    message: string;
    conversation: string;
    request: string;
    spoken: boolean;
    before: TracedSpace;
    may: AssistantPermissions;
    turns: ConversationTurn[];
  }): ReplyRecorder;
  /** Whether a reply, by its message id, was kept. */
  has(message: string): boolean;
  /** One reply, written out to paste. Null where it was not kept. */
  reply(message: string): string | null;
  /** Every reply kept for a conversation, oldest first, with the latest instructions, to paste. */
  conversation(conversation: string): string | null;
}

/** Where traces are kept. `localStorage` in the app; anything with its shape in a test. */
export type TraceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const cut = (text: string, max = ANSWER_CHARS) =>
  text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more characters)` : text;

function said(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === 'string') return value;
  try {
    return cut(JSON.stringify(value), 600);
  } catch {
    return String(value);
  }
}

/*
  The console, heard while any reply is being traced. Installed once, the first time a reply starts,
  and passing everything on unchanged: it only listens.
*/
const listening = new Set<(line: string) => void>();
let tapped = false;
function tapConsole() {
  if (tapped || typeof console === 'undefined') return;
  tapped = true;
  for (const level of ['warn', 'error'] as const) {
    // Named by a variable, which the rule cannot tell is only ever warn or error.
    // eslint-disable-next-line no-console
    const original = console[level].bind(console);
    // eslint-disable-next-line no-console
    console[level] = (...args: unknown[]) => {
      if (listening.size) {
        const line = `[${level}] ${args.map(said).join(' ')}`;
        for (const hear of listening) hear(line);
      }
      original(...args);
    };
  }
}

export function createAssistantTrace(
  storage: TraceStorage | undefined = globalThis.localStorage,
  now: () => number = Date.now,
): AssistantTrace {
  const read = (): ReplyTrace[] => {
    try {
      const raw = storage?.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as ReplyTrace[]) : [];
    } catch {
      return [];
    }
  };
  let traces = read();

  const save = () => {
    traces = traces.slice(-KEEP);
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(traces));
    } catch {
      // Full: drop the oldest half and try once more, rather than lose the reply being kept.
      traces = traces.slice(Math.floor(traces.length / 2));
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(traces));
      } catch {
        /* Kept in memory for this session, then. */
      }
    }
  };

  function start(input: Parameters<AssistantTrace['start']>[0]): ReplyRecorder {
    tapConsole();
    const from = input.turns.length;
    const trace: ReplyTrace = {
      message: input.message,
      conversation: input.conversation,
      started: now(),
      request: input.request,
      spoken: input.spoken,
      before: input.before,
      may: input.may,
      tools: [],
      rounds: [],
      logs: [],
    };
    traces.push(trace);
    const stepStarted = new Map<number, number>();
    const hear = (line: string) => trace.logs.push(cut(line, 2000));
    listening.add(hear);

    /** Each call's answer, read off the conversation's turns, which the loop adds them to. */
    const settleAnswers = () => {
      const answers = new Map<string, string>();
      for (const turn of input.turns.slice(from)) if (turn.role === 'tool') answers.set(turn.callId, turn.result);
      for (const round of trace.rounds)
        for (const call of round.calls) {
          const answer = answers.get(call.id);
          if (answer !== undefined) call.answer = cut(answer);
        }
    };
    const callAt = (index: number): TracedCall | undefined => trace.rounds.flatMap((r) => r.calls)[index];
    const keep = () => {
      settleAnswers();
      save();
    };
    save();

    return {
      converse: (inner) => async (request) => {
        if (!trace.tools.length) trace.tools = (request.tools ?? []).map((t) => t.name);
        trace.promptChars = request.system.length;
        try {
          storage?.setItem(PROMPT_KEY, request.system);
        } catch {
          /* The instructions are the one thing here that can be read again from the code. */
        }
        const round: TracedRound = { at: now(), text: '', calls: [] };
        trace.rounds.push(round);
        keep();
        try {
          const reply = await inner(request);
          round.ms = now() - round.at;
          round.text = reply.text;
          round.finish = reply.finish;
          round.calls = reply.calls.map((c) => ({ id: c.id, name: c.name, args: c.arguments ?? {} }));
          keep();
          return reply;
        } catch (error) {
          round.ms = now() - round.at;
          round.error = said(error);
          keep();
          throw error;
        }
      },
      step(index, step) {
        const call = callAt(index);
        if (step.outcome === 'running') {
          stepStarted.set(index, now());
          return;
        }
        if (call) {
          call.outcome = step.outcome;
          const began = stepStarted.get(index);
          if (began !== undefined) call.ms = now() - began;
        }
        keep();
      },
      model(name) {
        trace.model = name;
      },
      finish(result, after) {
        listening.delete(hear);
        trace.ended = now();
        trace.after = after;
        trace.outcome = result.outcome;
        if (result.error) trace.error = result.error;
        trace.wrote = result.wrote;
        keep();
      },
    };
  }

  const find = (message: string) => traces.find((t) => t.message === message);

  return {
    start,
    has: (message) => !!find(message),
    reply: (message) => {
      const trace = find(message);
      return trace ? writeTrace(trace) : null;
    },
    conversation: (conversation) => {
      const mine = traces.filter((t) => t.conversation === conversation);
      if (!mine.length) return null;
      const prompt = storage?.getItem(PROMPT_KEY);
      return [
        `# Assistant traces (${mine.length})`,
        ...mine.map(writeTrace),
        ...(prompt ? ['## Instructions the model was given (latest reply)', fenced(prompt)] : []),
      ].join('\n\n');
    },
  };
}

// ── Writing one out ──────────────────────────────────────────────────────────

/** A fence longer than any run of backticks inside, so the text cannot close it. */
function fenced(text: string, lang = ''): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${lang}\n${text}\n${fence}`;
}

const time = (at: number) =>
  new Date(at)
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d+Z$/, 'Z');
const secs = (ms: number | undefined) => (ms === undefined ? '…' : `${(ms / 1000).toFixed(1)}s`);
const space = (s: TracedSpace) =>
  `"${s.name}" (${s.id})${s.isNew ? ', new' : ''}, template record ${s.templateRecordId ?? 'none of its own'}` +
  (s.showing ? `; showing ${s.showing}` : '');

export function writeTrace(trace: ReplyTrace): string {
  const lines: string[] = [];
  lines.push(`## Reply ${trace.message}`);
  lines.push(
    [
      `- **When:** ${time(trace.started)}, took ${trace.ended ? secs(trace.ended - trace.started) : 'unfinished (reload or crash?)'}`,
      `- **Request${trace.spoken ? ' (spoken)' : ''}:** ${trace.request}`,
      `- **Outcome:** ${trace.outcome ?? 'unfinished'}${trace.error ? ` — ${trace.error}` : ''}`,
      `- **Model:** ${trace.model ?? 'unknown'}`,
      `- **Space before:** ${space(trace.before)}`,
      ...(trace.after ? [`- **Space after:** ${space(trace.after)}`] : []),
      `- **May change:** ${
        Object.entries(trace.may)
          .map(([what, yes]) => `${what} ${yes ? 'yes' : 'no'}`)
          .join(', ') || 'nothing'
      }`,
      `- **Tools offered (${trace.tools.length}):** ${trace.tools.join(', ')}`,
      ...(trace.promptChars ? [`- **Instructions:** ${trace.promptChars} characters`] : []),
    ].join('\n'),
  );

  trace.rounds.forEach((round, i) => {
    lines.push(`### Model turn ${i + 1} — ${secs(round.ms)}${round.finish ? `, ${round.finish}` : ''}`);
    if (round.error) lines.push(`**Failed:** ${round.error}`);
    if (round.text) lines.push(fenced(round.text));
    for (const call of round.calls) {
      lines.push(`#### ${call.name} — ${call.outcome ?? 'not run'}, ${secs(call.ms)}`);
      lines.push('Arguments:', fenced(JSON.stringify(call.args, null, 2), 'json'));
      if (call.answer !== undefined) lines.push('Answered:', fenced(call.answer));
    }
  });

  if (trace.wrote?.length)
    lines.push(
      `### Written (${trace.wrote.length})`,
      trace.wrote.map((w) => `- ${w.change} ${w.entity} ${w.id}${w.place ? ` (${w.place})` : ''}`).join('\n'),
    );
  if (trace.logs.length) lines.push(`### Console (${trace.logs.length})`, fenced(trace.logs.join('\n')));
  return lines.join('\n\n');
}
