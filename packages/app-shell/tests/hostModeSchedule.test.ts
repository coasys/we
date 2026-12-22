import { evaluateExpression, getFunction, parseExpression } from '@we/schema-shared';
import { hostModeTemplate } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

/** The Wallet page's schedule sentence leaves out the "waits for you above" clause when no maximum is set. */
function scheduleExpression(): string {
  let found = '';
  const walk = (node: unknown) => {
    if (found || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    const expr = (node as { $?: unknown }).$;
    if (typeof expr === 'string' && expr.startsWith("'Every day at '")) found = expr;
    else Object.values(node).forEach(walk);
  };
  walk(hostModeTemplate);
  return found;
}

const sentence = (maxAmount: string) =>
  evaluateExpression(parseExpression(scheduleExpression()), {
    root: (name: string) =>
      name === 'weApp'
        ? {
            bound: true,
            value: {
              runtime: { hostingPayout: { timesLocal: '02:00', keepBalance: '2.00', minAmount: '5.00', maxAmount } },
            },
          }
        : { bound: false, value: undefined },
    call: (name: string, args: unknown[]) => getFunction(name)?.impl(args, {} as never),
  });

describe('host mode payout schedule sentence', () => {
  it('names the maximum when one is set', () => {
    expect(sentence('50.00')).toBe(
      'Every day at 02:00 (your time). Keeps 2.00 on the node, skips a payout smaller than 5.00, and waits for you above 50.00.',
    );
  });
  it('leaves the clause out when no maximum is set', () => {
    expect(sentence('')).toBe(
      'Every day at 02:00 (your time). Keeps 2.00 on the node, skips a payout smaller than 5.00.',
    );
  });
});

// ── The payout card's structure ──────────────────────────────────────────────

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[]; [k: string]: unknown };

/** Every node under `root` (the whole template by default) for which `pred` holds. */
function nodesWhere(pred: (n: Node) => boolean, root: unknown = hostModeTemplate): Node[] {
  const out: Node[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    const o = node as Node;
    if (pred(o)) out.push(o);
    Object.values(o).forEach(walk);
  };
  walk(root);
  return out;
}

/** One page of the host template, by its route. */
const route = (path: string) =>
  ((hostModeTemplate.routes ?? []) as Node[]).find((r) => (r as { path?: string }).path === path);
/** The condition string of an `$if` node. */
const condition = (n: Node) => String((n.props?.condition as { $?: string })?.$ ?? '');
const ifsUnder = (text: string, root?: unknown) =>
  nodesWhere((n) => n.type === '$if' && condition(n).includes(text), root);

const buttonsNamed = (label: string) => nodesWhere((n) => n.type === 'we-button' && (n.children ?? []).includes(label));
/** The action lists of an $invoke handler token, keyed by callback name. */
const callbacks = (onClick: unknown) => (onClick ?? {}) as { onSuccess?: unknown[] };
const ifsWith = (text: string) => ifsUnder(text);

