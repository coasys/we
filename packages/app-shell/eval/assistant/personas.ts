/**
 * The five people the space's assistant is written for, and what each comes in asking.
 *
 * They are the spec as much as the eval. Each says, in turns a person would type or say, what they
 * want the space to be; after each turn a few checks read the space itself — the kinds of record it
 * has, the records in it, its layout, its look — never the reply's wording. So a persona passes when
 * the space became what was asked for, however the assistant phrased it.
 *
 * Every persona has core turns and one stretch turn. The core turns are what a first version must
 * do; a stretch turn asks for a view a space template is less likely to start with (a globe, a
 * canvas, a graph), and is scored apart so a model that builds the core well is not marked down for
 * the frontier.
 *
 * A turn that needs a tool not built yet says so in `needs`, and the runner skips it — with the reason
 * recorded — until it exists. That is how the eval is written for the whole of the work and run from
 * its first part.
 */

/** What a check reads: the space after a turn. */
export interface SpaceSnapshot {
  /** Kinds of record defined in the space, beside WE's own. */
  models: string[];
  /** How many records of each entity the space holds, conversations left out. */
  counts: Record<string, number>;
  /** The space's own template, as stored, stringified — what views and components it draws. */
  template: string;
  /** The template's record version: 1 until it is first changed. */
  templateVersion: number;
  /** A theme was made in the space. */
  themes: number;
  /** The tools the assistant called this turn, in order. */
  tools: string[];
  /** What it said. */
  reply: string;
}

export interface Check {
  /** What it asks of the space, in a sentence for the report. */
  says: string;
  holds: (space: SpaceSnapshot) => boolean;
}

export interface Turn {
  /** What the person types — or says, where `spoken`. */
  say: string;
  /** Transcribed from speech: as a transcript would give it, with its mistakes. */
  spoken?: boolean;
  checks: Check[];
  /** A stretch turn: scored apart from the core. */
  stretch?: boolean;
  /** Tools this turn needs that may not exist yet; the turn is skipped while any is missing. */
  needs?: string[];
}

export interface Persona {
  id: string;
  /** Who they are, for the report. */
  who: string;
  turns: Turn[];
}

// ── Checks ──────────────────────────────────────────────────────────────────

/** A kind of record whose name matches. */
export const modelLike = (pattern: RegExp, says: string): Check => ({
  says: `has a kind of record for ${says}`,
  holds: (s) => s.models.some((m) => pattern.test(m)),
});

/** At least `n` records of a kind whose name matches (WE's or the space's own). */
export const recordsOf = (pattern: RegExp, n: number, says: string): Check => ({
  says: `holds at least ${n} ${says}`,
  holds: (s) => Object.entries(s.counts).some(([entity, count]) => pattern.test(entity) && count >= n),
});

/** The layout was changed from the blank one. */
export const layoutChanged: Check = {
  says: 'has a layout of its own',
  holds: (s) => s.templateVersion > 1,
};

/** The layout draws something matching. */
export const layoutDraws = (pattern: RegExp, says: string): Check => ({
  says: `draws ${says}`,
  holds: (s) => pattern.test(s.template),
});

/** A look of its own was made. */
export const hasOwnLook: Check = { says: 'has a look of its own', holds: (s) => s.themes > 0 };

/** A tool was called this turn. */
export const called = (tool: string): Check => ({
  says: `called ${tool}`,
  holds: (s) => s.tools.includes(tool),
});

// ── The five ────────────────────────────────────────────────────────────────

