/**
 * A property stored under a predicate holding its parameter's name, written with the parameter
 * renamed so the executor does not substitute into the predicate.
 */
import { describe, expect, it } from 'vitest';

import { collides, installParameterNames, renamed } from '../src/parameterNames';

const write = (predicate: string, value: unknown) => ({
  commands: [{ action: 'setSingleTarget', source: 'this', predicate, target: 'value' }],
  parameters: [{ name: 'value', value }],
});

describe('a parameter named inside a predicate', () => {
  it('is told apart from one that is not', () => {
    expect(collides(write('we://value', 'literal:number:3'))).toBe(true);
    expect(collides(write('we://signal_value_type', 'x'))).toBe(true);
    expect(collides(write('we://title', 'literal:string:a'))).toBe(false);
  });

  it('is renamed where a field is the name, and nowhere else', () => {
    expect(renamed(write('we://value', 'literal:number:3'))).toEqual({
      commands: [{ action: 'setSingleTarget', source: 'this', predicate: 'we://value', target: '{we-parameter-0}' }],
      parameters: [{ name: '{we-parameter-0}', value: 'literal:number:3' }],
    });
  });

  it('sends a colliding write on its own, renamed, and the rest through the model, in order', async () => {
    const sent: unknown[] = [];
    class Model {
      _baseExpression = 'r1';
      _perspective = {
        executeAction: async (commands: unknown, expression: string, parameters: unknown, batchId?: string) => {
          sent.push({ direct: { commands, expression, parameters, batchId } });
        },
      };
      async sendWrites(writes: unknown[], batchId?: string) {
        sent.push({ model: writes, batchId });
      }
    }
    installParameterNames(Model as never);
    installParameterNames(Model as never);
    const title = write('we://title', 'literal:string:a');
    const value = write('we://value', 'literal:number:3');
    const kind = write('we://kind', 'literal:string:b');
    await new Model().sendWrites([title, value, kind], 'b1');
    expect(sent).toEqual([
      { model: [title], batchId: 'b1' },
      { direct: { expression: 'r1', batchId: 'b1', ...renamed(value) } },
      { model: [kind], batchId: 'b1' },
    ]);
  });
});
