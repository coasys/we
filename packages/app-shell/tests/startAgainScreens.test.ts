/**
 * "Start again" on the screens of WE's own shell where a person can get stuck: the boot failure
 * ("Could not reach your data") and the base fallback's offline and connection screens. Each keeps
 * its "Try again" and gains one "Start again", bound to the one action of its store.
 */
import { baseFallback, signInForm } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

interface Node {
  id?: string;
  type?: string;
  props?: Record<string, unknown>;
  children?: unknown[];
}

function nodes(root: unknown): Node[] {
  const out: Node[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    if ('type' in value) out.push(value as Node);
    Object.values(value).forEach(walk);
  };
  walk(root);
  return out;
}

const labelled = (root: unknown, label: string) =>
  nodes(root).filter(
    (n) =>
      n.type === 'we-button' && (n.props?.text === label || JSON.stringify(n.children ?? []).includes(`"${label}"`)),
  );

describe('Start again, in the shell', () => {
  it('is on the wait for the Connect window, only while the connector waits on the person', () => {
    const waiting = nodes(signInForm).find(
      (n) =>
        n.type === '$if' && (n.props?.condition as { $?: string })?.$ === "session.signInStep == 'waitingOnPerson'",
    );
    expect(waiting).toBeDefined();
    const [again, ...rest] = labelled(waiting, 'Start again');
    expect(rest).toEqual([]);
    expect(again.props).toMatchObject({ variant: 'outline', onClick: { $invoke: 'weApp.session.changeHost' } });
    expect(JSON.stringify(waiting)).toContain('session.signIn.title');
    // An ordinary start says none of it.
    const starting = nodes(signInForm).find(
      (n) => n.type === '$if' && (n.props?.condition as { $?: string })?.$ === "session.signInStep == 'starting'",
    );
    expect(labelled(starting, 'Start again')).toEqual([]);
    expect(JSON.stringify(starting)).not.toContain('waitingOn');
  });

  it('sits beside Try again on the boot failure, bound to the session store', () => {
    const failure = nodes(signInForm).find(
      (n) => n.type === '$if' && (n.props?.condition as { $?: string })?.$ === "session.signInStep == 'failed'",
    );
    expect(failure).toBeDefined();
    const [retry] = labelled(failure, 'Try again');
    const [again, ...rest] = labelled(failure, 'Start again');
    expect(rest).toEqual([]);
    expect(retry.props?.onClick).toEqual({ $invoke: 'weApp.session.retryBoot' });
    expect(again.props).toMatchObject({ variant: 'outline', onClick: { $invoke: 'weApp.session.changeHost' } });
  });

  it('is on the fallback’s offline screen, bound to the base store', () => {
    const offline = nodes(baseFallback).find((n) => n.id === 'chrome__offline');
    // Its Try again says "Start …" for a stopped backend, so it is found by what it invokes.
    const retries = nodes(offline).filter(
      (n) => n.type === 'we-button' && JSON.stringify(n.props?.onClick) === '{"$invoke":"weApp.start.retry"}',
    );
    expect(retries).toHaveLength(1);
    const again = labelled(offline, 'Start again');
    expect(again).toHaveLength(1);
    expect(again[0].props).toMatchObject({ variant: 'outline', onClick: { $invoke: 'weApp.start.startAgain' } });
  });

  it('is on the fallback’s connection screen, shown only with an error', () => {
    const choice = nodes(baseFallback).find((n) => n.id === 'chrome__connect');
    const gate = nodes(choice).find((n) => n.type === '$if' && JSON.stringify(n.props?.then).includes('Start again'));
    expect((gate?.props?.condition as { $: string }).$).toBe("weApp.start.error != ''");
    expect(labelled(choice, 'Start again')[0].props?.onClick).toEqual({ $invoke: 'weApp.start.startAgain' });
  });

  it('is never disabled: it reloads, so it is the way out of a request that never answers', () => {
    const all = [...labelled(baseFallback, 'Start again'), ...labelled(signInForm, 'Start again')];
    expect(all.length).toBeGreaterThan(0);
    for (const button of all) expect(button.props?.disabled).toBeUndefined();
  });

  it('is not on the executor failure, which a forgotten connection cannot mend', () => {
    const failed = nodes(baseFallback).find((n) => n.id === 'chrome__executor-failed');
    expect(labelled(failed, 'Start again')).toEqual([]);
  });
});
