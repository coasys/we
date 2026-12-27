/**
 * The name of the app in use, as an expression: the app's own where it brings a brand, the host's
 * otherwise (`appearance.brand`).
 *
 * For a sentence that names the app — "Not a WE space", "Browse … for your Coasys spaces" — so the
 * name is never written as a literal a white-labelled deployment would have to find and change.
 * Interpolate it: `` `Not a ${BRAND_NAME} space` `` built with `expr`, or `{ $: BRAND_NAME }` alone.
 */
export const BRAND_NAME = 'appearance.brand.name';

/*
  The host's words an app may name for itself (`appearance.brand.words`), each as an expression that
  falls back to the host's own. A word is stored as a sentence would start with it ("Shape"), except
  `recordType`, which is stored as it reads mid-sentence ("New shape type"); `lower(...)` one for the
  middle of a sentence.
*/

/** How it works' name: the app's word for it where it has one (Coasys calls it Social DNA). */
export const HOW_NAME = "(appearance.brand.words.how ?? 'How it works')";

/** A record, as a sentence starts with one: "Record name". Coasys says "Shape". */
export const RECORD_WORD = "(appearance.brand.words.record ?? 'Record')";

/** Records, as a heading names them: "Records". Coasys says "Shapes". */
export const RECORDS_WORD = "(appearance.brand.words.records ?? 'Records')";

/** A record type, as a sentence names one: "New record type". Coasys says "shape type". */
export const RECORD_TYPE_WORD = "(appearance.brand.words.recordType ?? 'record type')";

/** Record types, as a heading names them: "Record types". Coasys says "Shape types". */
export const RECORD_TYPES_WORD = "(appearance.brand.words.recordTypes ?? 'Record types')";
