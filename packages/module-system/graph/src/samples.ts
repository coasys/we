/**
 * Sample data for the graph library: a small community workspace, the same rows the hand-built design
 * targets were drawn from, so a part placed in an editor shows what it is the moment it lands.
 *
 * Each is a literal graph (`nodes`, `edges`) of the shape a `{ literal: true }` seed takes. Binding a
 * part to a space's own records is a matter of replacing its seeds with a query.
 */
/** A literal graph, as a `{ literal: true }` seed carries one. */
export interface SampleGraph {
  nodes: { id: string; kind: string; type: string; label: string; data?: Record<string, unknown> }[];
  edges: { id: string; source: string; target: string; type: string; data?: Record<string, unknown> }[];
}

/** A space's records of six kinds and the links between them: who wrote what, what is tagged with what, what cites what. */
export const KNOWLEDGE_MAP: SampleGraph = {
  nodes: [
    {
      id: 't-garden',
      kind: 'resource',
      type: 'topic',
      label: 'Garden',
      data: {
        cluster: 'garden',
      },
    },
    {
      id: 't-repair',
      kind: 'resource',
      type: 'topic',
      label: 'Repair café',
      data: {
        cluster: 'repair',
      },
    },
    {
      id: 't-tools',
      kind: 'resource',
      type: 'topic',
      label: 'Tool library',
      data: {
        cluster: 'tools',
      },
    },
    {
      id: 'c-minutes',
      kind: 'resource',
      type: 'collection',
      label: 'Meeting minutes',
      data: {
        cluster: 'meta',
      },
    },
    {
      id: 'c-guides',
      kind: 'resource',
      type: 'collection',
      label: 'How-to guides',
      data: {
        cluster: 'guides',
      },
    },
    {
      id: 'maya',
      kind: 'resource',
      type: 'person',
      label: 'Maya Okafor',
      data: {
        cluster: 'garden',
        initials: 'MO',
      },
    },
    {
      id: 'tomas',
      kind: 'resource',
      type: 'person',
      label: 'Tomás Reyes',
      data: {
        cluster: 'garden',
        initials: 'TR',
      },
    },
    {
      id: 'priya',
      kind: 'resource',
      type: 'person',
      label: 'Priya Nair',
      data: {
        cluster: 'repair',
        initials: 'PN',
      },
    },
    {
      id: 'jonas',
      kind: 'resource',
      type: 'person',
      label: 'Jonas Berg',
      data: {
        cluster: 'tools',
        initials: 'JB',
      },
    },
    {
      id: 'aiko',
      kind: 'resource',
      type: 'person',
      label: 'Aiko Tanaka',
      data: {
        cluster: 'meta',
        initials: 'AT',
      },
    },
    {
      id: 'p-plant',
      kind: 'resource',
      type: 'post',
      label: 'Spring planting plan',
      data: {
        cluster: 'garden',
      },
    },
    {
      id: 'p-compost',
      kind: 'resource',
      type: 'post',
      label: 'Compost rota',
      data: {
        cluster: 'garden',
      },
    },
    {
      id: 'p-seeds',
      kind: 'resource',
      type: 'post',
      label: 'Seed swap recap',
      data: {
        cluster: 'garden',
      },
    },
    {
      id: 'p-toaster',
      kind: 'resource',
      type: 'post',
      label: 'Toaster fix log',
      data: {
        cluster: 'repair',
      },
    },
    {
      id: 'p-solder',
      kind: 'resource',
      type: 'post',
      label: 'Soldering basics',
      data: {
        cluster: 'repair',
      },
    },
    {
      id: 'p-nov',
      kind: 'resource',
      type: 'post',
      label: 'November meeting',
      data: {
        cluster: 'meta',
      },
    },
    {
      id: 'p-rules',
      kind: 'resource',
      type: 'post',
      label: 'Lending rules',
      data: {
        cluster: 'tools',
      },
    },
    {
      id: 'p-drills',
      kind: 'resource',
      type: 'post',
      label: 'Drill inventory',
      data: {
        cluster: 'tools',
      },
    },
    {
      id: 'k-trays',
      kind: 'resource',
      type: 'task',
      label: 'Order seed trays',
      data: {
        cluster: 'garden',
      },
    },
    {
      id: 'k-shed',
      kind: 'resource',
      type: 'task',
      label: 'Fix shed door',
      data: {
        cluster: 'garden',
      },
    },
    {
      id: 'k-cards',
      kind: 'resource',
      type: 'task',
      label: 'Print lending cards',
      data: {
        cluster: 'tools',
      },
    },
    {
      id: 'e-cafe',
      kind: 'resource',
      type: 'event',
      label: 'Repair café · Dec 20',
      data: {
        cluster: 'repair',
      },
    },
    {
      id: 'e-potluck',
      kind: 'resource',
      type: 'event',
      label: 'Winter potluck',
      data: {
        cluster: 'garden',
      },
    },
  ],
  edges: [
    {
      id: 'maya>p-plant',
      source: 'maya',
      target: 'p-plant',
      type: 'authored',
    },
    {
      id: 'maya>p-seeds',
      source: 'maya',
      target: 'p-seeds',
      type: 'authored',
    },
    {
      id: 'tomas>p-compost',
      source: 'tomas',
      target: 'p-compost',
      type: 'authored',
    },
    {
      id: 'priya>p-toaster',
      source: 'priya',
      target: 'p-toaster',
      type: 'authored',
    },
    {
      id: 'priya>p-solder',
      source: 'priya',
      target: 'p-solder',
      type: 'authored',
    },
    {
      id: 'jonas>p-rules',
      source: 'jonas',
      target: 'p-rules',
      type: 'authored',
    },
    {
      id: 'jonas>p-drills',
      source: 'jonas',
      target: 'p-drills',
      type: 'authored',
    },
    {
      id: 'aiko>p-nov',
      source: 'aiko',
      target: 'p-nov',
      type: 'authored',
    },
    {
      id: 'p-plant>t-garden',
      source: 'p-plant',
      target: 't-garden',
      type: 'tagged',
    },
    {
      id: 'p-compost>t-garden',
      source: 'p-compost',
      target: 't-garden',
      type: 'tagged',
    },
    {
      id: 'p-seeds>t-garden',
      source: 'p-seeds',
      target: 't-garden',
      type: 'tagged',
    },
    {
      id: 'p-toaster>t-repair',
      source: 'p-toaster',
      target: 't-repair',
      type: 'tagged',
    },
    {
      id: 'p-solder>t-repair',
      source: 'p-solder',
      target: 't-repair',
      type: 'tagged',
    },
    {
      id: 'p-rules>t-tools',
      source: 'p-rules',
      target: 't-tools',
      type: 'tagged',
    },
    {
      id: 'p-drills>t-tools',
      source: 'p-drills',
      target: 't-tools',
      type: 'tagged',
    },
    {
      id: 'e-cafe>t-repair',
      source: 'e-cafe',
      target: 't-repair',
      type: 'tagged',
    },
    {
      id: 'e-potluck>t-garden',
      source: 'e-potluck',
      target: 't-garden',
      type: 'tagged',
    },
    {
      id: 'k-trays>t-garden',
      source: 'k-trays',
      target: 't-garden',
      type: 'tagged',
    },
    {
      id: 'k-cards>t-tools',
      source: 'k-cards',
      target: 't-tools',
      type: 'tagged',
    },
    {
      id: 'k-shed>t-garden',
      source: 'k-shed',
      target: 't-garden',
      type: 'tagged',
    },
    {
      id: 'c-minutes>p-nov',
      source: 'c-minutes',
      target: 'p-nov',
      type: 'contains',
    },
    {
      id: 'c-guides>p-solder',
      source: 'c-guides',
      target: 'p-solder',
      type: 'contains',
    },
    {
      id: 'c-guides>p-rules',
      source: 'c-guides',
      target: 'p-rules',
      type: 'contains',
    },
    {
      id: 'c-guides>p-compost',
      source: 'c-guides',
      target: 'p-compost',
      type: 'contains',
    },
    {
      id: 'k-trays>maya',
      source: 'k-trays',
      target: 'maya',
      type: 'assigned',
    },
    {
      id: 'k-shed>tomas',
      source: 'k-shed',
      target: 'tomas',
      type: 'assigned',
    },
    {
      id: 'k-cards>jonas',
      source: 'k-cards',
      target: 'jonas',
      type: 'assigned',
    },
    {
      id: 'e-cafe>priya',
      source: 'e-cafe',
      target: 'priya',
      type: 'assigned',
    },
    {
      id: 'p-nov>p-plant',
      source: 'p-nov',
      target: 'p-plant',
      type: 'references',
    },
    {
      id: 'p-nov>p-rules',
      source: 'p-nov',
      target: 'p-rules',
      type: 'references',
    },
    {
      id: 'p-plant>k-trays',
      source: 'p-plant',
      target: 'k-trays',
      type: 'references',
    },
    {
      id: 'p-seeds>p-plant',
      source: 'p-seeds',
      target: 'p-plant',
      type: 'references',
    },
    {
      id: 'p-toaster>p-solder',
      source: 'p-toaster',
      target: 'p-solder',
      type: 'references',
    },
  ],
};

