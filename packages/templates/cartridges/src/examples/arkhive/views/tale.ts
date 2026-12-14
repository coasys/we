/**
 * Tale: the whole tale: where and when everything happened.
 *
 * A placeholder until the page is built: the route, its name and what will be on it.
 */
import { placeholderView } from './placeholder.ts';

export const taleView = placeholderView({
  segment: 'tale',
  name: 'Tale',
  description: 'The whole tale: where and when everything happened',
  icon: 'map-trifold',
  plan: [
    'The tale’s name at display size, its span and how many zomes are in it.',
    'A segmented control: Time and place | Years (Years opens the tables of piles).',
    'The map of zomes with places, clustered, with "Only what’s on the map".',
    'The timeline under it: Decade / Year / Spin / Day, Now, zoom; sand for time lived, a blue now line.',
  ],
});
