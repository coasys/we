/**
 * A zome: one zome: its card, its words, its answers and what happened around the same time.
 *
 * A placeholder until the page is built: the route, its name and what will be on it.
 */
import { placeholderView } from './placeholder.ts';

export const zomeView = placeholderView({
  segment: 'zome',
  name: 'A zome',
  description: 'One zome: its card, its words, its answers and what happened around the same time',
  icon: 'dot-outline',
  plan: [
    'The card on the left (sticky), the words on the right: when, title, maker, standing.',
    'What’s said, where, edits, who keeps it, who it is open to.',
    'The answer bar floating at the bottom.',
    'Around the same time: six small cards and an end sentence.',
  ],
});