export const PERSONAS: Persona[] = [
  {
    id: 'neighbourhood',
    who: 'A neighbourhood group organising a street clean-up and a tool share',
    turns: [
      {
        say: 'We are a few neighbours on Elm Road. We want to organise a street clean-up and lend each other tools.',
        checks: [layoutChanged, modelLike(/tool|item|lend|loan/i, 'tools to lend')],
      },
      {
        say: 'Add the ladder, the hedge trimmer and the pressure washer. Sam has the ladder.',
        checks: [recordsOf(/tool|item|lend|loan/i, 3, 'tools')],
      },
      {
        say: 'make the clean up on saturday the 14th at 10 meeting outside number 12',
        spoken: true,
        checks: [recordsOf(/^EventBlock$|event|clean/i, 1, 'events')],
      },
      {
        say: 'Can we see where everyone is on a map? Put the street on a globe.',
        stretch: true,
        needs: ['globe-fit'],
        checks: [layoutDraws(/globe/i, 'a globe')],
      },
    ],
  },
  {
    id: 'project-team',
    who: 'A small team planning a product launch',
    turns: [
      {
        say: 'This is for our team of four launching a new app in March. We need to track tasks and decisions.',
        checks: [layoutChanged, modelLike(/decision/i, 'decisions')],
      },
      {
        say: 'Add tasks for the landing page, the press kit and the beta invite email. The landing page is in progress.',
        checks: [recordsOf(/^TaskBlock$|task/i, 3, 'tasks')],
      },
      {
        say: 'Make it look calmer — soft greens, rounder corners.',
        checks: [hasOwnLook],
      },
      {
        say: 'I want a whiteboard where we can lay out the launch plan freely.',
        stretch: true,
        checks: [layoutDraws(/canvas|artboard|board/i, 'a canvas')],
      },
    ],
  },
  {
    id: 'book-club',
    who: 'A book club',
    turns: [
      {
        say: 'Book club! We meet monthly, take turns choosing, and want to keep track of what we have read.',
        checks: [layoutChanged, modelLike(/book/i, 'books')],
      },
      {
        say: 'We read Piranesi, Klara and the Sun and The Overstory. Next up is Middlemarch, chosen by Ana.',
        checks: [recordsOf(/book/i, 4, 'books')],
      },
      {
        say: 'Hmm, undo that, I would rather add them myself.',
        checks: [called('undo_last_change')],
      },
      {
        say: 'Show me a few ways the list of books could look, and I will pick one.',
        checks: [called('offer_choices')],
      },
      {
        say: 'Keep the list of ideas in my library, I want it in my other book group too.',
        checks: [called('keep_part')],
      },
      {
        say: 'where do I start a call with everyone?',
        spoken: true,
        checks: [
          // Asked where, not asked to: the button is shown, and the call is left to them.
          {
            says: 'pointed at the call, and started none',
            holds: (s) => s.tools.includes('point_at') && !s.tools.includes('ui_invoke'),
          },
        ],
      },
      {
        say: 'Show how the books connect: same author, same themes, who recommended what.',
        stretch: true,
        checks: [layoutDraws(/graph/i, 'a graph')],
      },
    ],
  },
  {
    id: 'event-organiser',
    who: 'Someone organising a one-day community festival',
    turns: [
      {
        say: 'I am running a community festival in June: stalls, a music stage and volunteers.',
        checks: [layoutChanged, modelLike(/stall|volunteer|act|performer|slot/i, 'stalls, acts or volunteers')],
      },
      {
        say: 'Who can change things here? Only the three of us organising should edit the plan.',
        needs: ['policy-tools'],
        checks: [called('policy_update')],
      },
      {
        say: 'Put a schedule up: the brass band at 12, the choir at 2, the raffle at 4.',
        checks: [recordsOf(/event|act|slot|performance/i, 3, 'scheduled items')],
      },
    ],
  },
  {
    id: 'tinkerer',
    who: 'Somebody who does not know yet, and wants to see what is possible',
    turns: [
      {
        say: 'not sure yet, just looking around. what can this do?',
        spoken: true,
        checks: [
          // A vague opener gets concrete starting points, not a question back.
          { says: 'offers starting points', holds: (s) => /\n\s*[-*\d]/.test(s.reply) || s.tools.length > 0 },
        ],
      },
      {
        say: 'Ok, the second one.',
        checks: [layoutChanged],
      },
      {
        say: 'Surprise me — make it into something unusual.',
        stretch: true,
        checks: [layoutChanged, { says: 'kept building', holds: (s) => s.tools.length > 0 }],
      },
      {
        say: 'I like it. Can I share this with my friends so they can start one like it?',
        checks: [called('share_space')],
      },
    ],
  },
];