/** Four threads of replies in a space's chat, each reply under the one it answers. */
export const CONVERSATIONS: SampleGraph = {
  nodes: [
    {
      id: 'a',
      kind: 'resource',
      type: 'thread',
      label: 'Sunday opening hours?',
      data: {
        initials: 'MO',
        person: 'maya',
        color: 'pink',
        depth: 0,
        detail: 'Maya · 2d · 6 replies',
      },
    },
    {
      id: 'a1',
      kind: 'resource',
      type: 'reply',
      label: 'Yes, mornings at least',
      data: {
        initials: 'TR',
        person: 'tomas',
        color: 'blue',
        depth: 1,
      },
    },
    {
      id: 'a11',
      kind: 'resource',
      type: 'reply',
      label: 'I can cover the first two',
      data: {
        initials: 'PN',
        person: 'priya',
        color: 'teal',
        depth: 2,
      },
    },
    {
      id: 'a12',
      kind: 'resource',
      type: 'reply',
      label: 'Great, I’ll draft a rota',
      data: {
        initials: 'MO',
        person: 'maya',
        color: 'pink',
        depth: 2,
        unread: true,
      },
    },
    {
      id: 'a2',
      kind: 'resource',
      type: 'reply',
      label: 'Who holds the gate key?',
      data: {
        initials: 'JB',
        person: 'jonas',
        color: 'orange',
        depth: 1,
      },
    },
    {
      id: 'a21',
      kind: 'resource',
      type: 'reply',
      label: 'Two spares in the shed',
      data: {
        initials: 'AT',
        person: 'aiko',
        color: 'purple',
        depth: 2,
      },
    },
    {
      id: 'a3',
      kind: 'resource',
      type: 'reply',
      label: 'Families keep asking for this',
      data: {
        initials: 'LF',
        person: 'lena',
        color: 'green',
        depth: 1,
      },
    },
    {
      id: 'b',
      kind: 'resource',
      type: 'thread',
      label: 'Soldering iron for repairs',
      data: {
        initials: 'PN',
        person: 'priya',
        color: 'teal',
        depth: 0,
        detail: 'Priya · 5d · 4 replies',
      },
    },
    {
      id: 'b1',
      kind: 'resource',
      type: 'reply',
      label: 'I have a spare Hakko',
      data: {
        initials: 'SW',
        person: 'sam',
        color: 'orange',
        depth: 1,
      },
    },
    {
      id: 'b11',
      kind: 'resource',
      type: 'reply',
      label: 'Can you bring it on the 20th?',
      data: {
        initials: 'PN',
        person: 'priya',
        color: 'teal',
        depth: 2,
      },
    },
    {
      id: 'b111',
      kind: 'resource',
      type: 'reply',
      label: 'Will do',
      data: {
        initials: 'SW',
        person: 'sam',
        color: 'orange',
        depth: 3,
        unread: true,
      },
    },
    {
      id: 'b2',
      kind: 'resource',
      type: 'reply',
      label: 'Or a line from the grant budget',
      data: {
        initials: 'NH',
        person: 'noor',
        color: 'green',
        depth: 1,
      },
    },
    {
      id: 'c',
      kind: 'resource',
      type: 'thread',
      label: 'Potluck: pick a date',
      data: {
        initials: 'AT',
        person: 'aiko',
        color: 'purple',
        depth: 0,
        detail: 'Aiko · 1w · 3 replies',
      },
    },
    {
      id: 'c1',
      kind: 'resource',
      type: 'reply',
      label: 'Dec 21 works for me',
      data: {
        initials: 'KM',
        person: 'kofi',
        color: 'teal',
        depth: 1,
      },
    },
    {
      id: 'c2',
      kind: 'resource',
      type: 'reply',
      label: 'I’d prefer Jan 4',
      data: {
        initials: 'HN',
        person: 'hana',
        color: 'blue',
        depth: 1,
      },
    },
    {
      id: 'c21',
      kind: 'resource',
      type: 'reply',
      label: 'Jan 4 it is, then',
      data: {
        initials: 'AT',
        person: 'aiko',
        color: 'purple',
        depth: 2,
      },
    },
    {
      id: 'd',
      kind: 'resource',
      type: 'thread',
      label: 'Lost: blue wheelbarrow',
      data: {
        initials: 'OP',
        person: 'owen',
        color: 'purple',
        depth: 0,
        detail: 'Owen · 1w · 1 reply',
      },
    },
    {
      id: 'd1',
      kind: 'resource',
      type: 'reply',
      label: 'Found it behind the compost',
      data: {
        initials: 'TR',
        person: 'tomas',
        color: 'blue',
        depth: 1,
      },
    },
  ],
  edges: [
    {
      id: 'a>a1',
      source: 'a',
      target: 'a1',
      type: 'reply',
    },
    {
      id: 'a1>a11',
      source: 'a1',
      target: 'a11',
      type: 'reply',
    },
    {
      id: 'a1>a12',
      source: 'a1',
      target: 'a12',
      type: 'reply',
    },
    {
      id: 'a>a2',
      source: 'a',
      target: 'a2',
      type: 'reply',
    },
    {
      id: 'a2>a21',
      source: 'a2',
      target: 'a21',
      type: 'reply',
    },
    {
      id: 'a>a3',
      source: 'a',
      target: 'a3',
      type: 'reply',
    },
    {
      id: 'b>b1',
      source: 'b',
      target: 'b1',
      type: 'reply',
    },
    {
      id: 'b1>b11',
      source: 'b1',
      target: 'b11',
      type: 'reply',
    },
    {
      id: 'b11>b111',
      source: 'b11',
      target: 'b111',
      type: 'reply',
    },
    {
      id: 'b>b2',
      source: 'b',
      target: 'b2',
      type: 'reply',
    },
    {
      id: 'c>c1',
      source: 'c',
      target: 'c1',
      type: 'reply',
    },
    {
      id: 'c>c2',
      source: 'c',
      target: 'c2',
      type: 'reply',
    },
    {
      id: 'c2>c21',
      source: 'c2',
      target: 'c21',
      type: 'reply',
    },
    {
      id: 'd>d1',
      source: 'd',
      target: 'd1',
      type: 'reply',
    },
  ],
};

