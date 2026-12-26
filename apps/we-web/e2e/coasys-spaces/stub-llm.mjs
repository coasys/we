/**
 * An OpenAI-compatible language model that answers from a script: the stub tier's stand-in for a
 * real model, so interpretation runs end to end with exact, repeatable results.
 *
 * ## What the executor sends, and what it reads back (ad4m at WE's pin)
 *
 * WE registers its call watch with the auto-processor and no tool budget, so a pass takes the
 * executor's single-shot path: one non-streaming `POST /v1/chat/completions` with no `tools`, the
 * interpretation system prompt, five few-shot user/assistant pairs, and the real input last. Every
 * user message is a JSON document:
 *
 *     {"classes":[{"name","hint","existing":[{"id","title","class"}],"fields":[{"name","required","hint"}]}],
 *      "transcript":[{"speaker","text","timestamp"?}], "active_flows"?:[…]}
 *
 * The executor reads `choices[0].message.content` as text, strips `<think>` blocks and code fences,
 * and takes the first JSON value in it: a bare array of `{"class": <name>, ...fields}` is the
 * simplest answer it accepts (`parse.rs`). So the stub reads the **last** user message — the earlier
 * ones are the few-shot examples, about classes called Task and Belief — and answers with that array.
 *
 * Anything else (a title, a summary, a prompt that is not JSON) gets a short plain answer, so a
 * caller that is not interpretation still sees a well-formed completion. `stream: true` is answered as
 * server-sent events for the same reason.
 *
 * ## The script
 *
 * {@link SCRIPT} maps what the suite says in a call to the records a model should find in it, by the
 * class's role rather than its exact name: a space whose classes are the social DNA package's
 * (`TeamQuestion`, `Tension`, `Decision`, `Task`) gets those, and the Coasys starter's `ActionItem` gets
 * the task. V4's call is {@link V4_CALL}: it says {@link V4_LINE} instead of the film, and
 * {@link V4_SCRIPT} is what that line yields. It is not part of {@link SCRIPT}. Only classes the
 * prompt offers are answered, only fields the prompt lists are filled, and
 * a record whose title the prompt lists as existing is not proposed again — the same discipline a
 * real model is asked for, so the executor's dedup is not what makes the result converge.
 *
 * ## Speech to text
 *
 * The stub also serves `POST /v1/audio/transcriptions`, for a real-tier run that names no speech
 * server (`models.mjs`): each utterance gets the next line of {@link TRANSCRIPT}, unless a call has
 * pinned its own lines (`pinTranscript`). The stub tier does not use it, because it types its lines
 * into the call (`call.mjs`).
 */
import { createServer } from 'node:http';

import { freePort } from '@we/e2e/executor';

/**
 * The film's lines, as V2, V5 and V6 type them into the call and as `fixtures/call.wav` speaks them.
 * V4 does not speak these: it says {@link V4_LINE}.
 */
export const LINES = {
  sync: 'Sync dropped my edits again. Should we rebuild it?',
  mobile: 'Okay: mobile comes first this quarter.',
  release: 'A rebuild could push back the v2.4 release.',
  // Work that needs doing and that nobody has taken: the Task hint ("we need to…", owner empty when
  // nobody took it). The ActionItem hint wants a named person, so this line is not one.
  task: 'We need to rebuild the sync script, and nobody has taken it yet.',
};

/**
 * One word from each line that only the transcript holds: not in a space's name, and not a word the
 * suite types anywhere else. The real tier reads them in the call's lines to know that every line
 * landed, whatever else the speech-to-text model wrote. Lower case; matched without case.
 */
export const HEARD = ['edits', 'quarter', 'release', 'nobody'];

/**
 * The one line V4's call speaks.
 *
 * The film (`LINES`) also states a decision, a risk and a task. On the real tier a model files
 * those and can leave the question unwritten, so Decide never starts. This sentence is one open
 * question to the group. It shares no phrase with the film's `when` clauses, so the stub does not
 * also make a task of it.
 */
export const V4_LINE = 'Should we keep a second copy of shared edits?';

/** A word of {@link V4_LINE} the film does not say. The real tier waits for it, then stops. */
export const V4_HEARD = ['copy'];

/**
 * What each line yields, per role. `when` is matched against the transcript (lower-cased); `role`
 * picks the class; `fields` are by the package's field names, with `title` as the fallback every
 * class with a title field takes.
 */
