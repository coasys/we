/**
 * What a card says on the Core canvas: its subject class, its name, and (drawn under it by the host, from the
 * flow the record is in) where it has got to. Nothing else is listed on the card: a topic's summary
 * and clarity, an action item's owner and due date are in the card's panel, which reads the record.
 *
 * A card lists the fields its model's `display.fields` names, so the Core design's models name only
 * the one that is the card's title. Applied to the record types the canvas draws; the model, its
 * properties and what is extracted into it are Coasys's own, unchanged.
 */
const TITLE_FIELD: Record<string, string> = { DiscussionTopic: 'title', Question: 'text', ActionItem: 'title' };

/** The entity `display` with only the card's title listed, for the subject classes this canvas draws; anything else as it was. */
export function cardDisplay(name: string, display: object | undefined): object | undefined {
  const title = TITLE_FIELD[name];
  return title ? { ...(display ?? {}), fields: [title] } : display;
}