/** Who replies to whom over ninety days: each person sized by how much they wrote, each line by how often two people answered each other. */
export const PEOPLE: SampleGraph = {
  nodes: [
    {
      id: 'maya',
      kind: 'resource',
      type: 'person',
      label: 'Maya',
      data: {
        group: 'garden',
        messages: 64,
        initials: 'MO',
      },
    },
    {
      id: 'tomas',
      kind: 'resource',
      type: 'person',
      label: 'Tomás',
      data: {
        group: 'garden',
        messages: 41,
        initials: 'TR',
      },
    },
    {
      id: 'lena',
      kind: 'resource',
      type: 'person',
      label: 'Lena',
      data: {
        group: 'garden',
        messages: 18,
        initials: 'LF',
      },
    },
    {
      id: 'kofi',
      kind: 'resource',
      type: 'person',
      label: 'Kofi',
      data: {
        group: 'garden',
        messages: 12,
        initials: 'KM',
      },
    },
    {
      id: 'priya',
      kind: 'resource',
      type: 'person',
      label: 'Priya',
      data: {
        group: 'repair',
        messages: 52,
        initials: 'PN',
      },
    },
    {
      id: 'sam',
      kind: 'resource',
      type: 'person',
      label: 'Sam',
      data: {
        group: 'repair',
        messages: 23,
        initials: 'SW',
      },
    },
    {
      id: 'ezra',
      kind: 'resource',
      type: 'person',
      label: 'Ezra',
      data: {
        group: 'repair',
        messages: 9,
        initials: 'EC',
      },
    },
    {
      id: 'noor',
      kind: 'resource',
      type: 'person',
      label: 'Noor',
      data: {
        group: 'repair',
        messages: 15,
        initials: 'NH',
      },
    },
    {
      id: 'jonas',
      kind: 'resource',
      type: 'person',
      label: 'Jonas',
      data: {
        group: 'tools',
        messages: 33,
        initials: 'JB',
      },
    },
    {
      id: 'rosa',
      kind: 'resource',
      type: 'person',
      label: 'Rosa',
      data: {
        group: 'tools',
        messages: 11,
        initials: 'RL',
      },
    },
    {
      id: 'owen',
      kind: 'resource',
      type: 'person',
      label: 'Owen',
      data: {
        group: 'tools',
        messages: 7,
        initials: 'OP',
      },
    },
    {
      id: 'aiko',
      kind: 'resource',
      type: 'person',
      label: 'Aiko',
      data: {
        group: 'events',
        messages: 38,
        initials: 'AT',
      },
    },
    {
      id: 'hana',
      kind: 'resource',
      type: 'person',
      label: 'Hana',
      data: {
        group: 'events',
        messages: 16,
        initials: 'HN',
      },
    },
    {
      id: 'dev',
      kind: 'resource',
      type: 'person',
      label: 'Dev',
      data: {
        group: 'events',
        messages: 10,
        initials: 'DP',
      },
    },
    {
      id: 'iris',
      kind: 'resource',
      type: 'person',
      label: 'Iris',
      data: {
        group: 'events',
        messages: 5,
        initials: 'IM',
      },
    },
    {
      id: 'leila',
      kind: 'resource',
      type: 'person',
      label: 'Leila',
      data: {
        group: 'garden',
        messages: 6,
        initials: 'LF',
      },
    },
  ],
  edges: [
    {
      id: 'maya>tomas',
      source: 'maya',
      target: 'tomas',
      type: 'replies',
      data: {
        weight: 14,
      },
    },
    {
      id: 'maya>lena',
      source: 'maya',
      target: 'lena',
      type: 'replies',
      data: {
        weight: 6,
      },
    },
    {
      id: 'maya>kofi',
      source: 'maya',
      target: 'kofi',
      type: 'replies',
      data: {
        weight: 4,
      },
    },
    {
      id: 'maya>priya',
      source: 'maya',
      target: 'priya',
      type: 'replies',
      data: {
        weight: 7,
      },
    },
    {
      id: 'maya>aiko',
      source: 'maya',
      target: 'aiko',
      type: 'replies',
      data: {
        weight: 9,
      },
    },
    {
      id: 'maya>jonas',
      source: 'maya',
      target: 'jonas',
      type: 'replies',
      data: {
        weight: 3,
      },
    },
    {
      id: 'tomas>lena',
      source: 'tomas',
      target: 'lena',
      type: 'replies',
      data: {
        weight: 3,
      },
    },
    {
      id: 'tomas>kofi',
      source: 'tomas',
      target: 'kofi',
      type: 'replies',
      data: {
        weight: 5,
      },
    },
    {
      id: 'tomas>jonas',
      source: 'tomas',
      target: 'jonas',
      type: 'replies',
      data: {
        weight: 4,
      },
    },
    {
      id: 'tomas>leila',
      source: 'tomas',
      target: 'leila',
      type: 'replies',
      data: {
        weight: 2,
      },
    },
    {
      id: 'priya>sam',
      source: 'priya',
      target: 'sam',
      type: 'replies',
      data: {
        weight: 11,
      },
    },
    {
      id: 'priya>ezra',
      source: 'priya',
      target: 'ezra',
      type: 'replies',
      data: {
        weight: 4,
      },
    },
    {
      id: 'priya>noor',
      source: 'priya',
      target: 'noor',
      type: 'replies',
      data: {
        weight: 5,
      },
    },
    {
      id: 'sam>ezra',
      source: 'sam',
      target: 'ezra',
      type: 'replies',
      data: {
        weight: 3,
      },
    },
    {
      id: 'sam>jonas',
      source: 'sam',
      target: 'jonas',
      type: 'replies',
      data: {
        weight: 2,
      },
    },
    {
      id: 'noor>aiko',
      source: 'noor',
      target: 'aiko',
      type: 'replies',
      data: {
        weight: 2,
      },
    },
    {
      id: 'jonas>rosa',
      source: 'jonas',
      target: 'rosa',
      type: 'replies',
      data: {
        weight: 6,
      },
    },
    {
      id: 'jonas>owen',
      source: 'jonas',
      target: 'owen',
      type: 'replies',
      data: {
        weight: 3,
      },
    },
    {
      id: 'rosa>owen',
      source: 'rosa',
      target: 'owen',
      type: 'replies',
      data: {
        weight: 2,
      },
    },
    {
      id: 'aiko>hana',
      source: 'aiko',
      target: 'hana',
      type: 'replies',
      data: {
        weight: 8,
      },
    },
    {
      id: 'aiko>dev',
      source: 'aiko',
      target: 'dev',
      type: 'replies',
      data: {
        weight: 5,
      },
    },
    {
      id: 'aiko>iris',
      source: 'aiko',
      target: 'iris',
      type: 'replies',
      data: {
        weight: 2,
      },
    },
    {
      id: 'hana>dev',
      source: 'hana',
      target: 'dev',
      type: 'replies',
      data: {
        weight: 3,
      },
    },
    {
      id: 'hana>lena',
      source: 'hana',
      target: 'lena',
      type: 'replies',
      data: {
        weight: 2,
      },
    },
    {
      id: 'kofi>leila',
      source: 'kofi',
      target: 'leila',
      type: 'replies',
      data: {
        weight: 2,
      },
    },
    {
      id: 'priya>aiko',
      source: 'priya',
      target: 'aiko',
      type: 'replies',
      data: {
        weight: 3,
      },
    },
    {
      id: 'dev>sam',
      source: 'dev',
      target: 'sam',
      type: 'replies',
      data: {
        weight: 1,
      },
    },
    {
      id: 'rosa>maya',
      source: 'rosa',
      target: 'maya',
      type: 'replies',
      data: {
        weight: 1,
      },
    },
  ],
};

