/**
 * offer_choices — two to four options put in front of the person as cards, and the one they pick.
 *
 * For a choice that is the person's to make and easier to see than to describe: which look, which of
 * three ways to lay out the week. Each card is a label and a sentence; a card may also be a theme,
 * which the host shows on the whole screen while the person hovers it, or a change to the layout,
 * which the card draws as it would look, so they choose by seeing.
 *
 * The call waits for the pick. A theme or a layout picked is applied there and then (`applyTheme`: a
 * theme of the space's own, started from it; `layout.apply`: the card's patches, saved as
 * `template_update` saves them), so "this one" needs nothing more from the assistant; anything else
 * picked is reported, and the assistant goes on to build it.
 *
 * A layout card is checked before anybody sees it, through the same path a save takes: a card that
 * could not be saved is refused back to the model with the reason, never shown.
 */
import type { SchemaNode } from '@we/schema-shared';

import type { RecordChange, SessionAnswer, SessionToolset } from '../core/conversation';
import { BLOCK_SOURCES, type BlockSource } from './library';

export const OFFER_CHOICES = 'offer_choices';

export interface Choice {
  label: string;
  description?: string;
  /** A theme's id: the card previews it, and picking it gives the space a look started from it. */
  theme?: string;
  /** A change to the layout: the card draws it, and picking it saves it. */
  layout?: ChoiceLayout;
  /** Where what it offers comes from, when it is something found rather than made: theirs, the marketplace's, or an example's. */
  from?: BlockSource;
}

/** What a layout card draws: the template as the card's patches leave it, and the part of it to show. */
export interface ChoiceLayout {
  template: SchemaNode;
  /** The permanent id of the node to draw. */
  node: string;
}

/** Layout cards, over the space's own template. */
export interface ChoiceLayoutHost {
  /**
   * Check a card's patches against the template as read at `version`, unsaved. Answers what the card
   * draws — `show` (an alias, `n12`) or else the first patch's target — or why it cannot be made.
   */
  check(version: unknown, patches: unknown[], show?: string): Promise<{ layout: ChoiceLayout } | { error: string }>;
  /** Save the picked card's patches, as `template_update` would. */
  apply(version: unknown, patches: unknown[]): Promise<SessionAnswer>;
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
  /** Layout cards. Absent: not offered. */
  layout?: ChoiceLayoutHost;
}

/** The most layout cards one question may carry: each is a whole edit written, and paid for. */
const MAX_LAYOUTS = 3;

export function createChoicesToolset(options: ChoicesToolsetOptions): SessionToolset {
  const themes = options.applyTheme ? (options.themes ?? []) : [];
  const byId = new Map(themes.map((t) => [t.id, t]));
  const themeLine = themes.length
    ? ` A card may be a theme (\`theme\`, one of: ${themes.map((t) => `${t.id} "${t.name}"`).join(', ')}): the person sees it on the whole screen as they hover it, and the one picked becomes the space’s look, a copy of its own you can then change.`
    : '';
  const layout = options.layout;
  const layoutLine = layout
    ? ` A card may be a change to the layout (\`patches\`, as template_update takes them, with \`version\` from template_read): the card draws the part it changes as it would look — the first patch's target, or the node \`show\` names — and the one picked is saved, so it needs nothing more from you. Each is checked first, and one that could not be saved is refused. Offer layouts when they ask to see options or the choice is a matter of taste; at most ${MAX_LAYOUTS}, each a real alternative rather than a colour.`
    : '';
  return {
    tools: [
      {
        name: OFFER_CHOICES,
        description:
          'Put two to four options in front of the person as cards and wait for the one they pick. Use it when ' +
          'the choice is theirs and easier to see than describe: which look, which of a few layouts. Each card is ' +
          `a short label and a sentence.${themeLine}${layoutLine}`,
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
                  from: {
                    type: 'string',
                    enum: [...BLOCK_SOURCES],
                    description:
                      'Where it comes from, for something find_building_blocks found: theirs, the marketplace, or an example.',
                  },
                  ...(themes.length ? { theme: { type: 'string', enum: themes.map((t) => t.id) } } : {}),
                  ...(layout
                    ? {
                        patches: {
                          type: 'array',
                          items: { type: 'object' },
                          description: 'The change this card makes to the layout, as template_update takes it.',
                        },
                        show: {
                          type: 'string',
                          description: 'The node the card draws (`n12`), if not the first patch’s target.',
                        },
                      }
                    : {}),
                },
                required: ['label'],
              },
            },
            ...(layout
              ? {
                  version: {
                    type: 'number',
                    description: 'The version template_read answered with, for layout cards.',
                  },
                }
              : {}),
          },
          required: ['question', 'choices'],
        },
        // A theme or a layout picked is written; the call itself only asks.
        writes: themes.length > 0 || !!layout,
      },
    ],
    async call(_name, args) {
      const question = typeof args.question === 'string' ? args.question.trim() : '';
      const raw = Array.isArray(args.choices) ? args.choices : [];
      const choices: Choice[] = [];
      const patchesOf: (unknown[] | undefined)[] = [];
      for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const { label, description, theme, patches, from } = item as Record<string, unknown>;
        if (typeof label !== 'string' || !label.trim()) continue;
        if (theme !== undefined && (typeof theme !== 'string' || !byId.has(theme)))
          return {
            text: `Error: \`theme\` on "${label}" is not one of the themes: ${[...byId.keys()].join(', ') || 'none can be offered'}.`,
          };
        if (patches !== undefined && (!layout || !Array.isArray(patches)))
          return {
            text: `Error: \`patches\` on "${label}" ${layout ? 'is a list of patches' : 'cannot be offered here'}.`,
          };
        choices.push({
          label: label.trim(),
          ...(typeof description === 'string' && description.trim() ? { description: description.trim() } : {}),
          ...(typeof theme === 'string' ? { theme } : {}),
          ...(BLOCK_SOURCES.includes(from as BlockSource) ? { from: from as BlockSource } : {}),
        });
        patchesOf.push(Array.isArray(patches) ? patches : undefined);
      }
      if (!question) return { text: 'Error: Give the `question` the person is answering.' };
      if (choices.length < 2 || choices.length > 4 || choices.length !== raw.length)
        return { text: 'Error: `choices` is two to four cards, each with a `label`.' };
      if (patchesOf.filter(Boolean).length > MAX_LAYOUTS)
        return { text: `Error: At most ${MAX_LAYOUTS} cards may be layouts.` };

      // Every layout card is checked before any is shown: the person never picks one that cannot be saved.
      for (const [index, patches] of patchesOf.entries()) {
        if (!patches || !layout) continue;
        const raw = (args.choices as Record<string, unknown>[])[index];
        const show = typeof raw?.show === 'string' && raw.show ? raw.show : undefined;
        const checked = await layout.check(args.version, patches, show);
        if ('error' in checked)
          return { text: `Error: The card "${choices[index].label}" cannot be made: ${checked.error}` };
        choices[index] = { ...choices[index], layout: checked.layout };
      }

      const picked = await options.choose(question, choices);
      if (picked === null || !choices[picked]) return { text: 'The person did not pick any of them.' };
      const choice = choices[picked];
      const patches = patchesOf[picked];
      if (patches && layout) {
        const saved = await layout.apply(args.version, patches);
        if (saved.text.startsWith('Error:'))
          return {
            text: `Error: The person picked "${choice.label}", but it could not be saved: ${saved.text.slice(7)}`,
          };
        return { ...saved, text: `The person picked "${choice.label}", and it is saved. ${saved.text}` };
      }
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
