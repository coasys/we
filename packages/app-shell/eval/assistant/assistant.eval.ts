/**
 * The persona eval: each persona's turns, said to the space's assistant in a Blank slate space,
 * against every model asked for — and after each turn, whether the space became what was asked.
 *
 * Runs the assistant exactly as the app does (`runAssistant` from `@we/agent-tools`, the agent the
 * panel runs), in an in-memory space, with the model reached through a live node's
 * `/v1/chat/completions`. Not part of `pnpm test`: it needs a node with models, and it spends tokens.
 * `tests/assistantPersonas.test.ts` runs in CI and proves every check fails on an untouched space.
 *
 * Every turn is recorded, pass or fail; a model failing a persona is a result, not a test failure.
 * Core and stretch turns are scored apart. A turn whose `needs` names a tool the assistant does not
 * offer yet is skipped and says so.
 *
 *   WE_EVAL_URL      the node (default http://localhost:12000)
 *   WE_EVAL_TOKEN    its token
 *   WE_EVAL_MODELS   comma-separated; default: the node's selected model
 *   WE_EVAL_PERSONAS comma-separated ids; default: all five
 *   WE_EVAL_TIMEOUT  seconds per model call (default 180)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { type AgentConversationResult, type RecordChange, runAssistant } from '@we/agent-tools';
import { createAd4mLanguageModelPort } from '@we/backend-ad4m';
import type { ConversationTurn, Policy, WorkflowDefinition } from '@we/backend-shared';
import { runOperation } from '@we/entities';
import { afterAll, beforeAll, describe, it } from 'vitest';

import { assistantPointTargets, assistantScreenActions } from '../../src/shared/assistant/screenActions';
import { describeUndo, undoChanges } from '../../src/shared/assistant/undo';
import { createLibrary } from '../../src/shared/library/library';
import { describePolicy, POLICY_PRESETS } from '../../src/shared/spacePolicy';
import type { LauncherRow } from '../../src/shared/stores/space/types';
import { PERSONAS } from './personas';
import { blankSlateSpace, ME } from './space';

/** The rail buttons every eval space has: notes, and a call that begins with the mic on. */
const LAUNCHERS: LauncherRow[] = [
  { id: 'notes:panel', icon: 'note', label: 'Notes', active: false, busy: false, concealed: false },
  {
    id: 'call',
    icon: 'phone-call',
    label: 'Start call',
    active: false,
    busy: false,
    concealed: false,
    starts: 'a call in this space, with your microphone on',
  },
];

/** The screen as the app offers it, with nothing on it: every press answered, none drawn. */
const screen = assistantScreenActions({
  shellStore: { openSpaceSettings() {}, openView() {}, openCreateSpace() {}, openJoinSpace() {} },
  editorStore: { enterThemeEditing() {} },
  spaceStore: {
    moduleLaunchers: () => LAUNCHERS,
    launchModule() {},
    spaces: () => [],
    currentSpace: () => null,
    navigateToSpace: () => Promise.resolve(),
  },
  layout: { available: () => true, visual: () => false, set: () => true, stop() {} },
} as never);

const env = process.env;
const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

const url = env.WE_EVAL_URL || 'http://localhost:12000';
const token = env.WE_EVAL_TOKEN || '';
const models = list(env.WE_EVAL_MODELS).length ? list(env.WE_EVAL_MODELS) : [''];
const only = list(env.WE_EVAL_PERSONAS);
const personas = only.length ? PERSONAS.filter((p) => only.includes(p.id)) : PERSONAS;
const timeoutMs = Math.max(1, Number(env.WE_EVAL_TIMEOUT) || 180) * 1000;

/**
 * What the assistant may build without each tool still to come. A turn naming one of these in
 * `needs` is skipped until the tool exists — and then this list is where it is added.
 */
const AVAILABLE = new Set<string>(['globe-fit', 'policy-tools']);

const port = createAd4mLanguageModelPort({}, () => ({ url, token, converseTimeoutMs: timeoutMs }));