/** A plan for a community garden as a mind map: one idea, six branches, twenty ideas under them. */
export const GARDEN_PLAN: SampleGraph = {
  nodes: [
    {
      id: 'root',
      kind: 'resource',
      type: 'idea',
      label: 'Community garden 2027',
      data: {
        depth: 0,
        detail: 'Riverside Commons',
      },
    },
    {
      id: 'plots',
      kind: 'resource',
      type: 'branch',
      label: 'Plots',
      data: {
        depth: 1,
        side: 1,
        color: 'green',
      },
    },
    {
      id: 'plots-0',
      kind: 'resource',
      type: 'leaf',
      label: 'Raised beds',
      data: {
        depth: 2,
        color: 'green',
      },
    },
    {
      id: 'plots-1',
      kind: 'resource',
      type: 'leaf',
      label: 'Waitlist',
      data: {
        depth: 2,
        color: 'green',
      },
    },
    {
      id: 'plots-2',
      kind: 'resource',
      type: 'leaf',
      label: 'Accessible plots',
      data: {
        depth: 2,
        color: 'green',
      },
    },
    {
      id: 'plots-3',
      kind: 'resource',
      type: 'leaf',
      label: 'Shared herb bed',
      data: {
        depth: 2,
        color: 'green',
      },
    },
    {
      id: 'water',
      kind: 'resource',
      type: 'branch',
      label: 'Water',
      data: {
        depth: 1,
        side: 1,
        color: 'blue',
      },
    },
    {
      id: 'water-0',
      kind: 'resource',
      type: 'leaf',
      label: 'Rain barrels',
      data: {
        depth: 2,
        color: 'blue',
      },
    },
    {
      id: 'water-1',
      kind: 'resource',
      type: 'leaf',
      label: 'Drip lines',
      data: {
        depth: 2,
        color: 'blue',
      },
    },
    {
      id: 'water-2',
      kind: 'resource',
      type: 'leaf',
      label: 'Summer rota',
      data: {
        depth: 2,
        color: 'blue',
      },
    },
    {
      id: 'funding',
      kind: 'resource',
      type: 'branch',
      label: 'Funding',
      data: {
        depth: 1,
        side: 1,
        color: 'orange',
      },
    },
    {
      id: 'funding-0',
      kind: 'resource',
      type: 'leaf',
      label: 'Council grant',
      data: {
        depth: 2,
        color: 'orange',
      },
    },
    {
      id: 'funding-1',
      kind: 'resource',
      type: 'leaf',
      label: 'Plot fees',
      data: {
        depth: 2,
        color: 'orange',
      },
    },
    {
      id: 'funding-2',
      kind: 'resource',
      type: 'leaf',
      label: 'Plant sale',
      data: {
        depth: 2,
        color: 'orange',
      },
    },
    {
      id: 'people',
      kind: 'resource',
      type: 'branch',
      label: 'People',
      data: {
        depth: 1,
        side: -1,
        color: 'pink',
      },
    },
    {
      id: 'people-0',
      kind: 'resource',
      type: 'leaf',
      label: 'Volunteer days',
      data: {
        depth: 2,
        color: 'pink',
      },
    },
    {
      id: 'people-1',
      kind: 'resource',
      type: 'leaf',
      label: 'Mentors',
      data: {
        depth: 2,
        color: 'pink',
      },
    },
    {
      id: 'people-2',
      kind: 'resource',
      type: 'leaf',
      label: 'School visits',
      data: {
        depth: 2,
        color: 'pink',
      },
    },
    {
      id: 'people-3',
      kind: 'resource',
      type: 'leaf',
      label: 'Newsletter',
      data: {
        depth: 2,
        color: 'pink',
      },
    },
    {
      id: 'events',
      kind: 'resource',
      type: 'branch',
      label: 'Events',
      data: {
        depth: 1,
        side: -1,
        color: 'purple',
      },
    },
    {
      id: 'events-0',
      kind: 'resource',
      type: 'leaf',
      label: 'Spring opening',
      data: {
        depth: 2,
        color: 'purple',
      },
    },
    {
      id: 'events-1',
      kind: 'resource',
      type: 'leaf',
      label: 'Harvest supper',
      data: {
        depth: 2,
        color: 'purple',
      },
    },
    {
      id: 'events-2',
      kind: 'resource',
      type: 'leaf',
      label: 'Seed swap',
      data: {
        depth: 2,
        color: 'purple',
      },
    },
    {
      id: 'soil',
      kind: 'resource',
      type: 'branch',
      label: 'Soil',
      data: {
        depth: 1,
        side: -1,
        color: 'teal',
      },
    },
    {
      id: 'soil-0',
      kind: 'resource',
      type: 'leaf',
      label: 'Compost bays',
      data: {
        depth: 2,
        color: 'teal',
      },
    },
    {
      id: 'soil-1',
      kind: 'resource',
      type: 'leaf',
      label: 'Leaf mould',
      data: {
        depth: 2,
        color: 'teal',
      },
    },
    {
      id: 'soil-2',
      kind: 'resource',
      type: 'leaf',
      label: 'Soil test',
      data: {
        depth: 2,
        color: 'teal',
      },
    },
  ],
  edges: [
    {
      id: 'root>plots',
      source: 'root',
      target: 'plots',
      type: 'branch',
      data: {
        color: 'green',
      },
    },
    {
      id: 'plots>plots-0',
      source: 'plots',
      target: 'plots-0',
      type: 'branch',
      data: {
        color: 'green',
      },
    },
    {
      id: 'plots>plots-1',
      source: 'plots',
      target: 'plots-1',
      type: 'branch',
      data: {
        color: 'green',
      },
    },
    {
      id: 'plots>plots-2',
      source: 'plots',
      target: 'plots-2',
      type: 'branch',
      data: {
        color: 'green',
      },
    },
    {
      id: 'plots>plots-3',
      source: 'plots',
      target: 'plots-3',
      type: 'branch',
      data: {
        color: 'green',
      },
    },
    {
      id: 'root>water',
      source: 'root',
      target: 'water',
      type: 'branch',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'water>water-0',
      source: 'water',
      target: 'water-0',
      type: 'branch',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'water>water-1',
      source: 'water',
      target: 'water-1',
      type: 'branch',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'water>water-2',
      source: 'water',
      target: 'water-2',
      type: 'branch',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'root>funding',
      source: 'root',
      target: 'funding',
      type: 'branch',
      data: {
        color: 'orange',
      },
    },
    {
      id: 'funding>funding-0',
      source: 'funding',
      target: 'funding-0',
      type: 'branch',
      data: {
        color: 'orange',
      },
    },
    {
      id: 'funding>funding-1',
      source: 'funding',
      target: 'funding-1',
      type: 'branch',
      data: {
        color: 'orange',
      },
    },
    {
      id: 'funding>funding-2',
      source: 'funding',
      target: 'funding-2',
      type: 'branch',
      data: {
        color: 'orange',
      },
    },
    {
      id: 'root>people',
      source: 'root',
      target: 'people',
      type: 'branch',
      data: {
        color: 'pink',
      },
    },
    {
      id: 'people>people-0',
      source: 'people',
      target: 'people-0',
      type: 'branch',
      data: {
        color: 'pink',
      },
    },
    {
      id: 'people>people-1',
      source: 'people',
      target: 'people-1',
      type: 'branch',
      data: {
        color: 'pink',
      },
    },
    {
      id: 'people>people-2',
      source: 'people',
      target: 'people-2',
      type: 'branch',
      data: {
        color: 'pink',
      },
    },
    {
      id: 'people>people-3',
      source: 'people',
      target: 'people-3',
      type: 'branch',
      data: {
        color: 'pink',
      },
    },
    {
      id: 'root>events',
      source: 'root',
      target: 'events',
      type: 'branch',
      data: {
        color: 'purple',
      },
    },
    {
      id: 'events>events-0',
      source: 'events',
      target: 'events-0',
      type: 'branch',
      data: {
        color: 'purple',
      },
    },
    {
      id: 'events>events-1',
      source: 'events',
      target: 'events-1',
      type: 'branch',
      data: {
        color: 'purple',
      },
    },
    {
      id: 'events>events-2',
      source: 'events',
      target: 'events-2',
      type: 'branch',
      data: {
        color: 'purple',
      },
    },
    {
      id: 'root>soil',
      source: 'root',
      target: 'soil',
      type: 'branch',
      data: {
        color: 'teal',
      },
    },
    {
      id: 'soil>soil-0',
      source: 'soil',
      target: 'soil-0',
      type: 'branch',
      data: {
        color: 'teal',
      },
    },
    {
      id: 'soil>soil-1',
      source: 'soil',
      target: 'soil-1',
      type: 'branch',
      data: {
        color: 'teal',
      },
    },
    {
      id: 'soil>soil-2',
      source: 'soil',
      target: 'soil-2',
      type: 'branch',
      data: {
        color: 'teal',
      },
    },
  ],
};

