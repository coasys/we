/**
 * Put something in: record a zome: voice, video, photo or words.
 *
 * A placeholder until the page is built: the route, its name and what will be on it.
 */
import { placeholderView } from './placeholder.ts';

export const recordView = placeholderView({
  segment: 'record',
  name: 'Put something in',
  description: 'Record a zome: voice, video, photo or words',
  icon: 'microphone',
  plan: [
    'The capture bar: hold to speak, lock, slide to cancel; tap to film; type to send.',
    'The Ask switch among its leading controls, with the ask’s terms.',
    'With ?kind= the drawer’s choice is already made.',
  ],
});
