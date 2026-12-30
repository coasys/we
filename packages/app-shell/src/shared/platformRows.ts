/**
 * The platform's answers, worded for a screen.
 *
 * The platform counts in micro-credits (one credit is 1 000 000 micro) and names plans and packs by
 * id only. A person sees credits, never micro, and a plan's id read as plain words.
 *
 * No prices are shown: the catalog carries none, and what a plan costs and what it is called are a
 * product decision that is still open. When it is made, the catalog gets a name and a price and the
 * plan cards show them where `planName` and `planCardRows` read the id now.
 */

const MICRO = 1_000_000;

/** Whole or two-decimal credits, with a thousands separator: `1,250`, `0.5`. */
function number(credits: number): string {
  const rounded = Math.round(credits * 100) / 100;
  return rounded.toLocaleString('en', { maximumFractionDigits: 2 });
}

/** `1 credit`, `1,250 credits`. Never micro. */
export function credits(micro: number): string {
  const value = Math.abs(micro) / MICRO;
  return `${number(value)} ${number(value) === '1' ? 'credit' : 'credits'}`;
}

/** `+500 credits` or `−3 credits`, for the entries list. */
export function signedCredits(micro: number): string {
  return `${micro < 0 ? '−' : '+'}${credits(micro)}`;
}

/** A plan's id as words: `pro_monthly` is `Pro monthly`. */
export function planName(id: string): string {
  const words = id.replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Unknown';
}

/** `12 Jan 2027`. Unix seconds, read in UTC so that it is the same date anywhere. */
export function dateOf(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const bytes = (n: number): string => {
  if (n <= 0) return '';
  const gb = n / 1e9;
  return gb >= 1 ? `${number(gb)} GB` : `${number(n / 1e6)} MB`;
};

export interface Catalog {
  unit: string;
  /** The terms version a signup must accept, or null when the platform takes any. */
  termsVersion: string | null;
  plans: {
    id: string;
    allowanceMicro: number;
    usageLimitMicro: number;
    executorTier: string;
    maxSpaces: number;
    storageBytes: number;
  }[];
  packs: { id: string; creditsMicro: number }[];
}

export interface PlanRow {
  id: string;
  name: string;
  /** `1,000 credits a month`. */
  allowance: string;
  /** What else the plan includes, as short lines. */
  includes: string[];
  current: boolean;
}

export interface PackRow {
  id: string;
  credits: string;
}

export function planRows(catalog: Catalog | null, currentPlan: string): PlanRow[] {
  return (catalog?.plans ?? []).map((plan) => ({
    id: plan.id,
    name: planName(plan.id),
    allowance: `${credits(plan.allowanceMicro)} a month`,
    includes: [
      plan.maxSpaces > 0 ? `Up to ${plan.maxSpaces} spaces` : '',
      bytes(plan.storageBytes) ? `${bytes(plan.storageBytes)} of storage` : '',
      plan.executorTier && plan.executorTier !== 'none' ? 'A hosted executor' : '',
    ].filter(Boolean),
    current: plan.id === currentPlan,
  }));
}

export function packRows(catalog: Catalog | null): PackRow[] {
  return (catalog?.packs ?? []).map((pack) => ({ id: pack.id, credits: credits(pack.creditsMicro) }));
}

export interface Summary {
  plan: string;
  status: string;
  balances: { planGrantMicro: number; topUpMicro: number };
  balanceMicro: number;
  debtMicro: number;
  spendableMicro: number;
  hasStripeCustomer: boolean;
  subscription: { status: string | null; currentPeriodEnd: number | null; cancelAtPeriodEnd: boolean } | null;
  executor: { host: string; state: string } | null;
  entries?: unknown[];
}

export interface BillingView {
  plan: string;
  planName: string;
  /** What the balance is: the plan's credits, the credits bought, and what can be spent now. */
  planCredits: string;
  topUpCredits: string;
  spendable: string;
  /** `Owed: 3 credits`, or empty. */
  owed: string;
  /** `Renews on 12 Jan 2027`, `Ends on 12 Jan 2027`, or empty. */
  subscription: string;
  /** The person has a billing account to manage (a portal to open). */
  canManage: boolean;
  /** The account has a subscription: choosing another plan changes it rather than starting one. */
  subscribed: boolean;
}

export function billingView(summary: Summary): BillingView {
  const sub = summary.subscription;
  const end = sub?.currentPeriodEnd ?? null;
  return {
    plan: summary.plan,
    planName: planName(summary.plan),
    planCredits: credits(summary.balances.planGrantMicro),
    topUpCredits: credits(summary.balances.topUpMicro),
    spendable: credits(Math.max(0, summary.spendableMicro)),
    owed: summary.debtMicro > 0 ? `Owed: ${credits(summary.debtMicro)}` : '',
    subscription: sub && end !== null ? `${sub.cancelAtPeriodEnd ? 'Ends' : 'Renews'} on ${dateOf(end)}` : '',
    canManage: summary.hasStripeCustomer,
    subscribed: sub !== null,
  };
}

const KINDS: Record<string, string> = {
  grant: 'Plan credits',
  purchase: 'Credit pack',
  unyt: 'Payment',
  usage: 'Used',
  refund: 'Refund',
  adjustment: 'Adjustment',
  expiry: 'Expired credits',
  debt_settled: 'Debt paid',
};

export interface EntryRow {
  id: number;
  when: string;
  what: string;
  amount: string;
  /** The entry added credits. */
  gain: boolean;
}

export function entryRows(entries: unknown[]): EntryRow[] {
  const rows: EntryRow[] = [];
  for (const raw of entries) {
    if (!raw || typeof raw !== 'object') continue;
    const e = raw as { id?: number; deltaMicro?: number; kind?: string; createdAt?: number; note?: string };
    if (typeof e.id !== 'number' || typeof e.deltaMicro !== 'number') continue;
    rows.push({
      id: e.id,
      when: typeof e.createdAt === 'number' ? dateOf(e.createdAt / 1000) : '',
      what: e.note?.trim() || KINDS[e.kind ?? ''] || 'Other',
      amount: signedCredits(e.deltaMicro),
      gain: e.deltaMicro > 0,
    });
  }
  return rows;
}

export interface ExecutorView {
  host: string;
  /** `Ready`, `Starting`, `Paused`, `Removed`. */
  state: string;
  held: boolean;
}

const STATES: Record<string, string> = { active: 'Ready', pending: 'Starting', held: 'Paused', detached: 'Removed' };

export function executorView(executor: { host: string; state: string } | null): ExecutorView | null {
  if (!executor) return null;
  return { host: executor.host, state: STATES[executor.state] ?? 'Unknown', held: executor.state === 'held' };
}

export interface AccountView {
  did: string;
  plan: string;
  /** `Active`, `Payment due`, `Paused`, `Closed`. */
  status: string;
}

const ACCOUNT_STATES: Record<string, string> = {
  active: 'Active',
  past_due: 'Payment due',
  held: 'Paused',
  closed: 'Closed',
};

export function accountView(account: { did: string; plan: string; status: string }): AccountView {
  return { did: account.did, plan: account.plan, status: ACCOUNT_STATES[account.status] ?? 'Unknown' };
}
