import { describe, expect, it } from 'vitest';

import { hostedUsersSection, sendSection, walletSection } from '../../templates/shell/src/HostingSettings.schema';

/** The deepest record under `root` whose serialized form contains `needle` — a leaf-owner. */
const find = (root: unknown, needle: string): Record<string, unknown> | undefined => {
  if (Array.isArray(root)) return root.map((n) => find(n, needle)).find(Boolean);
  if (root === null || typeof root !== 'object') return undefined;
  const record = root as Record<string, unknown>;
  if (!JSON.stringify(record).includes(needle)) return undefined;
  return (
    Object.values(record)
      .map((n) => find(n, needle))
      .find(Boolean) ?? record
  );
};

/** Every element child whose serialization contains `needle`, at any depth. */
const childrenOf = (node: unknown, needle: string): unknown[] => {
  const found: unknown[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return void n.forEach(walk);
    if (n === null || typeof n !== 'object') return;
    for (const value of Object.values(n as Record<string, unknown>)) walk(value);
    const children = (n as Record<string, unknown>).children;
    if (Array.isArray(children)) {
      for (const child of children) if (JSON.stringify(child).includes(needle)) found.push(child);
    }
  };
  walk(node);
  return found;
};

describe('the hosted users section', () => {
  it('keeps the credits editor open on a refusal, closing only on done or a stale refusal', () => {
    const onClick = find(hostedUsersSection, 'weApp.runtime.hostingSetUserCredits');
    expect(onClick?.$invoke).toBe('weApp.runtime.hostingSetUserCredits');
    // Done closes the editor; a refusal closes it only for `why: 'stale'` — the values on the
    // rows are then current. Any other refusal keeps what was typed.
    expect(onClick?.onSuccess).toEqual([
      { $setLocal: 'hostingCreditsFor', value: '' },
      { $setLocal: 'hostingUserError', value: '' },
    ]);
    expect(JSON.stringify(onClick?.onRefused)).toContain("result.why == 'stale'");
    expect(JSON.stringify(onClick?.onRefused)).toContain('hostingCreditsFor');
  });

  it('carries its own error line for a refused per-user change, fed from the refusal’s message', () => {
    const schema = JSON.stringify(hostedUsersSection);
    // Both per-user actions — the credits save and the free-access switch — record the refusal
    // into the section's own state, drawn as an alert inside it.
    expect(schema).toContain('hostingUserError');
    expect(schema).toContain('result.message');
    expect(schema).toContain('"type":"we-alert"');
    expect(childrenOf(hostedUsersSection, 'hostingUserError')).not.toHaveLength(0);
    for (const needle of ['weApp.runtime.hostingSetUserCredits', 'weApp.runtime.hostingSetUserFreeAccess']) {
      const owners = childrenOf(hostedUsersSection, needle).filter((n) => JSON.stringify(n).includes('result.message'));
      expect(owners.length, needle).toBeGreaterThan(0);
    }
    // The page's step error lines stay outside: the section does not duplicate them.
    expect(schema).not.toContain('hostingWizard.stepErrors');
  });

  it('says "nobody signed up" only after a successful read, and names a failed one instead', () => {
    const schema = JSON.stringify(hostedUsersSection);
    expect(schema).toContain("weApp.runtime.hostingUsersRead == 'ok'");
    expect(schema).toContain("weApp.runtime.hostingUsersRead == 'failed'");
    expect(schema).toContain('Nobody has signed up yet.');
    expect(schema).toContain('could not be read');
  });

  it('recommends the signup address only once verified on this connection', () => {
    // The hint sits behind `when('weApp.runtime.hostingReachability.verified', …)`.
    const gated = childrenOf(hostedUsersSection, 'People sign up at').find((n) =>
      JSON.stringify(n).includes('weApp.runtime.hostingReachability.verified'),
    );
    expect(gated).toBeDefined();
    expect(JSON.stringify(hostedUsersSection)).not.toContain('hostingReachability.settled');
  });

  it('says what the free-access switch does under host-wide free mode', () => {
    const schema = JSON.stringify(hostedUsersSection);
    expect(schema).toContain('weApp.runtime.hostingFreeAccess && count(weApp.runtime.hostingUserRows)');
    expect(schema).toContain('account’s own flag');
  });
});

