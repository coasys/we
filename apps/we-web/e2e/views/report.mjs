/**
 * What a view run leaves for a person to read: `report.html`, `summary.md`, `junit.xml` and `metrics.json`,
 * made from the run's manifest (`Manifest` in `@we/e2e/shots`). Nothing here opens a browser or the
 * network: the report is one static page that opens from the file, with the pictures beside it.
 *
 * A state's `status` is its checks: `pass`, `flaky` (it failed and passed on the second go), `fail`,
 * `quarantined` (set aside by `quarantine.json`). Its `shot` is the picture's verdict: `same`, `changed`,
 * `changed a lot`, `new`, `missing`. Only `fail` fails the run; a picture never does.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SHOT_ORDER = ['changed a lot', 'changed', 'missing', 'new', 'same'];

/** The text escaped for HTML or XML. */
export function escape(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Counts of states by check status and of pictures by verdict, for `entries`. */
export function tally(entries) {
  const counts = {
    states: entries.length,
    pass: 0,
    flaky: 0,
    fail: 0,
    quarantined: 0,
    same: 0,
    changed: 0,
    'changed a lot': 0,
    new: 0,
    missing: 0,
  };
  for (const e of entries) {
    if (e.status in counts) counts[e.status] += 1;
    if (e.shot && e.shot in counts) counts[e.shot] += 1;
  }
  return counts;
}

/** The entries grouped by group name, in the order they were run. */
function byGroup(entries) {
  const groups = new Map();
  for (const e of entries) {
    if (!groups.has(e.group)) groups.set(e.group, []);
    groups.get(e.group).push(e);
  }
  return groups;
}

/** The items that need a person first: failed checks, then pictures by how far they moved. */
export function worst(entries, limit = 5) {
  const rank = (e) => {
    if (e.status === 'fail') return 0;
    const i = SHOT_ORDER.indexOf(e.shot);
    return i === 4 || i < 0 ? 99 : 1 + i;
  };
  return entries
    .filter((e) => rank(e) < 99)
    .sort((a, b) => rank(a) - rank(b) || (b.ratio ?? 0) - (a.ratio ?? 0))
    .slice(0, limit);
}

/** `summary.md`: the counts per group and the worst items. */
export function summaryMarkdown(manifest) {
  const { entries } = manifest;
  const lines = [];
  lines.push(`# View run: ${manifest.worldVersion}`, '');
  lines.push(
    `${entries.length} states at ${[...new Set(entries.map((e) => e.size))].join(' and ') || 'no size'}, ` +
      `${Math.round((manifest.durationMs ?? 0) / 1000)} s. ` +
      `WE ${manifest.weSha ?? 'unknown'}, executor ${manifest.executorSha ?? 'unknown'}, Chrome ${manifest.chrome ?? 'unknown'}.`,
    '',
  );
  lines.push(
    '| Group | States | Pass | Flaky | Fail | Quarantined | Same | Changed | Changed a lot | New | Missing | Seconds |',
  );
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const [group, list] of byGroup(entries)) {
    const t = tally(list);
    const seconds = Math.round((manifest.groups?.[group]?.durationMs ?? 0) / 1000);
    lines.push(
      `| ${group} | ${t.states} | ${t.pass} | ${t.flaky} | ${t.fail} | ${t.quarantined} | ${t.same} | ${t.changed} | ${t['changed a lot']} | ${t.new} | ${t.missing} | ${seconds} |`,
    );
  }
  const total = tally(entries);
  lines.push(
    `| **all** | ${total.states} | ${total.pass} | ${total.flaky} | ${total.fail} | ${total.quarantined} | ${total.same} | ${total.changed} | ${total['changed a lot']} | ${total.new} | ${total.missing} | ${Math.round((manifest.durationMs ?? 0) / 1000)} |`,
    '',
  );
  const top = worst(entries);
  if (top.length) {
    lines.push('## Needs a look', '');
    for (const e of top) {
      const what =
        e.status === 'fail'
          ? `check failed: ${(e.failure ?? '').split('\n')[0]}`
          : `${e.shot}${e.ratio != null ? ` (${(e.ratio * 100).toFixed(2)} % of pixels)` : ''}${e.ariaChanged ? ', text changed' : ''}`;
      lines.push(`- \`${e.key}\`: ${what}`);
    }
    lines.push('');
  }
  if (manifest.notCovered?.length) {
    lines.push('## Not covered by this world', '', ...manifest.notCovered.map((n) => `- ${n}`), '');
  }
  const cost = manifest.cost ?? {};
  lines.push('## Cost', '');
  lines.push(
    `- artifacts: ${cost.artifactBytes != null ? `${(cost.artifactBytes / 1024 / 1024).toFixed(1)} MiB` : 'unknown'}`,
  );
  lines.push(
    `- memory peak (run and everything it started): ${cost.memory?.peakTreeMb != null ? `${Math.round(cost.memory.peakTreeMb)} MiB` : 'unknown'}`,
  );
  lines.push(
    `- memory in use on the host, peak: ${cost.memory?.peakHostUsedMb != null ? `${Math.round(cost.memory.peakHostUsedMb)} MiB` : 'unknown'}`,
  );
  lines.push(`- workers: ${manifest.settings?.workers ?? 1} (groups run one after the other in one world)`, '');
  return lines.join('\n');
}

