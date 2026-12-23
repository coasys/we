/**
 * The sample content the mockups draw: one group's brain, the holarchy around it, and a call.
 *
 * Plain data, so a screen reads from here and two screens cannot disagree about who said what.
 * The kinds are the shipping conversation DNA's (`../coasys/conversation.ts`): Topic
 * (DiscussionTopic), Question and Action item (ActionItem).
 */

export type Kind = 'topic' | 'question' | 'action';

export const KIND_LABEL: Record<Kind, string> = { topic: 'Topic', question: 'Question', action: 'Action item' };

export interface BrainCard {
  id: string;
  kind: Kind;
  title: string;
  /** Where it stands in its kind's flow, when the kind has one. */
  state?: string;
  /** Not kept yet: a suggestion from the call. */
  suggested?: boolean;
}

/**
 * About twelve cards and one suggestion, in the three kinds. There is no position here: where a card
 * sits comes from the links (`brain-layout.ts`, made by `layout-brain.ts`).
 */
export const BRAIN: BrainCard[] = [
  { id: 'schedule', kind: 'topic', title: 'Pilot schedule', state: 'Resonant' },
  { id: 'venue', kind: 'topic', title: 'Pilot venue', state: 'Discussing' },
  { id: 'guests', kind: 'topic', title: 'Who joins', state: 'Raised' },
  { id: 'feedback', kind: 'topic', title: 'How we hear back', state: 'Parked' },
  { id: 'length', kind: 'question', title: 'How long is each session?' },
  { id: 'who-books', kind: 'question', title: 'Who books the room?' },
  { id: 'interp', kind: 'question', title: 'Do we need an interpreter?' },
  { id: 'brief', kind: 'action', title: 'Write the pilot brief', state: 'Done' },
  { id: 'invites', kind: 'action', title: 'Send the invites', state: 'Committed' },
  { id: 'room', kind: 'action', title: 'Book the workshop room', state: 'Identified' },
  { id: 'guestlist', kind: 'action', title: 'Ask Riverside for the guest list', state: 'Identified' },
  { id: 'tags', kind: 'action', title: 'Print the name tags', state: 'Identified' },
  { id: 'annex', kind: 'question', title: 'Is the annex free on 14 October?', suggested: true },
];

/**
 * Which cards are linked. Two topics share items (`invites` joins Pilot schedule and Who joins;
 * `length` joins schedule and venue), so the clusters touch through them.
 */
export const BRAIN_LINES: Array<{ from: string; to: string; kind: 'leads' | 'inside' }> = [
  { from: 'venue', to: 'who-books', kind: 'leads' },
  { from: 'venue', to: 'room', kind: 'leads' },
  { from: 'schedule', to: 'length', kind: 'leads' },
  { from: 'venue', to: 'length', kind: 'leads' },
  { from: 'schedule', to: 'invites', kind: 'leads' },
  { from: 'guests', to: 'invites', kind: 'leads' },
  { from: 'guests', to: 'interp', kind: 'leads' },
  { from: 'guests', to: 'guestlist', kind: 'leads' },
  { from: 'feedback', to: 'guests', kind: 'leads' },
  { from: 'brief', to: 'schedule', kind: 'leads' },
  { from: 'invites', to: 'tags', kind: 'leads' },
  { from: 'venue', to: 'annex', kind: 'leads' },
];

/** The space inside October pilot, a node on its canvas. */
export const SPACE_INSIDE = { id: 'workshop-team', title: 'Workshop team', topic: 'venue' };

export interface Space {
  id: string;
  title: string;
  /** Centre of its orb, in window pixels on the holarchy screen. */
  x: number;
  y: number;
  /** The spaces it is inside. A space can be inside several: this is a holarchy, not a tree. */
  parents?: string[];
  current?: boolean;
  members: number;
  /** Initials of a few of its members, shown on the orb's ring. */
  faces: string[];
  /** A call is running in it. */
  live?: boolean;
  preview: 'coasys' | 'riverside' | 'october' | 'garden' | 'workshop';
}

