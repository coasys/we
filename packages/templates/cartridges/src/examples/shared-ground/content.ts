/**
 * What Shared Ground is made of: the declaration's text as WE's own records, and one kind of its own.
 *
 * | What | As |
 * |---|---|
 * | The introduction, the preface, each principle, the references, the declaration, an About story | a `CollectionBlock` of that `kind`: `title`, `description` (the lede, summary or promise), `textContent` (the body, paragraphs split by a blank line, `*em*` and links allowed) |
 * | A principle's order, and so its drawing | when it was written: the page lists them oldest first, and the n-th is drawn in the n-th pattern |
 * | What a signatory does | a `Topic`, so the space's own topics are the choices |
 * | A signature | a `Signature`, this example's one kind: who signed, as they want to be shown |
 *
 * A signature is not a `Involvement` on the declaration, though "I am signed up to this" is close to
 * what one means: an involvement says who and in what part, and a signature also carries the answers
 * a signatory gave — how they are shown, for whom they sign, where and what they do.
 */
import type { FixtureAgent, FixtureRecord } from '@we/template-fixtures';

import { shape } from '../../cartridge.ts';

/** The drawing behind each principle, in order. A sixth principle starts the list again. */
export const PATTERNS = ['network', 'mend', 'play', 'filings', 'cycles'] as const;

export const signatureShape = shape('Signature', {
  icon: 'signature',
  description: 'Somebody signing the declaration, shown as they chose.',
  title: 'name',
  summary: 'location',
  properties: {
    name: { type: 'string', required: true },
    /** On the public list of signatories, or counted only. */
    listed: { type: 'boolean', default: false },
    signingAs: { type: 'string', options: ['person', 'group'], default: 'person' },
    group: { type: 'string' },
    location: { type: 'string' },
  },
  relations: { interests: { target: 'Topic', cardinality: 'many' } },
});

export const agents: FixtureAgent[] = [
  { did: 'did:sg:noor', firstName: 'Noor', lastName: 'Haddad', handle: 'noor', bio: 'Hosts a reading circle.' },
  { did: 'did:sg:tomas', firstName: 'Tomás', lastName: 'Reyes', handle: 'tomas', bio: 'Keeps a mesh network up.' },
  { did: 'did:sg:ada', firstName: 'Ada', lastName: 'Lindgren', handle: 'ada' },
  { did: 'did:sg:kwame', firstName: 'Kwame', lastName: 'Asante', handle: 'kwame' },
  { did: 'did:sg:mei', firstName: 'Mei', lastName: 'Tanaka', handle: 'mei' },
  { did: 'did:sg:ruth', firstName: 'Ruth', lastName: 'Okafor', handle: 'ruth' },
  { did: 'did:sg:iris', firstName: 'Iris', lastName: 'Moreau', handle: 'iris' },
];

const at = (minute: number) => `2026-11-01T09:${String(minute).padStart(2, '0')}`;

const text = (id: string, kind: string, minute: number, fields: Record<string, string>): FixtureRecord => ({
  entity: 'CollectionBlock',
  id: `sg-${id}`,
  fields: { kind, mode: 'document', ...fields },
  author: 'did:sg:noor',
  createdAt: at(minute),
});

const principles: Array<[id: string, title: string, summary: string, body: string]> = [
  [
    'space-by-space',
    'Grow space by space',
    'A web of spaces spreads the way trust does: one invitation at a time.',
    'Webs that last are built from many small spaces rather than one big platform. A reading group grows when a member starts a second one, a project when a visitor brings a friend. When every space knows a few others, the whole can lose a host, a server or a founder and keep going.',
  ],
  [
    'tend-what-we-hold',
    'Tend what we hold',
    'Links rot and people drift away. The pattern can outlast all of them.',
    'A shared folder loses its owner, a channel loses its moderator, a server loses its last volunteer. What keeps a space alive is not any one part but the habit of care: copies kept, know-how written down, a little time set aside. Care needs resources, and planning for repair is part of the work, not an afterthought.',
  ],
  [
    'leave-room-to-play',
    'Leave room to play',
    'The tools we love tend to start as experiments nobody asked for.',
    'A shared map began as a sketch in a chat. A favourite layout began as one person rearranging a page. When there is room to try, break and try again without asking permission, a community keeps finding better ways to be together. Keep the edges loose enough to play, and connected enough that what works can spread.',
  ],
  [
    'decide-where-it-is-felt',
    'Decide where it is felt',
    'The people inside a space notice first when something is wrong.',
    'A thread turns sour long before a report says so. A newcomer gets lost before anyone measures it. Rules made far away miss these signals and learn slowly. Let the wider web agree on shared ground, like formats, safeguards and ways to leave, and let each space make the calls it is best placed to make.',
  ],
  [
    'let-spaces-end-well',
    'Let spaces end well',
    'Spaces open, settle, wind down and begin again. That is health, not failure.',
    'Every space has a season. Rules harden, roles set like concrete, and a group that cannot let go of anything stops being able to take anything new on. Archiving well, handing over and carrying what mattered into the next space keeps a web from collapsing all at once. Small endings make room for the next beginning.',
  ],
];

