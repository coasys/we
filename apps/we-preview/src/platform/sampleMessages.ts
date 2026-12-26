/**
 * Messages for the preview: conversations waiting when the app opens, and people who answer.
 *
 * Every letter is handed in as its sender would send it, through the in-memory letter network, so the
 * app's own rules apply to all of it: requests from strangers, who may edit or delete what, reactions.
 * Lines this person "sent" arrive as letters from themselves, as they would from another of their own
 * devices. Nothing here is in the real app.
 */
import { directKey, MESSAGE_LETTERS } from '@we/app-shell/shared';
import type { createInMemoryLetterNetwork } from '@we/backend-inmemory';
import type { Letter } from '@we/backend-shared';

type LetterNetwork = ReturnType<typeof createInMemoryLetterNetwork>;

interface Head {
  key: string;
  members: string[];
  title: string;
}

/** People who share no space with this agent and write first: what requests look like. */
export const STRANGERS = [
  { did: 'did:preview:stranger', firstName: 'Marta', lastName: 'Quill', handle: 'marta', bio: '' },
  { did: 'did:preview:stranger-theo', firstName: 'Theo', lastName: 'Park', handle: 'theo', bio: '' },
  { did: 'did:preview:stranger-ines', firstName: 'Ines', lastName: 'Duarte', handle: 'ines', bio: '' },
];

/** What each person says back, in turn; anybody not named here uses `ANYONE`. */
const ANSWERS: Record<string, string[]> = {
  first: [
    'Sounds good to me.',
    'Ha, fair enough.',
    'I’ll bring the spare gloves.',
    'Can you check with Bo about the van?',
    'Perfect, see you then 👋',
  ],
  second: ['Yep.', 'On it.', 'Not sure, let me look.', 'That works.'],
  stranger: ['Thanks for getting back to me!', 'Great, I’ll come along.', 'Is there anything I should bring?'],
};
const ANYONE = ['Got it.', 'Sounds good.', 'Ok, thanks!', 'Let me think about that.'];
const EMOJI = ['👍', '❤️', '😂', '🎉'];

/**
 * Seed the letters waiting for `me`. `people` are the fixture's agents, who share the space; the
 * first two have the busiest conversations. Older conversations are handed in first, so the newest
 * ends up on top of the list.
 */
