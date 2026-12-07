/**
 * offer_choices — two to four options put in front of the person as cards, and the one they pick.
 *
 * For a choice that is the person's to make and easier to see than to describe: which look, which of
 * three ways to lay out the week. Each card is a label and a sentence; a card may also be a theme,
 * which the host shows on the whole screen while the person hovers it, so they choose by seeing.
 *
 * The call waits for the pick. A theme picked is applied there and then (`applyTheme`: a theme of the
 * space's own, started from it), so "this one" needs nothing more from the assistant; anything else
 * picked is reported, and the assistant goes on to build it.
 */
import type { RecordChange, SessionToolset } from '../core/conversation';

export const OFFER_CHOICES = 'offer_choices';

export interface Choice {
  label: string;
  description?: string;
  /** A theme's id: the card previews it, and picking it gives the space a look started from it. */
  theme?: string;
}

/** A theme the assistant may offer, by id. */
export interface ThemeOption {
  id: string;
  name: string;
}

export interface ChoicesToolsetOptions {
  /** Put the cards in front of the person; answers the index picked, or null when they picked none. */
  choose(question: string, choices: Choice[]): Promise<number | null>;
  /** The themes a card may be. Absent or empty: cards are words only. */
  themes?: ThemeOption[];
  /**
   * Make the picked theme the space's: a theme of its own started from it. Answers the new theme's
   * id. Absent: a theme card is not offered.
   */
  applyTheme?: (theme: ThemeOption) => Promise<string>;
}

export function createChoicesToolset(options: ChoicesToolsetOptions): SessionToolset {
  const themes = options.applyTheme ? (options.themes ?? []) : [];
  const byId = new Map(themes.map((t) => [t.id, t]));
  const themeLine = themes.length
    ? ` A card may be a theme (\`theme\`, one of: ${themes.map((t) => `${t.id} "${t.name}"`).join(', ')}): the person sees it on the whole screen as they hover it, and the one picked becomes the space’s look, a copy of its own you can then change.`
    : '';
  return {
    tools: [
      {
        name: OFFER_CHOICES,
        description:
          'Put two to four options in front of the person as cards and wait for the one they pick. Use it when ' +
          'the choice is theirs and easier to see than describe: which look, which of a few layouts. Each card is ' +
          `a short label and a sentence.${themeLine}`,
        parameters: {
          type: 'object',
          properties: {
            question: { type: 'string', description: 'What they are choosing, in a few words.' },
            choices: {
              type: 'array',
              minItems: 2,
              maxItems: 4,
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  description: { type: 'string' },
                  ...(themes.length ? { theme: { type: 'string', enum: themes.map((t) => t.id) } } : {}),
                },
                required: ['label'],
              },
            },
          },
          required: ['question', 'choices'],
        },
        // A theme picked is written; the call itself only asks.
        writes: themes.length > 0,
      },
    ],
    async call(_name, args) {
      const question = typeof args.question === 'string' ? args.question.trim() : '';
      const raw = Array.isArray(args.choices) ? args.choices : [];
      const choices: Choice[] = [];
      for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const { label, description, theme } = item as Record<string, unknown>;
        if (typeof label !== 'string' || !label.trim()) continue;
        if (theme !== undefined && (typeof theme !== 'string' || !byId.has(theme)))
          return {
            text: `Error: \`theme\` on "${label}" is not one of the themes: ${[...byId.keys()].join(', ') || 'none can be offered'}.`,
          };
        choices.push({
          label: label.trim(),
          ...(typeof description === 'string' && description.trim() ? { description: description.trim() } : {}),
          ...(typeof theme === 'string' ? { theme } : {}),
        });
      }
      if (!question) return { text: 'Error: Give the `question` the person is answering.' };
      if (choices.length < 2 || choices.length > 4 || choices.length !== raw.length)
        return { text: 'Error: `choices` is two to four cards, each with a `label`.' };

      const picked = await options.choose(question, choices);
      if (picked === null || !choices[picked]) return { text: 'The person did not pick any of them.' };
      const choice = choices[picked];
      const theme = choice.theme ? byId.get(choice.theme) : undefined;
      if (!theme || !options.applyTheme) return { text: `The person picked "${choice.label}".` };
      const id = await options.applyTheme(theme);
      if (!id) return { text: `Error: The person picked "${choice.label}", but the theme could not be made.` };
      const wrote: RecordChange[] = [{ entity: 'Theme', id, change: 'created' }];
      return {
        text: `The person picked "${choice.label}". The space now has a look of its own started from ${theme.name}: the Theme record ${id}, which you can change.`,
        wrote,
      };
    },
  };
}
