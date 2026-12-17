import { createContext, type JSX, useContext } from 'solid-js';

import type { RecordFormProps } from './RecordForm.types';

/**
 * How a host draws a record form. A form for any kind of record is worked out from the space's
 * declarations and saved through the template's own operations, so only the host rendering the
 * template can draw one: it provides this, and every `RecordForm` under it is drawn by it.
 */
export const RecordFormHostContext = createContext<(props: RecordFormProps) => JSX.Element>();

/**
 * A form for making one record of any kind, or changing one (`record`), drawn by the host from the kind's declaration.
 *
 * One node is the whole form: its fields in the kind's own order, the right control for each,
 * relations picked or made inline, a place pinned on a map, a picture chosen and cropped, a refusal
 * shown where it can be corrected. It saves as the template it sits in, through that template's
 * operations and grants, and the record is made when the person presses Create. What is typed is the
 * form's own until then: no store holds it, and leaving the page with something typed asks first.
 *
 * `fields` picks which of the kind's fields it asks for, and `values` fills some in beforehand, so a
 * form opened on a page already about something does not ask for it again.
 *
 * For a form laid out in some other way, a template holds the form itself in its local state with
 * the `records` catalog's functions.
 *
 */
export function RecordForm(props: RecordFormProps): JSX.Element {
  const draw = useContext(RecordFormHostContext);
  return draw ? draw(props) : null;
}
