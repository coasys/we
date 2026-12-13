/**
 * ui — doing something on the person's screen for them: opening the space's settings at the right
 * section, opening the template editor, bringing up a module's panel.
 *
 * Which things the host offers is the host's list, each with what it does in a sentence, and the
 * model may ask only for one of them: it names an action from the list, never a store or a method,
 * so nothing outside the list is reachable however the call is phrased. Every action is something
 * the person could have pressed themselves, and only changes what they see.
 */
import type { SessionToolset } from '../core/conversation';

export const UI_INVOKE = 'ui_invoke';

/** One thing the host lets the assistant do on screen. */
export interface UiAction {
  /** What the model names it by — `open_space_settings`. */
  name: string;
  /** What it does, for the model. */
  description: string;
  /** The one argument it takes, if any: its name, and what to pass. */
  arg?: { name: string; description: string; options?: string[] };
  /**
   * The question to put to the person before doing it with this argument, or undefined to go
   * ahead. For what turns on their mic or takes them out of the place the conversation is in.
   */
  confirm?: (arg: string | undefined) => string | undefined;
}

/** What doing it came to: what the person now sees, and whether the reply ends there. */
export type UiOutcome = string | { text: string; ends: string };

export interface UiToolsetOptions {
  actions: UiAction[];
  /**
   * Do it. Answers what the person now sees, in a sentence, or throws. Answers `ends` too where it
   * takes them somewhere this conversation does not follow, as the reply's last words.
   */
  invoke(action: string, arg: string | undefined): Promise<UiOutcome>;
}

/** The `ui_invoke` tool, over the host's own list of actions. */
export function createUiToolset(options: UiToolsetOptions): SessionToolset {
  const byName = new Map(options.actions.map((a) => [a.name, a]));
  const listed = options.actions
    .map((a) => {
      const arg = a.arg
        ? ` Takes \`arg\`: ${a.arg.description}${a.arg.options ? ` (one of ${a.arg.options.join(', ')})` : ''}.`
        : '';
      return `- \`${a.name}\`: ${a.description}${arg}${a.confirm ? ' The person is asked first.' : ''}`;
    })
    .join('\n');
  return {
    tools: [
      {
        name: UI_INVOKE,
        description:
          'Do something on the person’s screen, as if they had pressed it: open a panel, a part of the ' +
          'settings, the editor. Use it to take them to where something is, rather than describing the ' +
          `screen. It changes only what they see. The actions:\n${listed}`,
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: options.actions.map((a) => a.name) },
            arg: { type: 'string', description: 'The action’s argument, where it takes one.' },
          },
          required: ['action'],
        },
        writes: false,
        confirm: (args) => {
          const action = typeof args.action === 'string' ? byName.get(args.action) : undefined;
          return action?.confirm?.(typeof args.arg === 'string' && args.arg ? args.arg : undefined);
        },
      },
    ],
    async call(_name, args) {
      const action = typeof args.action === 'string' ? byName.get(args.action) : undefined;
      if (!action) return { text: `Error: \`action\` is one of ${[...byName.keys()].join(', ')}.` };
      const arg = typeof args.arg === 'string' && args.arg ? args.arg : undefined;
      if (action.arg?.options && arg && !action.arg.options.includes(arg))
        return { text: `Error: \`arg\` for ${action.name} is one of ${action.arg.options.join(', ')}.` };
      const done = await options.invoke(action.name, arg);
      return typeof done === 'string' ? { text: done } : done;
    },
  };
}