export const SCRIPT = [
  {
    when: 'should we rebuild',
    role: 'question',
    fields: { asks: 'Should we rebuild sync?', options: 'rebuild / patch', status: 'open' },
  },
  {
    when: 'rebuild the sync script',
    role: 'task',
    fields: { title: 'Rebuild the sync script', owner: '' },
  },
  {
    when: 'mobile comes first',
    role: 'decision',
    fields: { what: 'Mobile comes first this quarter', agreedBy: '', when: 'this quarter' },
  },
  {
    when: 'push back the v2.4 release',
    role: 'tension',
    fields: { between: 'sync rebuild vs v2.4 release', why: 'A rebuild could push back the v2.4 release.' },
  },
];

/**
 * What {@link V4_LINE} yields. Kept off {@link SCRIPT}: the film's calls do not say it, and
 * `expectedRecords()` would otherwise wait for a question those calls never produce. `asks` is the
 * line itself, which is the class's title.
 */
export const V4_SCRIPT = [
  {
    when: 'second copy of shared edits',
    role: 'question',
    fields: { asks: V4_LINE, status: 'open' },
  },
];

/**
 * The one call V4 speaks. The decide journey passes this object to `callThatFinds`.
 * `lines` is what is said, `heard` is the word that means it landed, and `script` is
 * what the stub answers. The unit test reads this same object.
 */
export const V4_CALL = {
  lines: [V4_LINE],
  heard: V4_HEARD,
  script: V4_SCRIPT,
};

/**
 * Which role a class plays, from its name: the package's names, and the starter's action item. The one
 * mapping: the stub answers by it, and the suite's expectations (`expectedRecords` in steps.mjs) read it.
 */
export function roleOf(className) {
  const name = String(className).toLowerCase().split(/[/#:]/).pop();
  // The package's question. Coasys's own `Question` is a target too, and the stub writes none of it.
  if (name === 'teamquestion') return 'question';
  if (name === 'tension') return 'tension';
  if (name === 'decision') return 'decision';
  if (name === 'task' || name === 'actionitem') return 'task';
  return null;
}

/** The value a record is known by: its identity field, or the first field the prompt requires. */
function titleOf(cls, record) {
  const required = (cls.fields ?? []).find((f) => f.required)?.name;
  return String(record[required] ?? record.title ?? '');
}

/**
 * What the stub's speech-to-text writes, one line per utterance, in the order `fixtures/call.wav`
 * speaks them. The recording has 1.5 s of silence before, between and after its lines, so each line
 * is one utterance; the fake microphone plays it in a loop, so the lines come round again. The stub
 * does not read the audio: the Nth utterance gets the Nth line, whatever the speech gate let through.
 */
export const TRANSCRIPT = Object.values(LINES);

/** The records the script finds in one interpretation input. Exported for the suite's own checks. */
export function answer(input) {
  const said = (input.transcript ?? []).map((t) => String(t.text ?? '').toLowerCase()).join('\n');
  const out = [];
  for (const cls of input.classes ?? []) {
    const role = roleOf(cls.name);
    if (!role) continue;
    const fields = new Set((cls.fields ?? []).map((f) => f.name));
    const existing = new Set((cls.existing ?? []).map((e) => String(e.title ?? '').toLowerCase()));
    for (const entry of [...SCRIPT, ...V4_SCRIPT]) {
      if (entry.role !== role || !said.includes(entry.when)) continue;
      const record = { class: cls.name };
      for (const [name, value] of Object.entries(entry.fields)) {
        if (fields.has(name) && value !== '') record[name] = value;
      }
      // A class without the package's field names (the starter's ActionItem) still gets a title.
      if (fields.has('title') && !record.title) record.title = Object.values(entry.fields)[0];
      if (!titleOf(cls, record) || existing.has(titleOf(cls, record).toLowerCase())) continue;
      out.push(record);
    }
  }
  return out;
}

const textOf = (content) =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => (typeof part === 'string' ? part : (part?.text ?? ''))).join('')
      : '';

/** The reply to one chat request, and what kind of prompt it was. */
function reply(body) {
  const users = (body.messages ?? []).filter((m) => m.role === 'user');
  const last = textOf(users.at(-1)?.content);
  let input = null;
  try {
    input = JSON.parse(last);
  } catch {
    // Not an interpretation input.
  }
  if (input && Array.isArray(input.classes) && Array.isArray(input.transcript)) {
    const records = answer(input);
    return { kind: 'interpretation', input, records, content: JSON.stringify(records) };
  }
  return { kind: 'other', input: null, records: [], content: 'OK.' };
}

/**
 * Answers one `POST /v1/audio/transcriptions` as speaches does without `stream`: `{"text": …}`. The
 * executor sends a multipart upload (`model`, `file`, and `stream=true` on its first try); a JSON
 * answer tells it this server does not stream, and it reads the text from it.
 */
function transcribe(req, res, calls, nextLine) {
  if (!String(req.headers['content-type'] ?? '').startsWith('multipart/form-data')) {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Expected a multipart/form-data upload' } }));
    return;
  }
  // Taken when the upload arrives, not when it finishes: V4 unpins once its line has landed, and an
  // upload already on the wire must still be that line rather than the next line of the film.
  const text = nextLine();
  let bytes = 0;
  req.on('data', (chunk) => (bytes += chunk.length));
  req.on('end', () => {
    calls.push({ at: Date.now(), kind: 'transcription', bytes, text });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ text }));
  });
}