/** Two circles of a space and the roles inside them, each with who holds it. */
export const ROLES: SampleGraph = {
  nodes: [
    {
      id: 'stewards',
      kind: 'resource',
      type: 'circle',
      label: 'Stewards circle',
      data: {
        color: 'purple',
        detail: '4 people',
        holders: ['Aiko Tanaka', 'Noor Haddad', 'Jonas Berg', 'Maya Okafor'],
        order: 0,
      },
    },
    {
      id: 'facil',
      kind: 'resource',
      type: 'role',
      label: 'Facilitation',
      data: {
        color: 'purple',
        detail: 'Aiko Tanaka',
        holders: ['Aiko Tanaka'],
        order: 1,
      },
    },
    {
      id: 'host',
      kind: 'resource',
      type: 'role',
      label: 'Meeting host',
      data: {
        color: 'purple',
        detail: 'Aiko Tanaka',
        holders: ['Aiko Tanaka'],
        order: 2,
      },
    },
    {
      id: 'notes',
      kind: 'resource',
      type: 'role',
      label: 'Note taker',
      data: {
        color: 'purple',
        detail: 'Hana Novak',
        holders: ['Hana Novak'],
        order: 3,
      },
    },
    {
      id: 'finance',
      kind: 'resource',
      type: 'role',
      label: 'Finance',
      data: {
        color: 'purple',
        detail: 'Noor Haddad',
        holders: ['Noor Haddad'],
        order: 4,
      },
    },
    {
      id: 'treas',
      kind: 'resource',
      type: 'role',
      label: 'Treasurer',
      data: {
        color: 'purple',
        detail: 'Noor Haddad',
        holders: ['Noor Haddad'],
        order: 5,
      },
    },
    {
      id: 'grants',
      kind: 'resource',
      type: 'role',
      label: 'Grant writer',
      data: {
        color: 'purple',
        detail: 'Lena Fischer',
        holders: ['Lena Fischer'],
        order: 6,
      },
    },
    {
      id: 'tech',
      kind: 'resource',
      type: 'role',
      label: 'Tech',
      data: {
        color: 'purple',
        detail: 'Jonas Berg',
        holders: ['Jonas Berg'],
        order: 7,
      },
    },
    {
      id: 'admin',
      kind: 'resource',
      type: 'role',
      label: 'Space admin',
      data: {
        color: 'purple',
        detail: 'Jonas Berg',
        holders: ['Jonas Berg'],
        order: 8,
      },
    },
    {
      id: 'backup',
      kind: 'resource',
      type: 'role',
      label: 'Backups',
      data: {
        color: 'purple',
        detail: 'Open seat',
        open: true,
        holders: [],
        order: 9,
      },
    },
    {
      id: 'garden',
      kind: 'resource',
      type: 'circle',
      label: 'Garden working group',
      data: {
        color: 'green',
        detail: '3 people',
        holders: ['Maya Okafor', 'Tomás Reyes', 'Dev Patel'],
        order: 10,
      },
    },
    {
      id: 'plots',
      kind: 'resource',
      type: 'role',
      label: 'Plots',
      data: {
        color: 'green',
        detail: 'Tomás Reyes',
        holders: ['Tomás Reyes'],
        order: 11,
      },
    },
    {
      id: 'alloc',
      kind: 'resource',
      type: 'role',
      label: 'Allocations',
      data: {
        color: 'green',
        detail: 'Tomás Reyes',
        holders: ['Tomás Reyes'],
        order: 12,
      },
    },
    {
      id: 'water',
      kind: 'resource',
      type: 'role',
      label: 'Water rota',
      data: {
        color: 'green',
        detail: '2 people',
        holders: ['Kofi Mensah', 'Leila Farah'],
        order: 13,
      },
    },
    {
      id: 'compost',
      kind: 'resource',
      type: 'role',
      label: 'Compost lead',
      data: {
        color: 'green',
        detail: 'Leila Farah',
        holders: ['Leila Farah'],
        order: 14,
      },
    },
    {
      id: 'events',
      kind: 'resource',
      type: 'role',
      label: 'Events',
      data: {
        color: 'green',
        detail: 'Dev Patel',
        holders: ['Dev Patel'],
        order: 15,
      },
    },
    {
      id: 'evlead',
      kind: 'resource',
      type: 'role',
      label: 'Event lead',
      data: {
        color: 'green',
        detail: 'Dev Patel',
        holders: ['Dev Patel'],
        order: 16,
      },
    },
    {
      id: 'vols',
      kind: 'resource',
      type: 'role',
      label: 'Volunteers',
      data: {
        color: 'green',
        detail: '3 people',
        holders: ['Iris Chen', 'Hana Novak', 'Owen Price'],
        order: 17,
      },
    },
  ],
  edges: [
    {
      id: 'stewards>facil',
      source: 'stewards',
      target: 'facil',
      type: 'holds',
    },
    {
      id: 'facil>host',
      source: 'facil',
      target: 'host',
      type: 'holds',
    },
    {
      id: 'facil>notes',
      source: 'facil',
      target: 'notes',
      type: 'holds',
    },
    {
      id: 'stewards>finance',
      source: 'stewards',
      target: 'finance',
      type: 'holds',
    },
    {
      id: 'finance>treas',
      source: 'finance',
      target: 'treas',
      type: 'holds',
    },
    {
      id: 'finance>grants',
      source: 'finance',
      target: 'grants',
      type: 'holds',
    },
    {
      id: 'stewards>tech',
      source: 'stewards',
      target: 'tech',
      type: 'holds',
    },
    {
      id: 'tech>admin',
      source: 'tech',
      target: 'admin',
      type: 'holds',
    },
    {
      id: 'tech>backup',
      source: 'tech',
      target: 'backup',
      type: 'holds',
    },
    {
      id: 'garden>plots',
      source: 'garden',
      target: 'plots',
      type: 'holds',
    },
    {
      id: 'plots>alloc',
      source: 'plots',
      target: 'alloc',
      type: 'holds',
    },
    {
      id: 'plots>water',
      source: 'plots',
      target: 'water',
      type: 'holds',
    },
    {
      id: 'plots>compost',
      source: 'plots',
      target: 'compost',
      type: 'holds',
    },
    {
      id: 'garden>events',
      source: 'garden',
      target: 'events',
      type: 'holds',
    },
    {
      id: 'events>evlead',
      source: 'events',
      target: 'evlead',
      type: 'holds',
    },
    {
      id: 'events>vols',
      source: 'events',
      target: 'vols',
      type: 'holds',
    },
  ],
};