/** `junit.xml`: one test case per state and size; a failed check is a failure, a quarantined state is skipped. */
export function junitXml(manifest) {
  const { entries } = manifest;
  const total = tally(entries);
  const cases = entries
    .map((e) => {
      const attrs = `classname="${escape(`${e.group}.${e.view}`)}" name="${escape(`${e.state}@${e.size}`)}" time="${((e.durationMs ?? 0) / 1000).toFixed(3)}"`;
      if (e.status === 'fail')
        return `    <testcase ${attrs}><failure message="${escape((e.failure ?? '').split('\n')[0])}">${escape(e.failure ?? '')}</failure></testcase>`;
      if (e.status === 'quarantined' || e.status === 'skipped')
        return `    <testcase ${attrs}><skipped message="${escape(e.quarantine ?? (e.status === 'skipped' ? 'no state of this name; a baseline is left' : 'quarantined'))}"/></testcase>`;
      return `    <testcase ${attrs}/>`;
    })
    .join('\n');
  const time = ((manifest.durationMs ?? 0) / 1000).toFixed(3);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n  <testsuite name="we-views" tests="${entries.length}" failures="${total.fail}" skipped="${total.quarantined + entries.filter((e) => e.status === 'skipped').length}" time="${time}">\n${cases}\n  </testsuite>\n</testsuites>\n`;
}

/** `metrics.json`: the results file `scripts/perf/record` takes, `{ metrics: [...] }`. */
export function metricsJson(manifest) {
  const world = manifest.worldVersion;
  const total = tally(manifest.entries);
  const metric = (name, value, unit, better, params = {}) => ({
    metric: name,
    value,
    unit,
    better,
    params: { world, ...params },
  });
  const metrics = [
    metric('views.run.duration', Math.round((manifest.durationMs ?? 0) / 100) / 10, 's', 'lower'),
    metric('views.states.total', total.states, 'count', 'higher'),
    metric('views.checks.failed', total.fail, 'count', 'lower'),
    metric('views.checks.flaky', total.flaky, 'count', 'lower'),
    metric('views.shots.changed', total.changed, 'count', 'lower'),
    metric('views.shots.changed_a_lot', total['changed a lot'], 'count', 'lower'),
    metric('views.shots.new', total.new, 'count', 'lower'),
    metric('views.shots.missing', total.missing, 'count', 'lower'),
  ];
  for (const [group, info] of Object.entries(manifest.groups ?? {})) {
    metrics.push(metric('views.group.duration', Math.round(info.durationMs / 100) / 10, 's', 'lower', { group }));
  }
  const peak = manifest.cost?.memory?.peakTreeMb;
  if (peak != null) metrics.push(metric('views.rss.peak', Math.round(peak * 1024 * 1024), 'bytes', 'lower'));
  if (manifest.cost?.artifactBytes != null)
    metrics.push(metric('views.artifacts.size', manifest.cost.artifactBytes, 'bytes', 'lower'));
  return { metrics };
}

/** One state's cell of the report: its pictures at each size, the checks and the verdict. */
function cell(e) {
  const status =
    e.status === 'fail' ? 'fail' : e.shot === 'changed a lot' ? 'lot' : e.shot === 'changed' ? 'changed' : e.status;
  const img = e.files?.shot
    ? `<a href="${escape(e.files.shot)}"><img loading="lazy" src="${escape(e.files.shot)}" alt="${escape(e.key)}"></a>`
    : '<div class="none">no picture</div>';
  const diff = e.files?.diff ? ` <a href="${escape(e.files.diff)}">diff</a>` : '';
  const aria = e.ariaChanged ? ` <a href="${escape(e.files?.ariaDiff ?? '#')}">text diff</a>` : '';
  const ratio = e.ratio != null ? ` ${(e.ratio * 100).toFixed(2)} %` : '';
  const failure = e.failure ? `<pre>${escape(e.failure)}</pre>` : '';
  const flaky = e.retries ? ' (retried)' : '';
  return `<td class="${status}"><div class="size">${escape(e.size)}</div>${img}<div class="meta"><b>${escape(e.status)}${flaky}</b> · ${escape(e.shot ?? 'no picture')}${ratio}${diff}${aria}</div>${failure}</td>`;
}

/** `report.html`: rows are views, columns are states, each cell holds the picture at a size. */
export function reportHtml(manifest) {
  const sections = [];
  for (const [group, list] of byGroup(manifest.entries)) {
    const views = new Map();
    for (const e of list) {
      if (!views.has(e.view)) views.set(e.view, { component: e.component, states: new Map() });
      const v = views.get(e.view);
      if (!v.states.has(e.state)) v.states.set(e.state, []);
      v.states.get(e.state).push(e);
    }
    const rows = [...views].map(([view, v]) => {
      const cells = [...v.states]
        .map(
          ([state, bySize]) =>
            `<td class="state"><h4>${escape(state)}</h4><table><tr>${bySize.map(cell).join('')}</tr></table></td>`,
        )
        .join('');
      return `<tr><th><div>${escape(view)}</div><small>${escape(v.component)}</small></th>${cells}</tr>`;
    });
    sections.push(`<section><h2>${escape(group)}</h2><table class="group">${rows.join('\n')}</table></section>`);
  }
  const t = tally(manifest.entries);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>View run ${escape(manifest.worldVersion)}</title>
<style>
body{font:14px system-ui,sans-serif;margin:16px;color:#222}
table.group{border-collapse:collapse;width:100%}
table.group>tbody>tr>th{width:140px;text-align:left;vertical-align:top;padding:8px}
td.state{vertical-align:top;border:1px solid #ddd;padding:8px}
td.state table td{vertical-align:top;padding:4px;border:2px solid transparent}
td.fail{border-color:#c0392b!important}td.lot{border-color:#e67e22!important}td.changed{border-color:#f1c40f!important}td.new{border-color:#3498db!important}
img{max-width:320px;max-height:240px;display:block;border:1px solid #ccc}
.size{font-weight:bold;text-transform:uppercase;font-size:11px}.meta{font-size:12px;margin-top:4px}pre{max-width:320px;white-space:pre-wrap;color:#c0392b;font-size:11px}
</style></head><body>
<h1>View run: ${escape(manifest.worldVersion)}</h1>
<p>${t.states} states · pass ${t.pass} · flaky ${t.flaky} · fail ${t.fail} · quarantined ${t.quarantined} · same ${t.same} · changed ${t.changed} · changed a lot ${t['changed a lot']} · new ${t.new} · missing ${t.missing}</p>
${sections.join('\n')}
</body></html>
`;
}

/** Writes the four files into `dir`; resolves with their paths. */
export function writeReport({ dir, manifest }) {
  mkdirSync(dir, { recursive: true });
  const files = {
    report: join(dir, 'report.html'),
    summary: join(dir, 'summary.md'),
    junit: join(dir, 'junit.xml'),
    metrics: join(dir, 'metrics.json'),
  };
  writeFileSync(files.report, reportHtml(manifest));
  writeFileSync(files.summary, summaryMarkdown(manifest));
  writeFileSync(files.junit, junitXml(manifest));
  writeFileSync(files.metrics, `${JSON.stringify(metricsJson(manifest), null, 2)}\n`);
  return files;
}
