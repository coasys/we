/**
 * How it works' name, as an expression: the app in use's word for it where it has one (Coasys calls
 * it Social DNA), else the host's.
 */
export const HOW_NAME = "(appearance.brand.words.how ?? 'How it works')";

/** A record type, as a sentence names one: the app in use's word ("shape") where it has one. */
export const RECORD_TYPE_WORD = "(appearance.brand.words.recordType ?? 'record type')";

/** Record types, as a heading names them: the app in use's word ("Shapes") where it has one. */
export const RECORD_TYPES_WORD = "(appearance.brand.words.recordTypes ?? 'Record types')";