const stories: Array<[id: string, title: string, sub: string, body: string]> = [
  [
    'already',
    'The web is already full of commons.',
    'Look at what gets answered and kept.',
    'Before any platform, there was the mailing list that answered a stranger, the wiki a few hundred people kept tidy, the forum where a hobby wrote its own manual. Most of what makes the web worth having was made in common already. It just rarely gets counted.',
  ],
  [
    'breaks',
    'Where sharing breaks down.',
    'Burnout, enclosure, forgetting.',
    'Commons fail in familiar ways. One moderator carries everything until they cannot. A platform offers to host and quietly takes the relationships with it. A group forgets why it started and keeps meeting anyway. None of these are mysteries, and all of them can be designed against.',
  ],
  [
    'tending',
    'Tending it together.',
    'Small rules, shared tools, good endings.',
    'The five principles are a starting point for doing this on purpose: keep spaces many and small, budget for care, leave room to play, decide where it is felt, and let spaces end well. Signing is a way of saying you will try.',
  ],
];

/** What signatories do: the space's topics, coloured as the signatory list draws them. */
const interests: Array<[id: string, name: string, color: string]> = [
  ['hosting', 'Hosting a space', '#7da267'],
  ['building', 'Building tools', '#9b89bd'],
  ['care', 'Moderation & care', '#c38f9e'],
  ['teaching', 'Teaching & writing', '#d09969'],
  ['funding', 'Funding & policy', '#78a7b4'],
  ['research', 'Research', '#b9aa64'],
];

/**
 * Each topic is given to one signatory only. The preview's in-memory store keeps a to-many relation
 * as a key on the target, so a topic shared by two signatures would show under the last one alone.
 */
const signatures: Array<
  [by: string, name: string, listed: boolean, signingAs: string, group: string, location: string, topics: string[]]
> = [
  ['did:sg:noor', 'Noor Haddad', true, 'person', '', 'Leeds', ['hosting', 'teaching']],
  ['did:sg:tomas', 'Valle Mesh', true, 'group', 'Valle Mesh', 'Oaxaca', ['building']],
  ['did:sg:ada', 'Ada Lindgren', true, 'person', '', 'Malmö', ['research']],
  ['did:sg:kwame', 'Kwame Asante', false, 'person', '', 'Kumasi', []],
  ['did:sg:mei', 'Hillside Readers', true, 'group', 'Hillside Readers', 'Sapporo', ['care']],
  ['did:sg:ruth', 'Ruth Okafor', true, 'person', '', 'Lagos', ['funding']],
  ['did:sg:iris', 'Iris Moreau', false, 'person', '', '', []],
];

export const records: FixtureRecord[] = [
  text('introduction', 'introduction', 0, {
    title: 'Keep the web in common',
    description:
      'The best of the web was never a product. A forum that answered a stranger, a wiki kept by a few hundred people, a group chat that found a spare room in an hour. Each one got better as more people joined in.\n\n*But* most of where we gather now belongs to someone far away, who decides what we see, what we keep and what we lose when they change course. When a platform holds the room, a community can build something together and still not own a word of it.',
    textContent:
      'The spaces worth having grow from small acts of care: hosting, answering, tidying, welcoming. They leave room to try things and learn from each other, and they last when the people in them can shape how they change.\n\nThis declaration gathers five principles for a web made of spaces people hold in common. They are not a rulebook. They give us common footing while leaving every group free to find its own way.',
  }),
  text('preface', 'preface', 1, {
    title: 'Five principles for a shared web of spaces',
    textContent:
      'A note before we begin. These principles are a first draft, written by people who keep spaces rather than by experts. Shared spaces get noisy, get misused and sometimes fall quiet. That is not a reason to stop sharing them. It is a reason to keep checking in, to repair, and to share the work of keeping them.',
  }),
  ...principles.map(([id, title, description, textContent], index) =>
    text(id, 'principle', 2 + index, { title, description, textContent }),
  ),
  text('references', 'references', 10, {
    title: 'References',
    textContent:
      'These principles borrow from [Elinor Ostrom’s design principles for the commons](https://en.wikipedia.org/wiki/Elinor_Ostrom), and [the long practice of mutual aid](https://en.wikipedia.org/wiki/Mutual_aid_(organization_theory)).',
  }),
  text('declaration', 'declaration', 11, {
    title: 'Keep the web in common.',
    description:
      'We will not always manage all five, but we will not knowingly work against any of them in what we build, host or fund. Where we can, we will tend the web with others, so it grows sturdier for everyone.',
    textContent:
      'We see the web as a living commons. It grows when it is tended and thins out when it is neglected, like a hedge or a river bank.\n\nAll of us shape it: the people who host, answer, build, fund and simply turn up. We can see the gap between the web we want and the web we have, and we accept our share of the work of closing it.\n\nWe hold that a healthy web, like any living system, makes room for many kinds of space. It grows space by space, tends what it holds, leaves room to play, decides where it is felt and lets its spaces end well. These five principles guide how we look after what we share.',
  }),
  ...stories.map(([id, title, description, textContent], index) =>
    text(`story-${id}`, 'story', 20 + index, { title, description, textContent }),
  ),
  ...interests.map(([id, name, color]) => ({
    entity: 'Topic',
    id: `sg-topic-${id}`,
    fields: { name, color },
    author: 'did:sg:noor',
    createdAt: at(30),
  })),
  ...signatures.map(([by, name, listed, signingAs, group, location, topics], index) => ({
    entity: 'Signature',
    id: `sg-signature-${index + 1}`,
    fields: { name, listed, signingAs, group, location },
    relations: { interests: topics.map((topic) => `sg-topic-${topic}`) },
    author: by,
    createdAt: at(40 + index),
  })),
];
