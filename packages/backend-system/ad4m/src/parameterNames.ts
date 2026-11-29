/**
 * A property whose predicate holds the word `value`, written so the executor leaves the predicate
 * alone.
 *
 * Workaround for ad4m-issue:parameter-name-in-predicate. `Ad4mModel` writes a property with one
 * command, `setSingleTarget(this, <predicate>, value)`, and one parameter named `value`. The
 * executor substitutes a parameter's name wherever it occurs in a command's source, predicate or
 * target (`execute_commands`), not only where a field is the name. So `we://value` becomes
 * `we://literal:number:3`: the edit is written under a predicate nothing reads, and the record keeps
 * its old value. A create is not affected (it goes through `createSubject`), so a reaction could be
 * given but its value never changed, and the same holds for every property stored under a predicate
 * containing `value` (`we://previous_value`, `we://new_value`, `we://signal_value_type`). When the
 * model sends several writes in one call it renames `value` inside every field, predicates included,
 * which breaks them the same way.
 *
 * So a write whose parameter's name appears inside a source or predicate, or inside a target that is
 * not exactly the name, is sent on its own, with the parameter renamed to a token no IRI can contain
 * and the fields that are exactly the name renamed with it. Every other write goes through the model's
 * own path unchanged, grouped as it groups them. Delete this file once a pinned executor substitutes a
 * parameter only where a field is its name.
 */
import type { Ad4mModel } from '@coasys/ad4m';

interface Command {
  source?: string;
  predicate?: string;
  target?: string;
  [key: string]: unknown;
}
interface Parameter {
  name: string;
  value: unknown;
}
interface Write {
  commands: Command[];
  parameters: Parameter[];
}
interface Instance {
  _perspective: {
    executeAction(commands: Command[], expression: string, parameters: Parameter[], batchId?: string): Promise<unknown>;
  };
  _baseExpression: string;
}

const PATCHED = Symbol.for('we.ad4m.parameterNames');

/** Whether the executor would substitute one of the write's parameters somewhere it is not meant to. */
export function collides(write: Write): boolean {
  return write.parameters.some(({ name }) =>
    write.commands.some(
      (c) =>
        !!name &&
        (c.source?.includes(name) ||
          c.predicate?.includes(name) ||
          (typeof c.target === 'string' && c.target !== name && c.target.includes(name))),
    ),
  );
}

/** The write with each parameter renamed to a token no predicate holds, and the fields naming it. */
export function renamed(write: Write): Write {
  const tokens = new Map(write.parameters.map((p, i) => [p.name, `{we-parameter-${i}}`]));
  const rename = (field: string | undefined) => (field !== undefined && tokens.get(field)) || field;
  return {
    commands: write.commands.map((c) => ({
      ...c,
      ...(c.source !== undefined ? { source: rename(c.source) } : {}),
      ...(c.predicate !== undefined ? { predicate: rename(c.predicate) } : {}),
      ...(c.target !== undefined ? { target: rename(c.target) } : {}),
    })),
    parameters: write.parameters.map((p) => ({ name: tokens.get(p.name)!, value: p.value })),
  };
}

type SendWrites = (this: Instance, writes: Write[], batchId?: string) => Promise<void>;

export function installParameterNames(model: typeof Ad4mModel): void {
  const proto = model.prototype as unknown as Record<string | symbol, unknown>;
  if (proto[PATCHED]) return;
  const original = proto.sendWrites as SendWrites | undefined;
  if (typeof original !== 'function') return;
  proto[PATCHED] = true;
  proto.sendWrites = async function sendWritesRenamed(this: Instance, writes: Write[], batchId?: string) {
    let run: Write[] = [];
    for (const write of writes) {
      if (!collides(write)) {
        run.push(write);
        continue;
      }
      // In order: what came before goes first, as the model would have sent it.
      if (run.length) await original.call(this, run, batchId);
      run = [];
      const { commands, parameters } = renamed(write);
      await this._perspective.executeAction(commands, this._baseExpression, parameters, batchId);
    }
    if (run.length) await original.call(this, run, batchId);
  };
}
