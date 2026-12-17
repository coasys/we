/**
 * look_at_page — the page as it is drawn, in words, and what is wrong with it.
 *
 * A template tool answers that a change is valid, which is not that it looks right. This is how the
 * assistant checks its own work: what is on the page from top to bottom, and the faults a person
 * would see at once (a blank button, faint words, something wider than a phone). The host reads the
 * screen; the model is never told how.
 */
import type { SessionToolset } from '../core/conversation';

export const LOOK_AT_PAGE = 'look_at_page';

/** The page as drawn. */
export interface PageLook {
  /** Where in the space the page is: `/`, `/decisions`. */
  path: string;
  /** What is on it, a line of the page to a line. */
  outline: string;
  problems: string[];
  /** How easily it reads: its smallest and its faintest words, with their figures. */
  reading?: string;
}

export interface LookToolsetOptions {
  /**
   * Read the page, going to `path` in the space first where given, and at a phone's width with `phone`.
   * Throws where no page is on screen.
   */
  look(path?: string, phone?: boolean): Promise<PageLook>;
}

export function createLookToolset(options: LookToolsetOptions): SessionToolset {
  return {
    tools: [
      {
        name: LOOK_AT_PAGE,
        description:
          'Look at the space’s page as it is drawn: its words, buttons, fields and pictures from top to bottom (a ' +
          '`#` marks large type, `→` where a link goes), its smallest and faintest words and buttons, and what is wrong with it: a button with no words, words too faint to read, ' +
          'something too wide, on a phone too, or an empty page. Use it after changing a layout or the look, and ' +
          'before saying it is done: a change that is valid can still draw wrong.',
        parameters: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description:
                'The page to look at, as its route: `/decisions`. The person is taken there. Default: the one on screen.',
            },
            phone: {
              type: 'boolean',
              description: 'Read it as it is laid out on a phone, when that is what they ask about or you changed it.',
            },
          },
        },
        writes: false,
        untrusted: true,
      },
    ],
    async call(_name, args) {
      const path = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : undefined;
      const phone = args.phone === true;
      const page = await options.look(path, phone);
      return {
        text: [
          `The page at ${page.path}${phone ? ', on a phone' : ''}:`,
          page.outline || '(nothing)',
          ...(page.reading ? ['', page.reading] : []),
          '',
          page.problems.length
            ? `To put right:\n${page.problems.map((p) => `- ${p}`).join('\n')}`
            : 'Nothing looks wrong with it. Whether it looks good is yours to judge from the above.',
        ].join('\n'),
      };
    },
  };
}
