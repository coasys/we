/**
 * The street map's style, from the module's `streetsStyle` setting.
 *
 * A setting rather than a template prop for the reason imagery is one: the style decides which server
 * every viewer's browser asks for tiles, which is the deployment's or the person's call, not a
 * template author's. Pure, so the module's definition stays cheap to import.
 */

/** OpenFreeMap's Positron: OpenStreetMap data, quiet colours, no account or key. */
export const DEFAULT_STREETS_STYLE = 'https://tiles.openfreemap.org/styles/positron';

/**
 * The style URL to draw a street map with, or undefined to draw the fallback. A setting never set
 * resolves to its default; one set empty means "none", and so does anything that is not an http(s) URL.
 */
export function streetsStyleFrom(settings: Record<string, unknown>): string | undefined {
  const value = settings.streetsStyle === undefined ? DEFAULT_STREETS_STYLE : settings.streetsStyle;
  if (typeof value !== 'string') return undefined;
  const url = value.trim();
  return /^https?:\/\//i.test(url) ? url : undefined;
}
