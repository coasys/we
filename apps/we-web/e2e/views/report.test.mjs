import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, it } from 'vitest';

import { escape, junitXml, metricsJson, reportHtml, summaryMarkdown, tally, worst, writeReport } from './report.mjs';

const entry = (over) => ({
  key: 'feed/feed/loaded@desktop',
  group: 'feed',
  view: 'feed',
  component: 'Feed',
  state: 'loaded',
  size: 'desktop',
  as: 'alice',
  status: 'pass',
  shot: 'same',
  durationMs: 1500,
  retries: 0,
  files: { shot: 'shots/feed/feed/loaded@desktop.png' },
  ...over,
});

const manifest = () => ({
  worldVersion: 'world-v1',
  weSha: 'abc123',
  executorSha: 'def456',
  chrome: '156.0',
  durationMs: 61_000,
  notCovered: ['Studio: two flows'],
  settings: { workers: 1 },
  cost: { artifactBytes: 3 * 1024 * 1024, memory: { peakTreeMb: 2048, peakHostUsedMb: 40000 } },
  groups: { feed: { durationMs: 20_000, states: 3 }, calls: { durationMs: 5_000, states: 1 } },
  entries: [
    entry({}),
    entry({
      key: 'feed/feed/empty@desktop',
      state: 'empty',
      shot: 'changed',
      ratio: 0.002,
      ariaChanged: true,
      files: { shot: 's.png', diff: 'd.png', ariaDiff: 'a.txt' },
    }),
    entry({
      key: 'feed/feed/many@phone',
      state: 'many',
      size: 'phone',
      status: 'flaky',
      retries: 1,
      shot: 'changed a lot',
      ratio: 0.2,
    }),
    entry({
      key: 'calls/c/none@desktop',
      group: 'calls',
      view: 'c',
      state: 'none',
      status: 'fail',
      failure: 'AssertionError: <no rows> & "quotes"\n  at x',
      shot: null,
      files: {},
    }),
    entry({
      key: 'calls/c/old@desktop',
      group: 'calls',
      view: 'c',
      state: 'old',
      status: 'quarantined',
      quarantine: 'slow (me)',
      shot: null,
    }),
    entry({ key: 'calls/c/fresh@desktop', group: 'calls', view: 'c', state: 'fresh', shot: 'new' }),
  ],
});

describe('tally', () => {
  it('counts states by status and pictures by verdict', () => {
    const t = tally(manifest().entries);
    assert.equal(t.states, 6);
    assert.equal(t.pass, 3);
    assert.equal(t.flaky, 1);
    assert.equal(t.fail, 1);
    assert.equal(t.quarantined, 1);
    assert.equal(t.same, 1);
    assert.equal(t.changed, 1);
    assert.equal(t['changed a lot'], 1);
    assert.equal(t.new, 1);
  });
});

describe('worst', () => {
  it('puts failed checks first, then pictures by how far they moved, and leaves out the same ones', () => {
    const keys = worst(manifest().entries).map((e) => e.key);
    assert.deepEqual(keys, [
      'calls/c/none@desktop',
      'feed/feed/many@phone',
      'feed/feed/empty@desktop',
      'calls/c/fresh@desktop',
    ]);
  });
});