interface TurnRecord {
  model: string;
  persona: string;
  turn: number;
  say: string;
  stretch: boolean;
  skipped?: string;
  outcome?: AgentConversationResult['outcome'];
  passed: boolean;
  failed: string[];
  tools: string[];
  modelCalls: number;
  ms: number;
  reply: string;
}

const records: TurnRecord[] = [];
const startedAt = new Date();
const runDir = join(__dirname, '..', 'results', `assistant-${startedAt.toISOString().replace(/[:.]/g, '-')}`);

beforeAll(async () => {
  if (!port.converse) throw new Error('This node’s language model cannot hold a conversation.');
  const response = await fetch(`${url.replace(/\/+$/, '')}/v1/models`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }).catch((err: unknown) => {
    throw new Error(`Cannot reach a node at ${url} (${String(err)}). Set WE_EVAL_URL, or start the executor.`);
  });
  if (!response.ok) throw new Error(`The node at ${url} refused /v1/models (${response.status}). Set WE_EVAL_TOKEN.`);
});

function report(): string {
  const score = (rows: TurnRecord[]) => {
    const run = rows.filter((r) => !r.skipped);
    return run.length ? `${run.filter((r) => r.passed).length}/${run.length}` : '—';
  };
  const lines = ['# Persona eval', '', `${startedAt.toISOString()} · ${url}`, ''];
  lines.push('| Model | Persona | Core | Stretch |', '| --- | --- | --- | --- |');
  for (const model of models) {
    for (const persona of personas) {
      const rows = records.filter((r) => r.model === model && r.persona === persona.id);
      lines.push(
        `| ${model || '(selected)'} | ${persona.id} | ${score(rows.filter((r) => !r.stretch))} | ${score(rows.filter((r) => r.stretch))} |`,
      );
    }
  }
  lines.push('', '## Turns', '');
  for (const r of records) {
    const mark = r.skipped ? '–' : r.passed ? '✓' : '✗';
    const why = r.skipped ? ` (skipped: ${r.skipped})` : r.failed.length ? ` — ${r.failed.join('; ')}` : '';
    lines.push(
      `- ${mark} ${r.model || '(selected)'} · ${r.persona} · ${r.turn + 1}${r.stretch ? ' (stretch)' : ''}${why}`,
    );
  }
  return lines.join('\n');
}

afterAll(() => {
  if (!records.length) return;
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, 'results.json'), JSON.stringify({ startedAt, url, models, records }, null, 2));
  const markdown = report();
  writeFileSync(join(runDir, 'report.md'), markdown);
  process.stdout.write(`\n${markdown}\nWritten to ${runDir}\n`);
});

