/**
 * share_space — the space as an app someone else can install: its layout, look, kinds of record and
 * flows, without its records or its people. Saved as a file, or shared in the Commons (`marketplace`).
 *
 * The host does the exporting, through the same path as the buttons in the space's settings, and says
 * what it did. Sharing always asks first, even while a space is being set up: a listing in the
 * marketplace is seen by people outside the space.
 */
import type { SessionToolset } from '../core/conversation';

export const SHARE_SPACE = 'share_space';

export interface ShareToolsetOptions {
  /** Save the space as an app file. Answers what happened, in a sentence. */
  save(): Promise<string>;
  /** Share it in the Commons. Absent when there is no Commons to share it in. */
  publish?(details: { name?: string; description?: string }): Promise<string>;
}

export function createShareToolset(options: ShareToolsetOptions): SessionToolset {
  const where = options.publish ? ['file', 'marketplace'] : ['file'];
  return {
    tools: [
      {
        name: SHARE_SPACE,
        description:
          'Make this space into an app others can install: its layout, views, look, kinds of record and flows — ' +
          'not its records or its people. "file" saves it for the person to pass on' +
          (options.publish
            ? '; "marketplace" lists it in the Commons, where anybody can install it, updating the listing when it was shared before.'
            : '.'),
        parameters: {
          type: 'object',
          properties: {
            where: { type: 'string', enum: where },
            name: { type: 'string', description: 'The app’s name in the Commons. Default: the space’s.' },
            description: { type: 'string', description: 'One or two sentences on what the app is for.' },
          },
          required: ['where'],
        },
        writes: true,
        confirm: (args) =>
          args.where === 'marketplace'
            ? 'Share this space’s layout, look, kinds of record and flows in the Commons, for anyone to install?'
            : 'Save this space as an app file?',
      },
    ],
    async call(name, args) {
      if (name !== SHARE_SPACE) return { text: `Error: Unknown tool: ${name}` };
      const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
      try {
        if (args.where === 'marketplace') {
          if (!options.publish)
            return { text: 'Error: This app has no Commons to share in. Save it as a file instead.' };
          return {
            text: await options.publish({
              ...(text(args.name) ? { name: text(args.name) } : {}),
              ...(text(args.description) ? { description: text(args.description) } : {}),
            }),
          };
        }
        if (args.where !== 'file') return { text: `Error: \`where\` is one of ${where.join(', ')}.` };
        return { text: await options.save() };
      } catch (error) {
        return { text: `Error: The space was not shared: ${error instanceof Error ? error.message : String(error)}` };
      }
    },
  };
}