describe('the send card', () => {
  it('binds a typed SEND to the review it was typed under', () => {
    /*
      The confirm field is shared local state: a review that replaced the one on screen — a second
      Send now press included — left the old keystrokes standing under a SEND button that would send
      the new review. The field records which review its typing is for, and the button refuses
      anything else's.
    */
    const schema = JSON.stringify(sendSection);
    expect(schema).toContain('hostingTransferConfirmFor');
    // Each keystroke re-stamps the field's binding to the review on screen…
    const stamps =
      schema.match(
        /\$setLocal":"hostingTransferConfirmFor","value":\{"\$":"weApp\.runtime\.hostingTransferReview"\}/g,
      ) ?? [];
    expect(stamps.length).toBeGreaterThan(0);
    // …the SEND button only fires while the typing still names the current review…
    expect(schema).toContain('local.hostingTransferConfirmFor != weApp.runtime.hostingTransferReview');
    // …and both firing and cancelling clear the binding with the field.
    const clears = schema.match(/\$setLocal":"hostingTransferConfirmFor","value":""/g) ?? [];
    expect(clears.length).toBeGreaterThanOrEqual(2);
  });

  it('drops the review and the typed SEND whenever a control changes the recipient', () => {
    // The payout shortcut, each hosted-user pick and the field itself all carry the same guard: a
    // kept review under a changed recipient would send somewhere else.
    for (const needle of ['hostingPayoutAddress', 'payee.email', 'event.detail']) {
      const owners = childrenOf(sendSection, 'hostingCancelTransfer').filter((n) => JSON.stringify(n).includes(needle));
      expect(owners.length, needle).toBeGreaterThan(0);
    }
    const cancels = JSON.stringify(sendSection).match(/hostingCancelTransfer/g) ?? [];
    expect(cancels.length).toBeGreaterThanOrEqual(3);
    const schema = JSON.stringify(sendSection);
    // Each shortcut compares the review's own resolved recipient — the draft field was already
    // overwritten by then, so comparing it would keep a stale review.
    for (const condition of [
      'weApp.runtime.hostingTransferRecipient != weApp.runtime.hostingPayoutAddress',
      'weApp.runtime.hostingTransferRecipient != payee.walletAddress',
    ]) {
      expect(schema).toContain(condition);
    }
  });
});

describe('the wallet card', () => {
  it('reads an entry’s direction by name, unknown included, before “from”/“to”', () => {
    const schema = JSON.stringify(walletSection);
    expect(schema).toContain("entry.direction == 'in'");
    expect(schema).toContain("entry.direction == 'out'");
    expect(schema).toContain('"tag":"p"');
  });

  it('shows the In/Out totals only once a history page has been read', () => {
    /*
      `incoming`/`outgoing` are totals over the loaded page — before the first read they are `0.00`,
      which reads as "nothing moved" rather than "not asked yet". The sentence sits behind
      `historyRead` so an unread wallet says so instead of showing zeros.
    */
    const gated = childrenOf(walletSection, 'historyRead').filter(
      (n) => (n as { type?: string }).type === '$if' && JSON.stringify(n).includes('incoming.total'),
    );
    expect(gated).toHaveLength(1);
    // And it is the only copy of the totals line: nothing draws it ungated.
    const schema = JSON.stringify(walletSection);
    const sentences = schema.match(/In: \$\{weApp\.runtime\.hostingWalletView\.incoming\.total\}/g) ?? [];
    expect(sentences).toHaveLength(1);
  });
});

describe('what the send form asks for', () => {
  it('asks for a Unyt wallet address or a hosted user’s email, never an agent key', () => {
    const text = JSON.stringify(sendSection);
    expect(text).toContain('Recipient (Unyt wallet address or hosted user’s email)');
    // The payout field's hint is the ledger's own address hint (`Paste ${addressHint}.`).
    expect(text).toContain('Paste ${weApp.runtime.hostingLedger.addressHint');
    expect(text.toLowerCase()).not.toContain('agent key');
  });
});