/**
 * Starts the stub on a free port. Resolves with its base URL (ending in `/v1`, as an OpenAI client is
 * given one), the language model's name (`model`) and the speech-to-text model's (`transcriptionModel`),
 * every request it has answered (`calls`), and `close`.
 *
 * It serves `/v1/chat/completions` from {@link SCRIPT} and `/v1/audio/transcriptions` from
 * {@link TRANSCRIPT}, and lists both models on `/v1/models`, which is how the executor's health check
 * finds a model ready.
 */
export async function startStubLlm({
  model = 'coasys-spaces-stub',
  transcriptionModel = 'coasys-spaces-transcriber',
} = {}) {
  const calls = [];
  // The film's place, and a line V4 can pin over it. Pinned utterances do not advance the film, so
  // the next call (V5) still hears `TRANSCRIPT` in order.
  const spoken = { pinned: null, filmAt: 0, pinnedAt: 0 };
  const nextLine = () => {
    if (spoken.pinned?.length) {
      const text = spoken.pinned[spoken.pinnedAt % spoken.pinned.length];
      spoken.pinnedAt += 1;
      return text;
    }
    const text = TRANSCRIPT[spoken.filmAt % TRANSCRIPT.length];
    spoken.filmAt += 1;
    return text;
  };
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname.replace(/\/+$/, '');
    if (req.method === 'GET' && (path === '/v1/models' || path === '/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          object: 'list',
          data: [model, transcriptionModel].map((id) => ({ id, object: 'model', created: 0, owned_by: 'we' })),
        }),
      );
      return;
    }
    if (req.method === 'POST' && (path === '/v1/audio/transcriptions' || path === '/audio/transcriptions')) {
      transcribe(req, res, calls, nextLine);
      return;
    }
    if (req.method !== 'POST' || !(path === '/v1/chat/completions' || path === '/chat/completions')) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: `No route ${req.method} ${path}` } }));
      return;
    }
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Body is not JSON' } }));
        return;
      }
      const answered = reply(body);
      calls.push({ at: Date.now(), kind: answered.kind, input: answered.input, records: answered.records });
      const id = `chatcmpl-stub-${calls.length}`;
      const created = Math.floor(Date.now() / 1000);
      const usage = {
        prompt_tokens: Math.ceil(raw.length / 4),
        completion_tokens: answered.content.length,
        total_tokens: 0,
      };
      usage.total_tokens = usage.prompt_tokens + usage.completion_tokens;
      if (body.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        const chunk = (delta, finish) =>
          `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: body.model ?? model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
        res.write(chunk({ role: 'assistant', content: answered.content }, null));
        res.write(chunk({}, 'stop'));
        res.end('data: [DONE]\n\n');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id,
          object: 'chat.completion',
          created,
          model: body.model ?? model,
          choices: [{ index: 0, message: { role: 'assistant', content: answered.content }, finish_reason: 'stop' }],
          usage,
        }),
      );
    });
  });
  const port = await freePort();
  await new Promise((done) => server.listen(port, '127.0.0.1', done));
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    model,
    transcriptionModel,
    calls,
    /** The interpretation passes answered so far. */
    passes: () => calls.filter((c) => c.kind === 'interpretation'),
    /**
     * The next utterances are `lines`, repeated, instead of the film. `null` resumes the film where
     * it was. V4 pins its question for the call, then clears it.
     */
    pinTranscript(lines) {
      spoken.pinned = lines?.length ? [...lines] : null;
      spoken.pinnedAt = 0;
    },
    close: () =>
      new Promise((done) => {
        // The executor's HTTP client keeps connections alive; without this, close waits on them.
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}
