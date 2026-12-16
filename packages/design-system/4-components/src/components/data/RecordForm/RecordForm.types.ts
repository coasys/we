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
  /** Run once the record is made, with `event` its id. */
  onSaved?: (id: string) => void;
  /** Run when the form is closed without saving, after the discard question if anything was typed. */
  onCancel?: () => void;
}
