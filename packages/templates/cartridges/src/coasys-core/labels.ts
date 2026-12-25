import { kindLabel } from '@we/template-kit';

/** What the Core design calls each kind on a card and in a list: the short word, where the class name is long. */
export const LABELS: Record<string, string> = { DiscussionTopic: 'Topic', ActionItem: 'Action item' };

/**
 * A kind's name in the Core app: the label the space's own record type declares (a community's rename
 * in the DNA panel), else the Core word for it, else the kit's answer (the class name, `Note` for a
 * note). The record catalogue gives a type that declares no label its class name as the label, so a
 * label equal to the class name is no declaration.
 *
 * The Core words also travel as display hints on this bundle's copy of Coasys's record types
 * (`index.ts`), but a space Coasys set up keeps the `coasys` bundle's copy of the same types, which
 * declares no label. So the app asks for its own word itself, and a space's declared label still wins.
 */
export function coreKindLabel(kind: string): string {
  const words = Object.entries(LABELS)
    .map(([name, label]) => `${kind} == '${name}' ? '${label}' : `)
    .join('');
  const declared = `recordTypes.displays[${kind}].label`;
  return `(${declared} && ${declared} != ${kind} ? ${kindLabel(kind)} : ${words}${kindLabel(kind)})`;
}