for (const model of models) {
  describe(model || 'the selected model', () => {
    for (const persona of personas) {
      it(persona.id, async () => {
        const space = await blankSlateSpace(persona.who);
        const history: ConversationTurn[] = [];
        // What each turn changed, newest last, for "undo that" — as the app keeps it per reply.
        const changed: RecordChange[][] = [];
        // The space's rules and flows, kept here: in memory there is no policy store or flow port.
        let rules: Policy = POLICY_PRESETS.open.policy;
        const flows = new Map<string, WorkflowDefinition>();

        for (const [index, turn] of persona.turns.entries()) {
          const base = { model, persona: persona.id, turn: index, say: turn.say, stretch: !!turn.stretch };
          const missing = (turn.needs ?? []).filter((need) => !AVAILABLE.has(need));
          if (missing.length) {
            records.push({
              ...base,
              skipped: missing.join(', '),
              passed: false,
              failed: [],
              tools: [],
              modelCalls: 0,
              ms: 0,
              reply: '',
            });
            continue;
          }

          const before = await space.snapshot({ tools: [], reply: '' });
          const request = turn.spoken ? `(spoken) ${turn.say}` : turn.say;
          const began = Date.now();
          const result = await runAssistant({
            converse: (r) => port.converse!(r),
            ...(model ? { model } : {}),
            space: {
              name: persona.who,
              templateRecordId: space.templateRecordId,
              isNew: before.templateVersion === 1,
              may: { template: true, theme: true, models: true, flows: true, policy: true },
            },
            turns: [...history, { role: 'user', text: request }],
            data: {
              dataset: space.dataset,
              models: [],
              defineModel: space.defineModel,
              invoker: ME,
              invoke: (name, args, options) => runOperation(name, args, options as never),
            },
            records: space.records,
            // In memory there is no app to make a theme from what is drawn: a bare one stands in.
            themes: {
              createTheme: async ({ name }) => await space.records.create('Theme', 'space', { name, version: 1 }),
            },
            flows: {
              list: () =>
                Promise.resolve(
                  [...flows.values()].map((f) => ({
                    name: f.name,
                    editable: true,
                    records: 0,
                    states: f.states.map((s) => s.name),
                  })),
                ),
              read: (name) => Promise.resolve(flows.get(name) ?? null),
              save: (definition) => Promise.resolve(void flows.set(definition.name, definition)),
            },
            policy: {
              read: () =>
                Promise.resolve({
                  policy: rules,
                  sentences: describePolicy(rules),
                  roles: [{ slug: 'admin', name: 'Admins' }],
                }),
              update: (next) => Promise.resolve(void (rules = next)),
            },
            // Shared as it would be from the settings: answered, not written anywhere.
            share: {
              save: () => Promise.resolve('Saved the space as an app file; the person has it now to pass on.'),
              publish: () => Promise.resolve('Shared the space in the marketplace as an app.'),
            },
            ui: screen,
            // No screen: whatever is pointed at counts as found, and the first card is picked.
            point: {
              targets: assistantPointTargets(LAUNCHERS),
              template: { recordId: space.templateRecordId, records: space.records },
              point: () => Promise.resolve('It is lit up on their screen.'),
            },
            choices: { choose: () => Promise.resolve(0) },
            // The person's library as the app has it; no marketplace is joined here.
            library: createLibrary({
              library: () => space.library,
              marketplace: () => null,
              here: () => space.dataset,
              space: () => ({ name: persona.who, recordTypes: [], workflows: [...flows.values()], policy: rules }),
              addRecordTypes: () => Promise.resolve([]),
              keepTheme: () => Promise.resolve(''),
              now: () => Date.now(),
            }),
            undo: {
              undoLast: async () => {
                const last = changed.pop();
                if (!last) return 'No earlier reply changed anything that can be undone.';
                const undone = await undoChanges(last, {
                  space: space.dataset,
                  library: null,
                  invoker: ME,
                  operations: { invoke: (name, args, options) => runOperation(name, args ?? {}, options as never) },
                });
                return describeUndo(undone);
              },
            },
            may: { template: true, theme: true, models: true, flows: true, policy: true },
            confirm: () => Promise.resolve(true),
          });
          history.push({ role: 'user', text: request }, { role: 'assistant', text: result.text });
          if (result.wrote.length) changed.push(result.wrote);

          const after = await space.snapshot({ tools: result.toolCalls.map((c) => c.name), reply: result.text });
          const failed = turn.checks.filter((check) => !check.holds(after)).map((check) => check.says);
          const record: TurnRecord = {
            ...base,
            outcome: result.outcome,
            passed: failed.length === 0 && result.outcome !== 'error',
            failed: result.outcome === 'error' ? [`the model failed: ${result.error ?? ''}`, ...failed] : failed,
            tools: after.tools,
            modelCalls: result.modelCalls,
            ms: Date.now() - began,
            reply: result.text,
          };
          records.push(record);
          process.stdout.write(
            `${record.passed ? '✓' : '✗'} ${model || '(selected)'} · ${persona.id} · turn ${index + 1}` +
              ` · ${Math.round(record.ms / 1000)}s · ${record.modelCalls} calls${record.failed.length ? ` — ${record.failed.join('; ')}` : ''}\n`,
          );
        }
      });
    }
  });
}