/** The tasks of preparing a repair café, each after the ones it waits on. */
export const TASKS: SampleGraph = {
  nodes: [
    {
      id: 'hall',
      kind: 'resource',
      type: 'task',
      label: 'Book the hall',
      data: {
        status: 'done',
        assignee: 'AT',
        due: 'Nov 20',
      },
    },
    {
      id: 'fixers',
      kind: 'resource',
      type: 'task',
      label: 'Confirm fixers',
      data: {
        status: 'done',
        assignee: 'PN',
        due: 'Nov 24',
      },
    },
    {
      id: 'poster',
      kind: 'resource',
      type: 'task',
      label: 'Draft poster',
      data: {
        status: 'done',
        assignee: 'HN',
        due: 'Nov 26',
      },
    },
    {
      id: 'print',
      kind: 'resource',
      type: 'task',
      label: 'Print posters',
      data: {
        status: 'done',
        assignee: 'HN',
        due: 'Dec 2',
      },
    },
    {
      id: 'parts',
      kind: 'resource',
      type: 'task',
      label: 'Order parts',
      data: {
        status: 'doing',
        assignee: 'SW',
        due: 'Dec 9',
      },
    },
    {
      id: 'pat',
      kind: 'resource',
      type: 'task',
      label: 'Borrow tester',
      data: {
        status: 'todo',
        assignee: 'EC',
        due: 'Dec 12',
      },
    },
    {
      id: 'form',
      kind: 'resource',
      type: 'task',
      label: 'Sign-up form',
      data: {
        status: 'doing',
        assignee: 'JB',
        due: 'Dec 8',
      },
    },
    {
      id: 'tables',
      kind: 'resource',
      type: 'task',
      label: 'Arrange tables',
      data: {
        status: 'todo',
        assignee: 'OP',
        due: 'Dec 18',
      },
    },
    {
      id: 'notice',
      kind: 'resource',
      type: 'task',
      label: 'Noticeboards',
      data: {
        status: 'todo',
        assignee: 'HN',
        due: 'Dec 10',
      },
    },
    {
      id: 'safety',
      kind: 'resource',
      type: 'task',
      label: 'Safety notes',
      data: {
        status: 'todo',
        assignee: 'EC',
        due: 'Dec 14',
      },
    },
    {
      id: 'rota',
      kind: 'resource',
      type: 'task',
      label: 'Fixer rota',
      data: {
        status: 'blocked',
        assignee: 'PN',
        due: 'Dec 13',
      },
    },
    {
      id: 'cake',
      kind: 'resource',
      type: 'task',
      label: 'Tea & cake',
      data: {
        status: 'todo',
        assignee: 'AT',
        due: 'Dec 15',
      },
    },
    {
      id: 'brief',
      kind: 'resource',
      type: 'task',
      label: 'Briefing',
      data: {
        status: 'todo',
        assignee: 'PN',
        due: 'Dec 17',
      },
    },
    {
      id: 'day',
      kind: 'resource',
      type: 'task',
      label: 'Repair café',
      data: {
        status: 'todo',
        assignee: 'PN',
        due: 'Dec 20',
      },
    },
  ],
  edges: [
    {
      id: 'poster>print',
      source: 'poster',
      target: 'print',
      type: 'blocks',
    },
    {
      id: 'fixers>parts',
      source: 'fixers',
      target: 'parts',
      type: 'blocks',
    },
    {
      id: 'fixers>pat',
      source: 'fixers',
      target: 'pat',
      type: 'blocks',
    },
    {
      id: 'hall>form',
      source: 'hall',
      target: 'form',
      type: 'blocks',
    },
    {
      id: 'hall>tables',
      source: 'hall',
      target: 'tables',
      type: 'blocks',
    },
    {
      id: 'print>notice',
      source: 'print',
      target: 'notice',
      type: 'blocks',
    },
    {
      id: 'form>notice',
      source: 'form',
      target: 'notice',
      type: 'blocks',
    },
    {
      id: 'pat>safety',
      source: 'pat',
      target: 'safety',
      type: 'blocks',
    },
    {
      id: 'fixers>rota',
      source: 'fixers',
      target: 'rota',
      type: 'blocks',
    },
    {
      id: 'form>rota',
      source: 'form',
      target: 'rota',
      type: 'blocks',
    },
    {
      id: 'form>cake',
      source: 'form',
      target: 'cake',
      type: 'blocks',
    },
    {
      id: 'safety>brief',
      source: 'safety',
      target: 'brief',
      type: 'blocks',
    },
    {
      id: 'rota>brief',
      source: 'rota',
      target: 'brief',
      type: 'blocks',
    },
    {
      id: 'parts>day',
      source: 'parts',
      target: 'day',
      type: 'blocks',
    },
    {
      id: 'notice>day',
      source: 'notice',
      target: 'day',
      type: 'blocks',
    },
    {
      id: 'tables>day',
      source: 'tables',
      target: 'day',
      type: 'blocks',
    },
    {
      id: 'brief>day',
      source: 'brief',
      target: 'day',
      type: 'blocks',
    },
    {
      id: 'cake>day',
      source: 'cake',
      target: 'day',
      type: 'blocks',
    },
  ],
};

/** Five weeks of a space: posts, events, decisions and finished tasks on the day they happened, each pointing at what it followed from. */
export const FIVE_WEEKS: SampleGraph = {
  nodes: [
    {
      id: 'agm',
      kind: 'resource',
      type: 'event',
      label: 'Garden AGM',
      data: {
        week: 0,
        day: 0,
      },
    },
    {
      id: 'agmnotes',
      kind: 'resource',
      type: 'post',
      label: 'AGM notes',
      data: {
        week: 0,
        day: 2,
      },
    },
    {
      id: 'fees',
      kind: 'resource',
      type: 'decision',
      label: 'Plot fees set',
      data: {
        week: 0,
        day: 4,
      },
    },
    {
      id: 'swap',
      kind: 'resource',
      type: 'event',
      label: 'Seed swap',
      data: {
        week: 1,
        day: 1,
      },
    },
    {
      id: 'seedlist',
      kind: 'resource',
      type: 'post',
      label: 'Seed list',
      data: {
        week: 1,
        day: 1,
      },
    },
    {
      id: 'rotadraft',
      kind: 'resource',
      type: 'post',
      label: 'Rota draft',
      data: {
        week: 1,
        day: 3,
      },
    },
    {
      id: 'compost',
      kind: 'resource',
      type: 'event',
      label: 'Compost day',
      data: {
        week: 1,
        day: 5,
      },
    },
    {
      id: 'rota',
      kind: 'resource',
      type: 'decision',
      label: 'Rota agreed',
      data: {
        week: 2,
        day: 0,
      },
    },
    {
      id: 'poster',
      kind: 'resource',
      type: 'post',
      label: 'Poster draft',
      data: {
        week: 2,
        day: 2,
      },
    },
    {
      id: 'hall',
      kind: 'resource',
      type: 'task',
      label: 'Hall booked',
      data: {
        week: 2,
        day: 3,
      },
    },
    {
      id: 'leaf',
      kind: 'resource',
      type: 'post',
      label: 'Leaf mould',
      data: {
        week: 2,
        day: 6,
      },
    },
    {
      id: 'plan',
      kind: 'resource',
      type: 'post',
      label: 'Café plan',
      data: {
        week: 3,
        day: 0,
      },
    },
    {
      id: 'signup',
      kind: 'resource',
      type: 'task',
      label: 'Sign-up live',
      data: {
        week: 3,
        day: 1,
      },
    },
    {
      id: 'bid',
      kind: 'resource',
      type: 'post',
      label: 'Grant bid',
      data: {
        week: 3,
        day: 2,
      },
    },
    {
      id: 'sent',
      kind: 'resource',
      type: 'task',
      label: 'Bid sent',
      data: {
        week: 3,
        day: 4,
      },
    },
    {
      id: 'wreath',
      kind: 'resource',
      type: 'event',
      label: 'Wreath class',
      data: {
        week: 3,
        day: 5,
      },
    },
    {
      id: 'safety',
      kind: 'resource',
      type: 'post',
      label: 'Safety notes',
      data: {
        week: 4,
        day: 0,
      },
    },
    {
      id: 'potluck',
      kind: 'resource',
      type: 'decision',
      label: 'Potluck: Jan 4',
      data: {
        week: 3,
        day: 6,
      },
    },
    {
      id: 'frota',
      kind: 'resource',
      type: 'task',
      label: 'Fixer rota',
      data: {
        week: 4,
        day: 2,
      },
    },
    {
      id: 'cafe',
      kind: 'resource',
      type: 'event',
      label: 'Repair café',
      data: {
        week: 4,
        day: 6,
      },
    },
  ],
  edges: [
    {
      id: 'agmnotes>agm',
      source: 'agmnotes',
      target: 'agm',
      type: 'refers',
    },
    {
      id: 'fees>agmnotes',
      source: 'fees',
      target: 'agmnotes',
      type: 'refers',
    },
    {
      id: 'seedlist>swap',
      source: 'seedlist',
      target: 'swap',
      type: 'refers',
    },
    {
      id: 'rotadraft>agmnotes',
      source: 'rotadraft',
      target: 'agmnotes',
      type: 'refers',
    },
    {
      id: 'rota>rotadraft',
      source: 'rota',
      target: 'rotadraft',
      type: 'refers',
    },
    {
      id: 'compost>rotadraft',
      source: 'compost',
      target: 'rotadraft',
      type: 'refers',
    },
    {
      id: 'leaf>compost',
      source: 'leaf',
      target: 'compost',
      type: 'refers',
    },
    {
      id: 'plan>hall',
      source: 'plan',
      target: 'hall',
      type: 'refers',
    },
    {
      id: 'plan>poster',
      source: 'plan',
      target: 'poster',
      type: 'refers',
    },
    {
      id: 'signup>plan',
      source: 'signup',
      target: 'plan',
      type: 'refers',
    },
    {
      id: 'bid>fees',
      source: 'bid',
      target: 'fees',
      type: 'refers',
    },
    {
      id: 'sent>bid',
      source: 'sent',
      target: 'bid',
      type: 'refers',
    },
    {
      id: 'safety>plan',
      source: 'safety',
      target: 'plan',
      type: 'refers',
    },
    {
      id: 'frota>signup',
      source: 'frota',
      target: 'signup',
      type: 'refers',
    },
    {
      id: 'cafe>signup',
      source: 'cafe',
      target: 'signup',
      type: 'refers',
    },
    {
      id: 'cafe>frota',
      source: 'cafe',
      target: 'frota',
      type: 'refers',
    },
    {
      id: 'potluck>compost',
      source: 'potluck',
      target: 'compost',
      type: 'refers',
    },
    {
      id: 'wreath>leaf',
      source: 'wreath',
      target: 'leaf',
      type: 'refers',
    },
  ],
};