/**
 * Orb centres, in window pixels: the holarchy as the screen draws it. Laid out like a force layout,
 * not in tiers; October pilot, the space you were in, sits near the middle.
 */
export const HOLARCHY: Space[] = [
  { id: 'coasys', title: 'Coasys', x: 270, y: 215, members: 240, faces: ['AN', 'KE', 'MO'], preview: 'coasys' },
  {
    id: 'holochain',
    title: 'Holochain community',
    x: 640,
    y: 150,
    parents: ['coasys'],
    members: 120,
    faces: ['TO', 'EL'],
    preview: 'garden',
  },
  {
    id: 'melbourne',
    title: 'Melbourne makers',
    x: 1010,
    y: 205,
    members: 60,
    faces: ['SA', 'DE', 'JO'],
    preview: 'coasys',
  },
  { id: 'regen', title: 'Regen network', x: 1290, y: 360, members: 80, faces: ['MI', 'AB'], preview: 'workshop' },
  {
    id: 'riverside',
    title: 'Riverside community',
    x: 680,
    y: 395,
    parents: ['coasys', 'melbourne'],
    members: 36,
    faces: ['AN', 'NI', 'SO'],
    live: true,
    preview: 'riverside',
  },
  {
    id: 'october',
    title: 'October pilot',
    x: 560,
    y: 650,
    parents: ['riverside'],
    current: true,
    members: 9,
    faces: ['JO', 'AN', 'NI'],
    preview: 'october',
  },
  {
    id: 'garden',
    title: 'Garden group',
    x: 1040,
    y: 560,
    parents: ['riverside', 'regen'],
    members: 12,
    faces: ['LI', 'RA'],
    preview: 'garden',
  },
  {
    id: 'workshop',
    title: 'Workshop team',
    x: 250,
    y: 770,
    parents: ['october'],
    members: 5,
    faces: ['NI', 'JO'],
    preview: 'workshop',
  },
];

/** Spaces that are joined to each other, neither inside the other. */
export const HOLARCHY_JOINS: Array<[string, string]> = [
  ['melbourne', 'regen'],
  ['holochain', 'melbourne'],
];

export const PEOPLE = [
  { name: 'Ana', initials: 'AN' },
  { name: 'Josh', initials: 'JO' },
  { name: 'Nico', initials: 'NI' },
] as const;

export const TRANSCRIPT: Array<{ who: string; at: string; text: string }> = [
  { who: 'Ana', at: '12:00', text: 'Morning both. Today is the October pilot: venue, dates and who we invite.' },
  { who: 'Nico', at: '12:01', text: 'The Riverside annex holds twelve and has whiteboards on two walls.' },
  { who: 'Ana', at: '12:02', text: 'Great. But who books the room? Last time nobody did and we lost the slot.' },
  { who: 'Josh', at: '12:03', text: 'I can ask them, but I would rather someone from Riverside does it.' },
  { who: 'Nico', at: '12:04', text: 'Then let us start with the dates. Three weeks, a check-in every Thursday.' },
  { who: 'Ana', at: '12:05', text: 'Fine by me. Josh, can you send the invites once the dates are set?' },
  { who: 'Josh', at: '12:05', text: 'Yes, I will send them by Friday.' },
  { who: 'Nico', at: '12:06', text: 'Ten seats then: six from Riverside and four of us.' },
];

export const SUGGESTIONS: Array<{
  kind: Kind;
  title: string;
  from: string;
  at: string;
  detail?: string;
}> = [
  { kind: 'question', title: 'Who books the room?', from: 'Ana', at: '12:02' },
  { kind: 'action', title: 'Send the invites', from: 'Josh', at: '12:05', detail: 'Owner: Josh' },
  { kind: 'topic', title: 'Pilot schedule', from: 'Nico', at: '12:04', detail: 'Three weeks, check-in every Thursday' },
];
