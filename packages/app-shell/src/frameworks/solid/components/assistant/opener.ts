/**
 * What the assistant opens on, by where the person is: the question, a line under it, the field's
 * placeholder, and a few suggestions chosen from what is on screen, so the first words are about
 * this space rather than any space. Rules, not a model call: an opener has to be there at once.
 *
 * - A new space: what it is for, with an example answer in the field.
 * - A space in use: one suggestion about the page on screen, one about something it has no way to
 *   do yet, one to find something out, and one about how it feels.
 * - Their own conversations: what is waiting, catching up on a space, writing, their home page.
 * - The library open over a space: what in it suits the space, and the thing on screen when one is.
 */

export type OpenerPlace = 'new' | 'space' | 'personal';

export interface OpenerContext {
  place: OpenerPlace;
  /** The space's name, or the person's first name for their own. */
  name: string;
  /** The page on screen, in a word ("Repairs"), or empty. */
  page: string;
  /** The space's own kinds of record, by name. */
  kinds: readonly string[];
  /** Another space of theirs, to offer catching up on. */
  otherSpace?: string;
  /** The library is open over the space, at a thing's own page (`true`) or a shelf (`false`). */
  library?: { onItem: boolean };
}

export interface Suggestion {
  icon: string;
  title: string;
  sub: string;
  /** What pressing it says to the assistant. */
  ask: string;
}

export interface Opener {
  question: string;
  line: string;
  placeholder: string;
  suggestions: Suggestion[];
}

const a = (word: string) => (/^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`);

export function openerFor(ctx: OpenerContext): Opener {
  if (ctx.place === 'new')
    return {
      question: ctx.name ? `What's ${ctx.name} for?` : "What's this space for?",
      line: "Tell me who it's for and what you do together, and I'll set it up. Or start from one of these.",
      placeholder: 'A housing co-op of 14 households that shares chores and repairs…',
      suggestions: [],
    };
  if (ctx.place === 'personal')
    return {
      question: ctx.name ? `What can I help with, ${ctx.name}?` : 'What can I help with?',
      line: 'Anything across your spaces. What you ask here stays yours.',
      placeholder: 'Ask anything…',
      suggestions: [
        {
          icon: 'hourglass-medium',
          title: "What's waiting on me?",
          sub: 'Questions and things to do',
          ask: "What's waiting on me across my spaces?",
        },
        ...(ctx.otherSpace
          ? [
              {
                icon: 'newspaper',
                title: `Catch me up on ${ctx.otherSpace}`,
                sub: 'What happened since I was there',
                ask: `Catch me up on ${ctx.otherSpace}.`,
              },
            ]
          : []),
        { icon: 'pencil-line', title: 'Draft a post', sub: 'For one of your spaces', ask: 'Help me draft a post.' },
        {
          icon: 'house',
          title: 'Change my home page',
          sub: 'What I see first',
          ask: 'I want to change what my home page shows.',
        },
      ],
    };
  if (ctx.library) {
    const here = ctx.name || 'this space';
    return {
      question: 'What are you looking for?',
      line: `I can search everything in the library, open what fits, and put it into ${here} with an Undo.`,
      placeholder: 'Something to track repairs, a warmer look…',
      suggestions: [
        ...(ctx.library.onItem
          ? [
              {
                icon: 'question',
                title: 'What is this for?',
                sub: `And would it suit ${here}`,
                ask: `What is this for, and would it suit ${here}?`,
              },
              {
                icon: 'plus-circle',
                title: `Use it in ${here}`,
                sub: 'Say what changes first',
                ask: `Use this in ${here}. Tell me what it will change first.`,
              },
            ]
          : []),
        {
          icon: 'magnifying-glass',
          title: `What would suit ${here}?`,
          sub: 'Across Built in, Mine and the Commons',
          ask: `What in the library would suit ${here}?`,
        },
        {
          icon: 'palette',
          title: 'Show me some looks',
          sub: 'Themes to compare',
          ask: `Show me two or three looks from the library that would suit ${here}.`,
        },
      ].slice(0, 4),
    };
  }
  const kind = ctx.kinds[0];
  const page = ctx.page;
  return {
    question: ctx.name ? `What would you like to do in ${ctx.name}?` : 'What would you like to do here?',
    line: page
      ? `I can see the ${page} page, its records and how this space is set up. Nothing changes without an Undo.`
      : 'I can see this space, its records and how it is set up. Nothing changes without an Undo.',
    placeholder: 'Ask, or tell it what to change…',
    suggestions: [
      page
        ? {
            icon: 'kanban',
            title: `Show ${page.toLowerCase()} as a board`,
            sub: 'Grouped by what matters most',
            ask: `Can we see the ${page} page as a board?`,
          }
        : {
            icon: 'layout',
            title: 'Add a page',
            sub: 'For something this space keeps',
            ask: 'I want to add a page to this space.',
          },
      kind
        ? {
            icon: 'flow-arrow',
            title: `Add a flow for ${kind.toLowerCase()}s`,
            sub: `The steps ${a(kind.toLowerCase())} goes through`,
            ask: `Add a flow for ${kind} records.`,
          }
        : {
            icon: 'database',
            title: 'Keep track of something',
            sub: 'A new kind of record',
            ask: 'I want this space to keep track of something new.',
          },
      {
        icon: 'magnifying-glass',
        title: "What's new this week?",
        sub: `Across ${ctx.name || 'this space'}`,
        ask: "What's new here this week?",
      },
      {
        icon: 'palette',
        title: 'Make it feel warmer',
        sub: "Adjust the space's look",
        ask: 'Make this space feel warmer.',
      },
    ],
  };
}