/** Twenty-five posts in five topics, with the replies each drew and the posts that answer across topics. */
export const TOPICS: SampleGraph = {
  nodes: [
    {
      id: 'plant',
      kind: 'resource',
      type: 'post',
      label: 'Spring planting',
      data: {
        topic: 'garden',
        replies: 14,
      },
    },
    {
      id: 'compost',
      kind: 'resource',
      type: 'post',
      label: 'Compost rota',
      data: {
        topic: 'garden',
        replies: 9,
      },
    },
    {
      id: 'seeds',
      kind: 'resource',
      type: 'post',
      label: 'Seed swap recap',
      data: {
        topic: 'garden',
        replies: 6,
      },
    },
    {
      id: 'water',
      kind: 'resource',
      type: 'post',
      label: 'Rain barrels',
      data: {
        topic: 'garden',
        replies: 4,
      },
    },
    {
      id: 'beds',
      kind: 'resource',
      type: 'post',
      label: 'Raised beds',
      data: {
        topic: 'garden',
        replies: 11,
      },
    },
    {
      id: 'herbs',
      kind: 'resource',
      type: 'post',
      label: 'Herb bed',
      data: {
        topic: 'garden',
        replies: 3,
      },
    },
    {
      id: 'toaster',
      kind: 'resource',
      type: 'post',
      label: 'Toaster fix',
      data: {
        topic: 'repair',
        replies: 5,
      },
    },
    {
      id: 'solder',
      kind: 'resource',
      type: 'post',
      label: 'Soldering 101',
      data: {
        topic: 'repair',
        replies: 12,
      },
    },
    {
      id: 'pat',
      kind: 'resource',
      type: 'post',
      label: 'PAT testing',
      data: {
        topic: 'repair',
        replies: 7,
      },
    },
    {
      id: 'fixers',
      kind: 'resource',
      type: 'post',
      label: 'Fixer sign-up',
      data: {
        topic: 'repair',
        replies: 8,
      },
    },
    {
      id: 'bikes',
      kind: 'resource',
      type: 'post',
      label: 'Bike clinic',
      data: {
        topic: 'repair',
        replies: 4,
      },
    },
    {
      id: 'drills',
      kind: 'resource',
      type: 'post',
      label: 'Drill inventory',
      data: {
        topic: 'tools',
        replies: 3,
      },
    },
    {
      id: 'rules',
      kind: 'resource',
      type: 'post',
      label: 'Lending rules',
      data: {
        topic: 'tools',
        replies: 10,
      },
    },
    {
      id: 'cards',
      kind: 'resource',
      type: 'post',
      label: 'Member cards',
      data: {
        topic: 'tools',
        replies: 2,
      },
    },
    {
      id: 'ladder',
      kind: 'resource',
      type: 'post',
      label: 'Ladder repair',
      data: {
        topic: 'tools',
        replies: 5,
      },
    },
    {
      id: 'late',
      kind: 'resource',
      type: 'post',
      label: 'Late returns',
      data: {
        topic: 'tools',
        replies: 6,
      },
    },
    {
      id: 'potluck',
      kind: 'resource',
      type: 'post',
      label: 'Winter potluck',
      data: {
        topic: 'events',
        replies: 13,
      },
    },
    {
      id: 'wreath',
      kind: 'resource',
      type: 'post',
      label: 'Wreath class',
      data: {
        topic: 'events',
        replies: 5,
      },
    },
    {
      id: 'opening',
      kind: 'resource',
      type: 'post',
      label: 'Spring opening',
      data: {
        topic: 'events',
        replies: 7,
      },
    },
    {
      id: 'film',
      kind: 'resource',
      type: 'post',
      label: 'Film night',
      data: {
        topic: 'events',
        replies: 4,
      },
    },
    {
      id: 'harvest',
      kind: 'resource',
      type: 'post',
      label: 'Harvest supper',
      data: {
        topic: 'events',
        replies: 6,
      },
    },
    {
      id: 'agm',
      kind: 'resource',
      type: 'post',
      label: 'AGM notes',
      data: {
        topic: 'gov',
        replies: 9,
      },
    },
    {
      id: 'grant',
      kind: 'resource',
      type: 'post',
      label: 'Grant bid',
      data: {
        topic: 'gov',
        replies: 11,
      },
    },
    {
      id: 'budget',
      kind: 'resource',
      type: 'post',
      label: 'Budget 2027',
      data: {
        topic: 'gov',
        replies: 6,
      },
    },
    {
      id: 'code',
      kind: 'resource',
      type: 'post',
      label: 'Code of conduct',
      data: {
        topic: 'gov',
        replies: 8,
      },
    },
  ],
  edges: [
    {
      id: 'plant>beds',
      source: 'plant',
      target: 'beds',
      type: 'same',
    },
    {
      id: 'plant>seeds',
      source: 'plant',
      target: 'seeds',
      type: 'same',
    },
    {
      id: 'compost>water',
      source: 'compost',
      target: 'water',
      type: 'same',
    },
    {
      id: 'beds>herbs',
      source: 'beds',
      target: 'herbs',
      type: 'same',
    },
    {
      id: 'solder>toaster',
      source: 'solder',
      target: 'toaster',
      type: 'same',
    },
    {
      id: 'solder>pat',
      source: 'solder',
      target: 'pat',
      type: 'same',
    },
    {
      id: 'fixers>bikes',
      source: 'fixers',
      target: 'bikes',
      type: 'same',
    },
    {
      id: 'rules>late',
      source: 'rules',
      target: 'late',
      type: 'same',
    },
    {
      id: 'rules>cards',
      source: 'rules',
      target: 'cards',
      type: 'same',
    },
    {
      id: 'drills>ladder',
      source: 'drills',
      target: 'ladder',
      type: 'same',
    },
    {
      id: 'potluck>harvest',
      source: 'potluck',
      target: 'harvest',
      type: 'same',
    },
    {
      id: 'opening>wreath',
      source: 'opening',
      target: 'wreath',
      type: 'same',
    },
    {
      id: 'agm>budget',
      source: 'agm',
      target: 'budget',
      type: 'same',
    },
    {
      id: 'agm>code',
      source: 'agm',
      target: 'code',
      type: 'same',
    },
    {
      id: 'grant>budget',
      source: 'grant',
      target: 'budget',
      type: 'same',
    },
    {
      id: 'grant>beds',
      source: 'grant',
      target: 'beds',
      type: 'cross',
    },
    {
      id: 'grant>pat',
      source: 'grant',
      target: 'pat',
      type: 'cross',
    },
    {
      id: 'opening>plant',
      source: 'opening',
      target: 'plant',
      type: 'cross',
    },
    {
      id: 'ladder>fixers',
      source: 'ladder',
      target: 'fixers',
      type: 'cross',
    },
    {
      id: 'harvest>seeds',
      source: 'harvest',
      target: 'seeds',
      type: 'cross',
    },
    {
      id: 'code>rules',
      source: 'code',
      target: 'rules',
      type: 'cross',
    },
  ],
};

