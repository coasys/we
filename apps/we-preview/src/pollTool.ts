/**
 * Experiment (REAL-MOSS-DEMO.md): the poll tool, as its own Moss tool (applet), on Moss's real
 * `weave.semTrees` bus. `VITE_WEAVE_ROLE=poll-tool`.
 *
 * It owns the `Poll` shape, declares the operations `close` (author only, needs open) and `reopen`
 * (anyone, needs closed), and makes three polls when the bus has none. It applies the INVOKEs that
 * other tools (WE) put on the bus: the scope judges them again as owner and publishes a new version.
 * Its UI is plain DOM, so it is obvious which tool you are looking at.
 */
import { t, type Tree } from '@ad4m-spec/core';
import { createMossSemtreeScope } from '@ad4m-spec-local/moss';
import { POLL_SHAPE } from '@we/backend-scope';

import { connectWeave } from './platform/weaveBridge';

const operation = (name: string, from: string, to: string, by: string) =>
  t(
    'OPERATION',
    undefined,
    t('NAME', name),
    t('ON', 'Poll'),
    t('REQUIRES', `/POLL(STATUS="${from}")`),
    t('BY', by),
    t('ACTION', undefined, t('UPDATE', undefined, t('SET', undefined, t('STATUS', to)))),
  );

const one = (v: unknown) => (v as { values?: unknown[] } | undefined)?.values?.[0];

export async function startPollTool(root: HTMLElement) {
  root.innerHTML = '<p style="font:14px system-ui;padding:16px">Poll tool: connecting to Moss…</p>';
  const weave = await connectWeave();
  const scope = createMossSemtreeScope({
    services: weave.semTrees,
    appletId: weave.appletId,
    agent: weave.agent,
    topic: 'group',
  });
  const emit = (...c: Tree[]) => scope.send(t('EMIT', undefined, ...c));
  await emit(t('CREATE', undefined, POLL_SHAPE)); // registers POLL… and subscribes: the bus replays
  await new Promise((r) => setTimeout(r, 500));
  const mine = () => [...scope.pool.values()].filter((r) => r.shape === 'POLL' && r.source === weave.appletId);
  // Operations are not persisted on Moss's bus: declare them every start (idempotent per name).
  await emit(t('CREATE', undefined, operation('close', 'open', 'closed', 'author')));
  await emit(t('CREATE', undefined, operation('reopen', 'closed', 'open', 'anyone')));
  if (mine().length === 0) {
    for (const [q, s, n] of [
      ['Lunch at noon?', 'open', 7],
      ['Move the standup to 10:00?', 'open', 4],
      ['Adopt semtree views?', 'closed', 12],
    ] as const)
      await emit(t('CREATE', undefined, t('SHAPE', 'Poll'), t('QUESTION', q), t('STATUS', s), t('VOTES', n)));
  }
  (window as unknown as Record<string, unknown>).__pollTool = { scope, weave };

  const draw = () => {
    const rows = mine()
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((r) => {
        const f = (k: string) => one(r.fields.get(k));
        const st = String(f('status'));
        return `<tr><td>${f('question')}</td><td><b style="color:${st === 'open' ? '#2a7' : '#a52'}">${st}</b></td>
          <td>${f('votes')}</td><td>v${r.version}</td>
          <td><button data-vote="${r.id}">+1 vote</button></td><td style="color:#888">${r.id}</td></tr>`;
      })
      .join('');
    const log = scope.invocations
      .slice(-8)
      .reverse()
      .map(
        (i) =>
          `<li><code>${i.name}</code> on <code>${i.instance}</code> by <code>${i.by.slice(0, 22)}…</code> → ${i.outcome}</li>`,
      )
      .join('');
    root.innerHTML = `<div style="font:14px system-ui;padding:16px;max-width:900px">
      <h2 style="margin:0 0 4px">🗳️ Poll tool <small style="color:#888;font-weight:400">(a Moss tool; publishes Poll trees on weave.semTrees)</small></h2>
      <div style="color:#666;margin-bottom:12px">applet <code>${weave.appletId.slice(0, 16)}…</code> · agent <code>${weave.agent.slice(0, 24)}…</code> · operations on the bus: ${[...scope.ops.keys()].join(', ')}</div>
      <table cellpadding="6" style="border-collapse:collapse"><tr style="text-align:left;color:#666"><th>Question</th><th>Status</th><th>Votes</th><th>Version</th><th></th><th>id</th></tr>${rows}</table>
      <form id="new" style="margin:12px 0"><input name="q" placeholder="New poll question" size="40"> <button>Create poll</button></form>
      <h3 style="margin:16px 0 4px">Invocations received from other tools (judged and applied here)</h3><ul>${log || '<li style="color:#888">none yet</li>'}</ul></div>`;
    root.querySelectorAll<HTMLButtonElement>('button[data-vote]').forEach((b) => {
      b.onclick = async () => {
        const r = scope.pool.get(b.dataset.vote!)!;
        await emit(
          t(
            'UPDATE',
            undefined,
            t('INSTANCE', r.id),
            t('SET', undefined, t('VOTES', Number(one(r.fields.get('votes'))) + 1)),
          ),
        );
      };
    });
    (root.querySelector('#new') as HTMLFormElement).onsubmit = async (e) => {
      e.preventDefault();
      const q = String(new FormData(e.target as HTMLFormElement).get('q') || '').trim();
      if (q)
        await emit(t('CREATE', undefined, t('SHAPE', 'Poll'), t('QUESTION', q), t('STATUS', 'open'), t('VOTES', 0)));
    };
  };
  draw();
  weave.semTrees.onSemTreeData(() => setTimeout(draw, 50));
}
