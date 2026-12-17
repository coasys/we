/** The page as drawn, in words: what the renderer reads off the screen for the assistant. */
export interface PageReading {
  /** What is on it from top to bottom, a line of the page to a line. */
  outline: string;
  /** What is wrong with it, each a sentence. */
  problems: string[];
}
