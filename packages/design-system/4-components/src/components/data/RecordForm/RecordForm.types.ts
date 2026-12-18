/** The two records a connection is drawn between, with what each is called. */
export interface RecordFormLink {
  source: string;
  sourceType: string;
  target: string;
  targetType: string;
  /** What the two ends are called, for the form's heading and the connection's key. */
  sourceTitle: string;
  targetTitle: string;
}

export interface RecordFormProps {
  /**
   * The kind of record to make, by entity name. Empty: the first kind the space makes with a form,
   * with a picker of the others above the fields.
   */
  entity?: string;
  /** Change this record, by its id, instead of making one. The form opens as it stands, and saves what differs. */
  record?: string;
  /** The fields to draw, by name and in this order. Default: all the kind has. */
  fields?: string[];
  /**
   * What the form opens holding, by field: a value, or for a link the id of the record it points at.
   * Given for a field that is not drawn, it is saved all the same: `{ lesson: lesson.id }` on a page
   * about one lesson, with `fields` leaving `lesson` out. Not used with `record`, which opens as it stands.
   */
  values?: { [field: string]: unknown };
  /** The form's heading. Default: "New recipe", or "Edit recipe" for a record being changed. */
  title?: string;
  /** What the button that saves says. Default: "Create", or "Save" for a record being changed. */
  saveLabel?: string;
  /** The canvas the record is made on. */
  canvas?: string;
  /** Where on the canvas it is placed, `{ x, y }`. Without one it waits, unplaced, in the tray. */
  at?: { x: number; y: number };
  /** Make a connection between these two records instead of a record. */
  link?: RecordFormLink;
  /** The collection it is made in. Default: the space's own. */
  home?: string;
  /**
   * Whether a relation field offers making the record it points at, here, as well as picking one the
   * space already holds. Default true; false offers picking only.
   */
  nested?: boolean;
  /** Drawn as a modal, asking before what was typed is discarded. Default false: drawn in place. */
  modal?: boolean;
  /** Run once the record is made or changed, with `event` its id. */
  onSaved?: (id: string) => void;
  /** Run when the form is closed without saving, after the discard question if anything was typed. */
  onCancel?: () => void;
}
