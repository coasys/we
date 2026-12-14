import type { SchemaProp } from '@we/schema-shared';

/**
 * The address parameter naming where the inspected card was opened from. Its own module because the
 * inspector and the workflow rows both write it, and the inspector imports the workflows.
 */
export const CARD_ON_PARAM = 'cardOn';

/** The id a template gives the panel its inspector sits in. The Coasys space and the workshop both use it. */
export const INSPECTOR_PANEL = 'inspector';

/**
 * Open a record in this panel — by writing the address, which is also what the canvas follows.
 *
 * The parameters rather than a `$setLocal`, because a panel is not inside the route's tree and
 * cannot reach the canvas's locals — the reason the selection travels in the address at all. And
 * writing them is the whole of it: the canvas binds `focus` to the same parameter, so it selects the
 * record and brings it into view, or clears its selection when the record lives somewhere else.
 *
 * Type before id. The panel's query is keyed on both, and each write re-asks it; the order only
 * decides which half-changed pair is asked about for the instant between them, and neither answers.
 *
 * `from` is written to `CARD_ON_PARAM`. Every way in writes it, so what one way said is not left to be
 * read after another, even back to the same record.
 *
 * And the inspector's panel is opened, since it starts closed: a row that names a record and leaves
 * its panel shut shows nothing. A template without a panel of that id ignores it.
 *
 * Here rather than in the inspector, which imports the workflows whose rows open records through it.
 */
export function openRecord(id: string, type: SchemaProp, from: SchemaProp = ''): SchemaProp[] {
  return [
    { $invoke: 'navigation.setParam', args: ['cardType', type] },
    { $invoke: 'navigation.setParam', args: ['card', { $: id }] },
    { $invoke: 'navigation.setParam', args: [CARD_ON_PARAM, from] },
    { $invoke: 'viewState.openTemplatePanel', args: [INSPECTOR_PANEL] },
  ];
}
