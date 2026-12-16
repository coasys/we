/**
 * Experiment (SEMTREE-VIEW.md): the Moss "poll" tool and the semtree VIEW that lists its polls.
 *
 * The tool is an in-process stand-in (ad4m-spec's `scope-moss-semtree`, local branch, not a package
 * dependency): the caller hands the module in, so neither this file nor the bundle depends on it.
 * The tool owns the `Poll` shape and declares `close`/`reopen` as OPERATIONs with guards; WE only
 * reads, asks CAN and sends INVOKE.
 */
import { t, type Tree } from '@ad4m-spec/core';

export const POLL_SHAPE: Tree = t(
  'SHAPE',
  undefined,
  t('NAME', 'Poll'),
  t('PROPERTY', undefined, t('NAME', 'question'), t('TYPE', 'string'), t('REQUIRED')),
  t('PROPERTY', undefined, t('NAME', 'status'), t('TYPE', 'string')),
  t('PROPERTY', undefined, t('NAME', 'votes'), t('TYPE', 'integer')),
);

/** The same shape as WE declares it (entity manifest), so its entity layer reads Poll rows. */
export const POLL_MANIFEST = {
  entities: {
    Poll: {
      properties: { question: { type: 'string' }, status: { type: 'string' }, votes: { type: 'number' } },
      relations: {},
    },
  },
};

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

/** The view, in semtree: one ASK, one layout of WE catalog elements, actions through CAN. */
export const POLLS_VIEW: Tree = t(
  'VIEW',
  undefined,
  t('NAME', 'Polls'),
  t('DESCRIPTION', 'Polls from the Moss poll tool, as a semtree VIEW'),
  t('ASK', undefined, t('SEMTREX', '/POLL(<q:QUESTION>,<s:STATUS>,<n:VOTES?>){order:-votes}'), t('LIVE')),
  t(
    'LAYOUT',
    undefined,
    t(
      'EL',
      undefined,
      t('TYPE', 'Column'),
      t('PROP', undefined, t('NAME', 'gap'), t('VALUE', '300')),
      t('PROP', undefined, t('NAME', 'maxWidth'), t('VALUE', '640px')),
      t(
        'EL',
        undefined,
        t('TYPE', 'we-text'),
        t('PROP', undefined, t('NAME', 'variant'), t('VALUE', 'heading')),
        t('TEXT', 'Polls'),
      ),
      t(
        'EL',
        undefined,
        t('TYPE', 'Card'),
        t('EACH'),
        t('PROP', undefined, t('NAME', 'p'), t('VALUE', '400')),
        t(
          'EL',
          undefined,
          t('TYPE', 'Row'),
          t('PROP', undefined, t('NAME', 'gap'), t('VALUE', '300')),
          t('PROP', undefined, t('NAME', 'ay'), t('VALUE', 'center')),
          t(
            'EL',
            undefined,
            t('TYPE', 'we-text'),
            t('PROP', undefined, t('NAME', 'fontWeight'), t('VALUE', 'semibold')),
            t('BIND', 'q'),
          ),
          t('EL', undefined, t('TYPE', 'we-badge'), t('BIND', 's')),
          t(
            'EL',
            undefined,
            t('TYPE', 'we-text'),
            t('PROP', undefined, t('NAME', 'color'), t('VALUE', 'text-muted')),
            t('BIND', 'n'),
            t('TEXT', ' votes'),
          ),
          t(
            'EL',
            undefined,
            t('TYPE', 'we-button'),
            t('CAN', 'close'),
            t('PROP', undefined, t('NAME', 'size'), t('VALUE', 'sm')),
            t('PROP', undefined, t('NAME', 'ml'), t('VALUE', 'auto')),
            t('ON', undefined, t('EVENT', 'click'), t('INVOKE', 'close')),
            t('TEXT', 'Close'),
          ),
          t(
            'EL',
            undefined,
            t('TYPE', 'we-button'),
            t('CAN', 'reopen'),
            t('PROP', undefined, t('NAME', 'size'), t('VALUE', 'sm')),
            t('PROP', undefined, t('NAME', 'variant'), t('VALUE', 'ghost')),
            t('PROP', undefined, t('NAME', 'ml'), t('VALUE', 'auto')),
            t('ON', undefined, t('EVENT', 'click'), t('INVOKE', 'reopen')),
            t('TEXT', 'Reopen'),
          ),
        ),
      ),
    ),
  ),
);

type MossModule = {
  InProcessSemTreeHost: new (o: { matchBy: 'label' }) => { services(applet: string): unknown };
  createMossSemtreeScope: (o: { services: unknown; appletId: string; agent: string; topic: string }) => unknown;
};
type MossScope = { send(t: Tree): Promise<Tree> } & Record<string, unknown>;

/**
 * A Moss group with the poll tool in it, three polls made by `agent`, and WE's own scope on the same
 * group topic (which learns the operations from the bus). WE's scope is the dataset scope.
 */
export async function startMossPollGroup(moss: MossModule, agent: string) {
  const host = new moss.InProcessSemTreeHost({ matchBy: 'label' });
  const pollTool = moss.createMossSemtreeScope({
    services: host.services('poll-tool'),
    appletId: 'poll-tool',
    agent,
    topic: 'group',
  }) as MossScope;
  const emit = (...c: Tree[]) => pollTool.send(t('EMIT', undefined, ...c));
  await emit(t('CREATE', undefined, POLL_SHAPE));
  await emit(t('CREATE', undefined, operation('close', 'open', 'closed', 'author')));
  await emit(t('CREATE', undefined, operation('reopen', 'closed', 'open', 'anyone')));
  for (const [q, s, n] of [
    ['Lunch at noon?', 'open', 7],
    ['Move the standup to 10:00?', 'open', 4],
    ['Adopt semtree views?', 'closed', 12],
  ] as const) {
    await emit(t('CREATE', undefined, t('SHAPE', 'Poll'), t('QUESTION', q), t('STATUS', s), t('VOTES', n)));
  }
  const we = moss.createMossSemtreeScope({
    services: host.services('we'),
    appletId: 'we',
    agent,
    topic: 'group',
  }) as MossScope;
  return { host, pollTool, we };
}