describe('host mode payout card', () => {
  it('closes the address and schedule editors only once the save committed', () => {
    const [saveAddress] = buttonsNamed('Save address');
    const [saveSchedule] = buttonsNamed('Save schedule');
    for (const [save, local] of [
      [saveAddress, 'hostPayoutChanging'],
      [saveSchedule, 'hostPayoutScheduling'],
    ] as const) {
      // The invoke itself is the handler — nothing beside it may close the editor.
      expect(Array.isArray(save.props?.onClick)).toBe(false);
      const onSuccess = callbacks(save.props?.onClick).onSuccess ?? [];
      const gate = (onSuccess[0] as { $if?: { condition: { $: string }; then: { $setLocal: string }[] } }).$if;
      expect(gate?.condition.$).toBe('result');
      expect(gate?.then.map((a) => a.$setLocal)).toContain(local);
      expect(JSON.stringify(onSuccess)).toContain(`"$setLocal":"${local}","value":false`);
    }
  });

  it('sends the stored times only when the times field was edited', () => {
    const [saveSchedule] = buttonsNamed('Save schedule');
    const invoke = saveSchedule.props?.onClick as { args?: { $: string }[] };
    // Edited means changed since the editor opened, not since the stored times were last read —
    // they may themselves move (a poll, another save) while the editor sits.
    expect(invoke.args?.[0].$).toBe(
      'local.hostPayoutTimes == local.hostPayoutTimesOpen ? null : local.hostPayoutTimes',
    );
    const [edit] = buttonsNamed('Edit schedule');
    expect(JSON.stringify(edit.props?.onClick)).toContain('"$setLocal":"hostPayoutTimesOpen"');
    expect(JSON.stringify(route('/wallet')?.$localState)).toContain('"hostPayoutTimesOpen"');
  });

  it('says "No payouts yet" only once the log has been read', () => {
    const hinted = nodesWhere((n) => (n.children ?? []).includes('No payouts yet.'));
    expect(hinted).toHaveLength(1);
    expect(ifsWith('logRead && !count(weApp.runtime.hostingPayout.log)')).toHaveLength(1);
  });

  it('gates the payout confirmation on the settings being a current read', () => {
    const buttons = buttonsNamed('Pay out now');
    expect(buttons).toHaveLength(2);
    for (const b of buttons) expect(JSON.stringify(b.props?.disabled)).toContain('configFresh');
    expect(ifsWith('!weApp.runtime.hostingPayout.configFresh')).toHaveLength(1);
  });

  it('says the probe is still out until it answers — not that payout is unsupported', () => {
    // A pending probe is not "not supported": before the node answered, the page read the default
    // sentence and claimed a feature missing that might only be slow to check.
    const schema = JSON.stringify(hostModeTemplate);
    expect(schema).toContain('Checking whether this node offers automatic payout…');
    expect(schema).toContain('probeAnswered');
    expect(schema).toContain('probeFailed');
  });

  it('disables Send now on a zero or unknown balance, and says which it is', () => {
    /*
      `balanceAmount` is a string — `!balanceAmount` and `balanceAmount > 0` are different gates,
      and the first lets a `0` through to a review that cannot send. The button's disabled asks the
      numeric question, and the zero case gets its own line beside the unread-balance one.
    */
    const [sendNow] = buttonsNamed('Send now');
    const disabled = JSON.stringify(sendNow.props?.disabled);
    expect(disabled).toContain('!(weApp.runtime.hostingDashboard.balanceAmount > 0)');
    const schema = JSON.stringify(hostModeTemplate);
    expect(schema).toContain('The wallet balance is zero — nothing to send.');
    expect(schema).toContain('The wallet has no balance yet, so there is nothing to send.');
  });

  it('carries the config revision the schedule editor opened on into its save', () => {
    /*
      A schedule save is a compare-and-set on the read the editor was built from: `hostPayoutRev`
      is stamped when the editor opens and sent as the fifth argument, so the store can refuse a
      save the node's settings have moved under.
    */
    const [edit] = buttonsNamed('Edit schedule');
    expect(JSON.stringify(edit.props?.onClick)).toContain('"$setLocal":"hostPayoutRev"');
    const [save] = buttonsNamed('Save schedule');
    const invoke = save.props?.onClick as { args?: unknown[] };
    expect(invoke.args).toHaveLength(5);
    expect(invoke.args?.[4]).toEqual({ $: 'local.hostPayoutRev' });
    expect(JSON.stringify(route('/wallet')?.$localState)).toContain('"hostPayoutRev":{"type":"number"');
  });

  it('re-binds the pay-now confirmation to any config that has moved under it', () => {
    /*
      The armed confirmation used to compare address and keep-balance fields — a poll returning the
      same pair kept it armed while other settings had moved. `revision` moves on any change the
      node's answer carries, so the confirm and the re-open check both key on it.
    */
    const schema = JSON.stringify(hostModeTemplate);
    expect(schema).toContain('weApp.runtime.hostingPayout.revision != local.hostPayNowRev');
    expect(schema).toContain('weApp.runtime.hostingPayout.revision == local.hostPayNowRev');
    expect(schema).toContain('"$setLocal":"hostPayNowRev"');
    // The fields it used to compare are gone from the page's local state and the armed check.
    expect(schema).not.toContain('hostPayNowAddress');
    expect(schema).not.toContain('hostPayNowKeep');
    expect(JSON.stringify(route('/wallet')?.$localState)).toContain('"hostPayNowRev":{"type":"number"');
  });

  it('embeds the readable wallet, whose history is in local time: no UTC list is left', () => {
    const wallet = route('/wallet');
    expect(
      nodesWhere(
        (n) =>
          n.type === '$each' &&
          String((n.props?.items as { $?: string })?.$ ?? '').includes('hostingWalletView.entries'),
        wallet,
      ),
    ).toHaveLength(1);
    expect(JSON.stringify(wallet)).not.toContain('UTC)');
  });
});