describe('summary.md', () => {
  const text = summaryMarkdown(manifest());
  it('has a row per group and a total, with the group time', () => {
    assert.match(text, /\| feed \| 3 \| 2 \| 1 \| 0 \| 0 \| 1 \| 1 \| 1 \| 0 \| 0 \| 20 \|/);
    assert.match(text, /\| calls \| 3 \| 1 \| 0 \| 1 \| 1 \| 0 \| 0 \| 0 \| 1 \| 0 \| 5 \|/);
    assert.match(text, /\| \*\*all\*\* \| 6 \|/);
  });

  it('names the commits, what the world does not cover, and the cost', () => {
    assert.match(text, /WE abc123, executor def456, Chrome 156\.0/);
    assert.match(text, /Studio: two flows/);
    assert.match(text, /artifacts: 3\.0 MiB/);
    assert.match(text, /memory peak \(run and everything it started\): 2048 MiB/);
    assert.match(text, /workers: 1/);
  });

  it('lists the failure first under "Needs a look"', () => {
    assert.match(text, /## Needs a look\n\n- `calls\/c\/none@desktop`: check failed: AssertionError/);
    assert.match(text, /changed a lot \(20\.00 % of pixels\)/);
    assert.match(text, /changed \(0\.20 % of pixels\), text changed/);
  });
});

describe('junit.xml', () => {
  const xml = junitXml(manifest());
  it('has a case per state, a failure for the failed check, and a skip for the quarantined one', () => {
    assert.equal((xml.match(/<testcase /g) ?? []).length, 6);
    assert.match(xml, /tests="6" failures="1" skipped="1" time="61\.000"/);
    assert.match(xml, /<failure message="AssertionError: &lt;no rows&gt; &amp; &quot;quotes&quot;">/);
    assert.match(xml, /<skipped message="slow \(me\)"\/>/);
  });
});

describe('metrics.json', () => {
  const { metrics } = metricsJson(manifest());
  const find = (name, group) =>
    metrics.find((m) => m.metric === name && (group === undefined || m.params.group === group));
  it('names the metrics the perf record takes, each with the world', () => {
    for (const m of metrics) {
      assert.deepEqual(Object.keys(m).sort(), ['better', 'metric', 'params', 'unit', 'value']);
      assert.equal(m.params.world, 'world-v1');
    }
    assert.equal(find('views.states.total').value, 6);
    assert.equal(find('views.checks.failed').value, 1);
    assert.equal(find('views.checks.flaky').value, 1);
    assert.equal(find('views.shots.changed').value, 1);
    assert.equal(find('views.shots.changed_a_lot').value, 1);
    assert.equal(find('views.shots.new').value, 1);
    assert.equal(find('views.run.duration').value, 61);
  });

  it('has a duration for each group, and the memory peak and artifact size in bytes', () => {
    assert.equal(find('views.group.duration', 'feed').value, 20);
    assert.equal(find('views.group.duration', 'calls').value, 5);
    assert.equal(find('views.rss.peak').value, 2048 * 1024 * 1024);
    assert.equal(find('views.artifacts.size').value, 3 * 1024 * 1024);
  });
});

describe('report.html', () => {
  it('shows each state with its picture and links the diffs, and escapes what a failure says', () => {
    const html = reportHtml(manifest());
    assert.match(html, /<h2>feed<\/h2>/);
    assert.match(html, /<img loading="lazy" src="shots\/feed\/feed\/loaded@desktop\.png"/);
    assert.match(html, /<a href="d\.png">diff<\/a>/);
    assert.match(html, /<a href="a\.txt">text diff<\/a>/);
    assert.match(html, /&lt;no rows&gt; &amp; &quot;quotes&quot;/);
    assert.doesNotMatch(html, /<no rows>/);
  });
});

describe('writeReport', () => {
  it('writes the four files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'we-views-report-test-'));
    const files = writeReport({ dir, manifest: manifest() });
    assert.deepEqual(Object.keys(files).sort(), ['junit', 'metrics', 'report', 'summary']);
    assert.match(readFileSync(files.report, 'utf8'), /^<!doctype html>/);
    assert.match(readFileSync(files.summary, 'utf8'), /^# View run: world-v1/);
    assert.match(readFileSync(files.junit, 'utf8'), /^<\?xml/);
    assert.ok(JSON.parse(readFileSync(files.metrics, 'utf8')).metrics.length > 8);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('escape', () => {
  it('escapes the four characters and takes nothing as empty', () => {
    assert.equal(escape('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
    assert.equal(escape(undefined), '');
  });
});

describe('junit.xml for a removed state', () => {
  it('writes a skipped case, counted as skipped, for a baseline with no state', () => {
    const xml = junitXml({
      worldVersion: 'world-v1',
      durationMs: 1000,
      entries: [
        {
          key: 'g/v/gone@phone',
          group: 'g',
          view: 'v',
          state: 'gone',
          size: 'phone',
          status: 'skipped',
          shot: 'missing',
        },
      ],
    });
    assert.match(xml, /skipped="1"/);
    assert.match(xml, /<skipped message="[^"]+"\/>/);
  });
});
