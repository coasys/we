/**
 * Today: today’s hand, and what is waiting for you.
 *
 * A placeholder until the page is built: the route, its name and what will be on it.
 */
import { placeholderView } from './placeholder.ts';

export const todayView = placeholderView({
  segment: 'today',
  name: 'Today',
  description: 'Today’s hand, and what is waiting for you',
  icon: 'sun-horizon',
  plan: [
    'Today’s hand of zomes as a deck, to go through one at a time.',
    'Waiting: answers to your zomes, and asks you have not answered.',
    'Open asks in the tale, with their terms.',
  ],
});