describe('host mode dashboard and pages', () => {
  it('says "No balance yet" only once the node answered, and a spinner until then', () => {
    // Nico, 12-22: right after a start the Wallet page said "No balance yet" over a wallet with HF.
    const says = (text: string) => ifsWith('balanceStatus').filter((n) => JSON.stringify(n.props?.then).includes(text));
    for (const none of ['No balance yet', 'The wallet has no balance yet']) {
      expect(says(none).length).toBeGreaterThan(0);
      for (const n of says(none)) expect(condition(n)).toContain("balanceStatus == 'ok'");
    }
    // Mode card and stat on both dashboard routes, the payout card, and the wallet card on Wallet and Node.
    expect(says('Loading balance…')).toHaveLength(7);
    for (const n of says('Loading balance…')) {
      expect(condition(n)).toContain("balanceStatus == 'idle'");
      expect(JSON.stringify(n.props?.then)).toContain('"name":"spinner"');
    }
    expect(says('Trying again…')).toHaveLength(7);
  });

  it('shows the user counts and empty states only once the users read answered', () => {
    const gated = ifsWith('usersRead').map((n) => JSON.stringify(n.props?.then));
    expect(gated.some((t) => t.includes('Hosted users'))).toBe(true);
    expect(gated.some((t) => t.includes('Nobody is online right now.'))).toBe(true);
    // The embedded users section says nobody signed up only after the read: no flash on Users.
    expect(
      ifsWith('hostingUsersRead').some(
        (n) =>
          condition(n).includes('!count(weApp.runtime.hostingUserRows)') &&
          JSON.stringify(n).includes('Nobody has signed up yet.'),
      ),
    ).toBe(true);
    // The two user stats are themselves the gated block — once per dashboard page route ('/' and '*').
    expect(
      ifsWith('usersRead').filter((n) => condition(n) === 'weApp.runtime.hostingDashboard.usersRead'),
    ).toHaveLength(4);
  });

  it('calls the dashboard clear only once the reads behind it answered', () => {
    /*
      'Nothing needs attention' sat behind `!count(attention)` alone — an empty attention list while
      the users read was still out, or after it failed, drew the all-clear over a read that had said
      nothing. The sentence now waits on `usersRead`, a read failure gets its own line, and the
      unanswered case says it is still reading.
    */
    const allClear = nodesWhere(
      (n) => n.type === '$if' && JSON.stringify(n.props?.then).includes('Nothing needs attention.'),
    );
    expect(allClear.length).toBeGreaterThan(0);
    for (const n of allClear) {
      const cond = condition(n);
      expect(cond).toContain('usersRead');
      expect(cond).toContain('!weApp.runtime.hostingWizard.stepErrors.dashboard');
    }
    const schema = JSON.stringify(hostModeTemplate);
    expect(schema).toContain('Could not read this node yet:');
    expect(schema).toContain('Reading this node…');
  });

  it('surfaces the shared hosting error and progress on Wallet and Prices', () => {
    for (const path of ['/wallet', '/prices']) {
      const page = route(path);
      // hostingError is wiring-only; the pages draw each step error and the progress line.
      expect(
        nodesWhere(
          (n) =>
            n.type === '$each' &&
            String((n.props?.items as { $?: string })?.$ ?? '').includes('hostingWizard.stepErrors'),
          page,
        ),
      ).toHaveLength(1);
      expect(ifsUnder('weApp.runtime.hostingWizard.progress', page).length).toBeGreaterThanOrEqual(1);
    }
  });
});
