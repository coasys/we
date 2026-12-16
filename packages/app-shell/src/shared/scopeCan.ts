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
  /** Send the INVOKE the CAN answer named (`scope.invoke` in a template's bag). */
  invoke?(action: string, record: unknown): Promise<unknown>;
}

let lent: LentScopeCan | null = null;
let track: (() => unknown) | undefined;

/**
 * `changed`, when given, is a reactive read (a signal the host bumps on the scope's `onChange`):
 * `can()` reads it first, so a template drawing `can()` is drawn again when a CAN answer arrives or
 * changes without the record changing (the first answer, a role grant).
 */
export function lendScopeCan(can: LentScopeCan | null, changed?: () => unknown): void {
  lent = can;
  track = can ? changed : undefined;
}

export function scopeCanNow(): LentScopeCan | null {
  track?.();
  return lent;
}
