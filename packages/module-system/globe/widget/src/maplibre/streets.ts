/**
 * The street map, `base: 'streets'`: a MapLibre vector style, drawn flat.
 *
 * The style comes from the globe module's `streetsStyle` setting, a URL — by default OpenFreeMap's
 * Positron, which needs no account or key. It is fetched before the map is made, so a style that cannot
 * be reached (offline, refused, not a style) is swapped for the fallback instead of leaving a map that
 * never loads: the Natural Earth imagery the app serves for the globe, on the same paper colour. Blurry
 * close in, since that imagery stops at country scale, but a map with the data on it rather than a
 * blank box.
 */
import type { StyleSpecification } from 'maplibre-gl';

import { baseSource } from './imagery';

/** The paper a street map is drawn on, the fallback's background and the container's. */
export const STREETS_PAPER = '#f2f2ef';

/** How long a style has to answer before the fallback is drawn instead. */
const STYLE_TIMEOUT_MS = 6000;

const isStyle = (value: unknown): value is StyleSpecification =>
  !!value &&
  typeof value === 'object' &&
  (value as { version?: unknown }).version === 8 &&
  Array.isArray((value as { layers?: unknown }).layers);

/** The street map drawn from what the app itself serves, for when the style cannot be had. */
export function fallbackStreetsStyle(): StyleSpecification {
  const base = baseSource();
  return {
    version: 8,
    projection: { type: 'mercator' },
    sources: base ? { 'imagery-base': base } : {},
    layers: [
      { id: 'paper', type: 'background', paint: { 'background-color': STREETS_PAPER } },
      ...(base
        ? [
            {
              id: 'imagery-base',
              type: 'raster' as const,
              source: 'imagery-base',
              paint: { 'raster-saturation': -0.6 },
            },
          ]
        : []),
    ],
  };
}

/** The style at `url`, flat; or the fallback when there is no URL or it does not answer with a style. */
export async function streetsStyle(url: string | undefined): Promise<StyleSpecification> {
  if (!url?.trim()) return fallbackStreetsStyle();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STYLE_TIMEOUT_MS);
  try {
    const response = await fetch(url.trim(), { signal: controller.signal });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    const style: unknown = await response.json();
    if (!isStyle(style)) throw new Error(`${url} is not a MapLibre style`);
    return { ...style, projection: { type: 'mercator' } };
  } catch (error) {
    console.warn('[globe] street style unavailable, drawing the fallback:', (error as Error).message);
    return fallbackStreetsStyle();
  } finally {
    clearTimeout(timer);
  }
}
