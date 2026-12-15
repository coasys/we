/**
 * What the space's scope itself answers for `can()` (the spec's CAN ask), lent by a backend that
 * speaks to scopes (`@we/backend-scope`'s `ports.can`, under `?backend=scope`). An action the scope
 * declares on a record (a Moss tool's `close`, say) is the scope's to judge; any other action, or none
 * lent, is judged by the space policy as before. Kept out of `FunctionHost` so the experiment does not
 * change the module contract.
 */
export interface LentScopeCan {
  answer(action: string, record: unknown): boolean | undefined;
  why?(action: string, record: unknown): string | undefined;
}

let lent: LentScopeCan | null = null;

export function lendScopeCan(can: LentScopeCan | null): void {
  lent = can;
}

export function scopeCanNow(): LentScopeCan | null {
  return lent;
}
