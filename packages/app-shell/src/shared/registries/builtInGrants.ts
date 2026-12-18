/**
 * The deployment's recorded consent for WE's own built-in templates and sections: what each holds
 * beyond the space tier, by its id.
 *
 * Consent is how anything comes to hold more than the space tier: a person agrees at an app's
 * install (`bundles/consent.ts`), and the groups beyond the space tier are all the person's — their
 * spaces, their account, their library — so only the person, or a deployment shipping work it wrote
 * and reviewed, can agree to them. A space cannot agree on its members' behalf (see
 * `docs/spec/template/authorship.md`, "What a space can agree to"). This is the deployment's half,
 * recorded as data in the same shape: the Cards and Globe sections mark which of the spaces they list
 * the person has joined, and the Default template's home page lists the person's spaces.
 *
 * By id, and only for the built-in itself: a built-in is never edited in place, an installed template
 * or section cannot take a built-in's id, and a copy of one is a new id that holds nothing here. A copy
 * that needs the list asks for it as an app does, at install, where the person is told.
 */
import type { CapabilityGroup } from './templateSurface';

/** Consent recorded for one piece of work: who agreed, to which groups beyond the space tier. */
export interface RecordedConsent {
  kind: 'template' | 'view';
  id: string;
  groups: readonly CapabilityGroup[];
  /** The deployment, for work it ships; a person's own consent is kept on their install record. */
  by: 'deployment';
}

export const BUILT_IN_CONSENT: readonly RecordedConsent[] = [
  { kind: 'view', id: 'cards', groups: ['spaces'], by: 'deployment' },
  { kind: 'view', id: 'globe', groups: ['spaces'], by: 'deployment' },
  { kind: 'template', id: 'default', groups: ['spaces'], by: 'deployment' },
];

const consented = (kind: RecordedConsent['kind'], id: string): readonly CapabilityGroup[] =>
  BUILT_IN_CONSENT.find((consent) => consent.kind === kind && consent.id === id)?.groups ?? [];

/** The groups a built-in section holds beyond the space tier — none for anything else. */
export const builtInViewGrants = (id: string): readonly CapabilityGroup[] => consented('view', id);

/** The groups a built-in template holds beyond the space tier — none for anything else. */
export const builtInTemplateGrants = (id: string): readonly CapabilityGroup[] => consented('template', id);

/** Every group any built-in holds beyond the space tier: what the bag they are drawn with grants. */
export const BUILT_IN_EXTRA_GROUPS: readonly CapabilityGroup[] = [
  ...new Set(BUILT_IN_CONSENT.flatMap((consent) => consent.groups)),
];