/** Records in four neighbouring spaces and the references between them, within a space and across. */
export const SPACES: SampleGraph = {
  nodes: [
    {
      id: 'r-seeds',
      kind: 'resource',
      type: 'record',
      label: 'Seed swap recap',
      data: {
        space: 'river',
        color: 'blue',
      },
    },
    {
      id: 'r-cafe',
      kind: 'resource',
      type: 'record',
      label: 'Repair café plan',
      data: {
        space: 'river',
        color: 'blue',
      },
    },
    {
      id: 'r-grant',
      kind: 'resource',
      type: 'record',
      label: 'Grant bid',
      data: {
        space: 'river',
        color: 'blue',
      },
    },
    {
      id: 'r-plots',
      kind: 'resource',
      type: 'record',
      label: 'Plot waitlist',
      data: {
        space: 'river',
        color: 'blue',
      },
    },
    {
      id: 'r-tools',
      kind: 'resource',
      type: 'record',
      label: 'Tool library',
      data: {
        space: 'river',
        color: 'blue',
      },
    },
    {
      id: 'c-seedlib',
      kind: 'resource',
      type: 'record',
      label: 'Seed library',
      data: {
        space: 'coop',
        color: 'green',
      },
    },
    {
      id: 'c-veg',
      kind: 'resource',
      type: 'record',
      label: 'Veg box rota',
      data: {
        space: 'coop',
        color: 'green',
      },
    },
    {
      id: 'c-surplus',
      kind: 'resource',
      type: 'record',
      label: 'Surplus sharing',
      data: {
        space: 'coop',
        color: 'green',
      },
    },
    {
      id: 'c-agm',
      kind: 'resource',
      type: 'record',
      label: 'Co-op AGM',
      data: {
        space: 'coop',
        color: 'green',
      },
    },
    {
      id: 'm-drawer',
      kind: 'resource',
      type: 'record',
      label: 'Seed drawer build',
      data: {
        space: 'makers',
        color: 'orange',
      },
    },
    {
      id: 'm-laser',
      kind: 'resource',
      type: 'record',
      label: 'Laser cutter',
      data: {
        space: 'makers',
        color: 'orange',
      },
    },
    {
      id: 'm-solder',
      kind: 'resource',
      type: 'record',
      label: 'Solder kits',
      data: {
        space: 'makers',
        color: 'orange',
      },
    },
    {
      id: 'm-open',
      kind: 'resource',
      type: 'record',
      label: 'Open workshop',
      data: {
        space: 'makers',
        color: 'orange',
      },
    },
    {
      id: 't-allot',
      kind: 'resource',
      type: 'record',
      label: 'Allotment policy',
      data: {
        space: 'council',
        color: 'purple',
      },
    },
    {
      id: 't-budget',
      kind: 'resource',
      type: 'record',
      label: 'Community fund',
      data: {
        space: 'council',
        color: 'purple',
      },
    },
    {
      id: 't-minutes',
      kind: 'resource',
      type: 'record',
      label: 'Ward minutes',
      data: {
        space: 'council',
        color: 'purple',
      },
    },
    {
      id: 't-consult',
      kind: 'resource',
      type: 'record',
      label: 'Park consultation',
      data: {
        space: 'council',
        color: 'purple',
      },
    },
  ],
  edges: [
    {
      id: 'r-seeds>r-plots',
      source: 'r-seeds',
      target: 'r-plots',
      type: 'within',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'r-cafe>r-tools',
      source: 'r-cafe',
      target: 'r-tools',
      type: 'within',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'r-grant>r-cafe',
      source: 'r-grant',
      target: 'r-cafe',
      type: 'within',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'c-seedlib>c-surplus',
      source: 'c-seedlib',
      target: 'c-surplus',
      type: 'within',
      data: {
        color: 'green',
      },
    },
    {
      id: 'c-veg>c-surplus',
      source: 'c-veg',
      target: 'c-surplus',
      type: 'within',
      data: {
        color: 'green',
      },
    },
    {
      id: 'c-agm>c-veg',
      source: 'c-agm',
      target: 'c-veg',
      type: 'within',
      data: {
        color: 'green',
      },
    },
    {
      id: 'm-drawer>m-laser',
      source: 'm-drawer',
      target: 'm-laser',
      type: 'within',
      data: {
        color: 'orange',
      },
    },
    {
      id: 'm-open>m-solder',
      source: 'm-open',
      target: 'm-solder',
      type: 'within',
      data: {
        color: 'orange',
      },
    },
    {
      id: 't-allot>t-consult',
      source: 't-allot',
      target: 't-consult',
      type: 'within',
      data: {
        color: 'purple',
      },
    },
    {
      id: 't-budget>t-minutes',
      source: 't-budget',
      target: 't-minutes',
      type: 'within',
      data: {
        color: 'purple',
      },
    },
    {
      id: 'r-seeds>c-seedlib',
      source: 'r-seeds',
      target: 'c-seedlib',
      type: 'across',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'm-drawer>c-seedlib',
      source: 'm-drawer',
      target: 'c-seedlib',
      type: 'across',
      data: {
        color: 'orange',
      },
    },
    {
      id: 'r-cafe>m-solder',
      source: 'r-cafe',
      target: 'm-solder',
      type: 'across',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'r-grant>t-budget',
      source: 'r-grant',
      target: 't-budget',
      type: 'across',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'r-plots>t-allot',
      source: 'r-plots',
      target: 't-allot',
      type: 'across',
      data: {
        color: 'blue',
      },
    },
    {
      id: 'c-surplus>r-tools',
      source: 'c-surplus',
      target: 'r-tools',
      type: 'across',
      data: {
        color: 'green',
      },
    },
    {
      id: 'm-open>r-cafe',
      source: 'm-open',
      target: 'r-cafe',
      type: 'across',
      data: {
        color: 'orange',
      },
    },
    {
      id: 't-consult>c-agm',
      source: 't-consult',
      target: 'c-agm',
      type: 'across',
      data: {
        color: 'purple',
      },
    },
  ],
};