export function seedSampleMessages(letters: LetterNetwork, me: string, people: string[]): void {
  const [first, second, third, fourth] = people;
  let clock = 0;
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const direct = (other: string): Head => ({ key: directKey(me, other), members: [me, other], title: '' });

  const line = (from: string, head: Head, text: string, ago: number): string => {
    const key = `seed-${++clock}`;
    const at = minutesAgo(ago);
    letters.deliver(from, me, { kind: MESSAGE_LETTERS.line, at, body: { conversation: head, key, text, sentAt: at } });
    return key;
  };
  const react = (from: string, head: Head, key: string, emoji: string) =>
    letters.deliver(from, me, { kind: MESSAGE_LETTERS.react, body: { conversation: head, key, emoji, on: true } });
  const edit = (from: string, head: Head, key: string, text: string, ago: number) =>
    letters.deliver(from, me, {
      kind: MESSAGE_LETTERS.edit,
      body: { conversation: head, key, text, editedAt: minutesAgo(ago) },
    });
  const remove = (from: string, head: Head, key: string) =>
    letters.deliver(from, me, { kind: MESSAGE_LETTERS.remove, body: { conversation: head, key } });

  if (fourth) {
    const c = direct(fourth);
    line(fourth, c, 'Found the old minutes from 2019 if you still want them.', 60 * 24 * 6);
    line(fourth, c, 'They’re in the archive box under the stairs.', 60 * 24 * 6 - 2);
  }

  if (third) {
    const c = direct(third);
    line(third, c, 'Did the survey of the north beds ever get finished?', 60 * 24 * 2);
    line(me, c, 'Half of it. I’ll do the rest at the weekend.', 60 * 24 * 2 - 30);
  }

  if (first && second && third) {
    const crew: Head = {
      key: `group:work-day-${me}`,
      members: [me, first, second, third],
      title: 'Work day crew',
    };
    line(first, crew, 'Morning all! Plan for Saturday: start at 9, beds first, then the shed roof.', 60 * 5);
    line(second, crew, 'I can bring the van for the green waste.', 60 * 5 - 10);
    const mine = line(me, crew, 'I’ll do tea and biscuits ☕', 60 * 5 - 12);
    react(first, crew, mine, '❤️');
    react(second, crew, mine, '❤️');
    line(third, crew, 'Running a bit late, there by 10.', 60 * 4);
  }

  if (second) {
    const c = direct(second);
    const mine = line(me, c, 'How did the meeting with the council go?', 200);
    line(
      second,
      c,
      'Long story. They’re happy for us to keep the plot for another five years, but they want a ' +
        'written plan for the pond, a named contact for the compost bays, and somebody to walk the ' +
        'boundary with their officer before the end of March. I said we’d sort it at the next ' +
        'meeting. Honestly it went better than I expected, but it’s a fair bit of paperwork and I ' +
        'could do with a hand drafting the pond plan if you’ve got an evening free.',
      150,
    );
    react(second, c, mine, '👍');
  }

  // Begun yesterday, so the conversation has a day of its own above today's.
  if (first) {
    const c = direct(first);
    line(first, c, 'Are you coming to the work day on Saturday?', 60 * 26);
    line(first, c, 'We could use another pair of hands on the beds.', 60 * 26 - 2);
    const yes = line(me, c, 'Yes! What time?', 60 * 26 - 5);
    line(first, c, 'From 9, but come whenever.', 84);
    const wrong = line(first, c, 'Bring the big fork if you still have it', 83);
    edit(first, c, wrong, 'Bring the big fork and the wheelbarrow if you still have them', 82);
    const oops = line(first, c, 'Sorry, wrong chat', 80);
    remove(first, c, oops);
    const mine = line(me, c, 'I do. I’ll bring both.', 70);
    react(first, c, mine, '🎉');
    react(first, c, yes, '👍');
    line(me, c, 'Is Bo bringing the van?', 40);
    line(first, c, 'Think so, Bo said yes on the crew chat.', 35);
    line(first, c, 'Also: there’s talk of a seed swap in March, are you in?', 12);
    line(first, c, 'No rush to answer!', 11);
  }

  // Strangers last, newest first in the requests group.
  const [marta, theo, ines] = STRANGERS;
  line(ines.did, direct(ines.did), 'Hello, a friend gave me your name about the allotment waiting list.', 60 * 26);
  line(theo.did, direct(theo.did), 'Hi, are you the person organising the tool library?', 60 * 3);
  line(marta.did, direct(marta.did), 'Hi! I saw your post about the seed swap. Is it open to anyone?', 30);
}

/**
 * Have each of `people` answer what `me` writes to them: a reply a moment later, and now and then a
 * reaction to the line first. In a group, one of the others answers each line, so a line is not
 * answered once per member.
 */
export function answerAs(letters: LetterNetwork, me: string, people: string[], strangers: string[]): void {
  const said = new Map<string, number>();
  const answersFor = (did: string) =>
    did === people[0]
      ? ANSWERS.first
      : did === people[1]
        ? ANSWERS.second
        : strangers.includes(did)
          ? ANSWERS.stranger
          : ANYONE;

  for (const did of [...people, ...strangers]) {
    letters
      .port(() => did)
      .subscribe((letter: Letter) => {
        if (letter.from !== me || letter.kind !== MESSAGE_LETTERS.line) return;
        const body = letter.body as { conversation: Head; key: string };
        const head = body.conversation;
        const others = head.members.filter((m) => m !== me);
        // The one of the others who answers this line, the same whichever of them hears it.
        const turn = [...body.key].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % others.length;
        if (others[turn] !== did) return;

        const lines = answersFor(did);
        const n = said.get(did) ?? 0;
        said.set(did, n + 1);
        if (Math.random() < 0.35) {
          setTimeout(
            () =>
              letters.deliver(did, me, {
                kind: MESSAGE_LETTERS.react,
                body: { conversation: head, key: body.key, emoji: EMOJI[n % EMOJI.length], on: true },
              }),
            700,
          );
        }
        setTimeout(
          () => {
            const at = new Date().toISOString();
            letters.deliver(did, me, {
              kind: MESSAGE_LETTERS.line,
              at,
              body: { conversation: head, key: `answer-${did}-${n}`, text: lines[n % lines.length], sentAt: at },
            });
          },
          1500 + Math.random() * 1500,
        );
      });
  }
}
