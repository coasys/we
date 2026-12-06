import weFamily from '../../../../../docs/spec/family.json';
import coasysFamily from './coasysSpecFamily.json';
import type { SpecFamily } from './specMap.ts';

/**
 * The spec families the map draws, each from its own `family.json`, in the order they stand left to
 * right. A family is one set of specs that refer to each other by id; the map joins them where one
 * names another's spec as something it overlaps.
 */
export const SPEC_FAMILIES: SpecFamily[] = [
  {
    id: 'we',
    label: 'WE data and interface specs',
    href: 'https://github.com/coasys/we/blob/dev/docs/spec/',
    ...weFamily,
  },
  {
    id: 'coasys',
    label: 'Coasys agent specs',
    href: 'https://github.com/coasys/specs/blob/main/spec/',
    ...coasysFamily,
  },
];
