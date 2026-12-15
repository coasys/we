/**
 * The scope's answer to "what may this agent do on this record" — the spec's CAN ask
 * (`ASK( CAN( INSTANCE ) )` → `CAN( INSTANCE, *ALLOWED( NAME, ACTION ), *DENIED( NAME, WHY ) )`), for
 * `can()` in a template. The operations are the scope's own: a Moss tool or a social DNA declares
 * them (`OPERATION( NAME, ON, REQUIRES, BY, ACTION )`), WE does not.
 *
 * `can()` is synchronous and a CAN is an ask, so this keeps one LIVE CAN per record a template asked
 * about and answers from it; until the first answer lands, and for any action the scope did not
 * declare, it says nothing (`undefined`) and the space policy judges as before. A change in the
 * answer calls `onChange`, for the host to draw the template again. `invoke` sends the INVOKE the
 * ALLOWED entry names; the scope judges it again (the owner too, on Moss).
 */
import { get, isRefusal, refusalMessage, type Scope, t, type Tree } from '@ad4m-spec/core';

type Row = Record<string, unknown>;
interface Known {
  open: Map<string, Tree | undefined>;
  closed: Map<string, string>;
}

export interface ScopeCan {
  /** True/false for an action the scope declares on this record; undefined when it declares none of that name (or has not answered yet). */
  answer(action: string, record: unknown): boolean | undefined;
  /** Why a declared action is closed, as the scope words it. */
  why(action: string, record: unknown): string | undefined;
  /** Send the action; resolves to the receipt (`PENDING` when another tool applies it) or throws the refusal. */
  invoke(action: string, record: unknown): Promise<Tree>;
  onChange(listener: () => void): () => void;
}

const kids = (tree: Tree, symbol: string) => (tree.children ?? []).filter((c) => c.symbol === symbol);
const opName = (action: string) => action.slice(action.lastIndexOf('.') + 1);
const idOf = (record: unknown) =>
  record && typeof record === 'object' && typeof (record as Row).id === 'string'
    ? ((record as Row).id as string)
    : undefined;

function read(answer: Tree): Known {
  const open = new Map<string, Tree | undefined>();
  const closed = new Map<string, string>();
  for (const a of kids(answer, 'ALLOWED')) open.set(String(get(a, 'NAME')), kids(a, 'ACTION')[0]?.children?.[0]);
  for (const d of kids(answer, 'DENIED')) closed.set(String(get(d, 'NAME')), String(get(d, 'WHY') ?? ''));
  return { open, closed };
}

export function createScopeCan(scopes: () => Scope[]): ScopeCan {
  const known = new Map<string, { scope: Scope; can: Known }>();
  const asked = new Set<string>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((l) => l());

  const ask = (id: string) => {
    if (asked.has(id)) return;
    asked.add(id);
    void (async () => {
      for (const scope of scopes()) {
        const answer = await scope.send(t('ASK', undefined, t('CAN', undefined, t('INSTANCE', id)), t('LIVE')));
        if (isRefusal(answer)) continue; // not this scope's record, or a scope without CAN
        known.set(id, { scope, can: read(answer) });
        const handle = get(answer, 'HANDLE');
        if (typeof handle === 'string') {
          scope.on(handle, (next) => {
            known.set(id, { scope, can: read(next) });
            changed();
          });
        }
        changed();
        return;
      }
      asked.delete(id); // ask again on a later draw: the record's scope may open later
    })();
  };

  const entry = (action: string, record: unknown) => {
    const id = idOf(record);
    if (!id) return undefined;
    const k = known.get(id);
    if (!k) ask(id);
    return k;
  };

  return {
    answer(action, record) {
      const k = entry(action, record);
      const name = opName(action);
      if (!k) return undefined;
      if (k.can.open.has(name)) return true;
      if (k.can.closed.has(name)) return false;
      return undefined;
    },
    why(action, record) {
      return entry(action, record)?.can.closed.get(opName(action));
    },
    async invoke(action, record) {
      const k = entry(action, record);
      const send = k?.can.open.get(opName(action));
      if (!k || !send) throw new Error(`${action}: not open on this record`);
      const receipt = await k.scope.send(t('EMIT', undefined, send));
      if (isRefusal(receipt)) throw new Error(`${action}: ${refusalMessage(receipt)}`);
      return receipt;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
