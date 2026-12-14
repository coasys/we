/**
 * Mine: everything you have put in, kept and hold.
 *
 * A placeholder until the page is built: the route, its name and what will be on it.
 */
import { placeholderView } from './placeholder.ts';

export const mineView = placeholderView({
  segment: 'mine',
  name: 'Mine',
  description: 'Everything you have put in, kept and hold',
  icon: 'user-circle',
  plan: [
    'Your zomes, with where each stands (draft, offered, returned, in the tale).',
    'What you keep.',
    'The cards you hold.',
  ],
});
