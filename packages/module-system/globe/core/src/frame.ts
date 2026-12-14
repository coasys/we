/**
 * Where a globe's data is, so the globe can frame it.
 *
 * The same shape as the clock's span: each layer says where what it draws lies, through
 * `context.frame`, and the globe takes the area that covers them all. A template that asks its globe
 * to `fit` then opens on the data — a street's tools, a country's events — without anybody having to
 * know where that is. A layer that goes takes its area with it.
 */
import type { GeoBounds, LayerFrame } from '@we/globe-protocol';

import { pointFeatures } from './features';
import type { LonLat } from './geo';
import type { PointsOptions } from './options';

/** A span of longitudes, west to east, `east` past 180 when it crosses the antimeridian. */
type Span = readonly [number, number];

// Left as given when already in range, so a longitude comes back exactly as it was written.
const wrap = (lon: number) => (lon >= -180 && lon < 180 ? lon : ((((lon + 180) % 360) + 360) % 360) - 180);

/**
 * The narrowest run of longitudes covering every span, found as the complement of the widest gap
 * between them. So points either side of the Pacific make one narrow area across the antimeridian,
 * not one wrapped the long way round the earth.
 */
function coverLongitudes(spans: readonly Span[]): Span | null {
  if (!spans.length) return null;
  const sorted = spans
    .map(([west, east]) => {
      const w = wrap(west);
      let length = east - west;
      if (length < 0) length += 360;
      return [w, w + Math.min(length, 360)] as Span;
    })
    .sort((a, b) => a[0] - b[0]);
  if (sorted.some(([w, e]) => e - w >= 360)) return [-180, 180];
  // Merge overlapping runs, then the widest gap — including the one from the last run round to the first.
  const merged: [number, number][] = [];
  for (const [w, e] of sorted) {
    const last = merged[merged.length - 1];
    if (last && w <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([w, e]);
  }
  let gapAfter = merged.length - 1;
  let widest = merged[0][0] + 360 - merged[merged.length - 1][1];
  for (let i = 0; i < merged.length - 1; i++) {
    const gap = merged[i + 1][0] - merged[i][1];
    if (gap > widest) {
      widest = gap;
      gapAfter = i;
    }
  }
  if (widest <= 0) return [-180, 180];
  const start = merged[(gapAfter + 1) % merged.length][0];
  const end = merged[gapAfter][1];
  return [start, end < start ? end + 360 : end];
}

function fromSpans(longitudes: readonly Span[], south: number, north: number): GeoBounds | null {
  const span = coverLongitudes(longitudes);
  if (!span) return null;
  // Written back as the protocol has it: `east` below `west` when the area crosses the antimeridian.
  return { west: span[0], south, east: span[1] > 180 ? span[1] - 360 : span[1], north };
}

/** The area covering `positions`, or `null` when there are none. */
export function boundsOf(positions: readonly LonLat[]): GeoBounds | null {
  if (!positions.length) return null;
  let south = Infinity;
  let north = -Infinity;
  for (const [, lat] of positions) {
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return fromSpans(
    positions.map(([lon]) => [lon, lon] as Span),
    south,
    north,
  );
}

/** The area covering every one of `areas`, or `null` when there are none. */
export function unionOf(areas: readonly GeoBounds[]): GeoBounds | null {
  if (!areas.length) return null;
  return fromSpans(
    areas.map((a) => [a.west, a.east < a.west ? a.east + 360 : a.east] as Span),
    Math.min(...areas.map((a) => a.south)),
    Math.max(...areas.map((a) => a.north)),
  );
}

/**
 * `area`, grown to at least `minDegrees` across each way, so one point (or a row of houses) frames as
 * a neighbourhood rather than a zoom into a single roof.
 */
export function atLeast(area: GeoBounds, minDegrees: number): GeoBounds {
  const east = area.east < area.west ? area.east + 360 : area.east;
  const growLon = Math.max(0, minDegrees - (east - area.west)) / 2;
  const growLat = Math.max(0, minDegrees - (area.north - area.south)) / 2;
  return {
    west: area.west - growLon < -180 ? area.west - growLon + 360 : area.west - growLon,
    east: east + growLon > 180 ? east + growLon - 360 : east + growLon,
    south: Math.max(-85, area.south - growLat),
    north: Math.min(85, area.north + growLat),
  };
}

/** The globe's side of every layer's area: what each has said, and the area covering them all. */
export class FrameLink {
  private readonly areas = new Map<string, GeoBounds>();
  private readonly listeners = new Set<() => void>();

  /** The area covering what every layer draws, or `null` while none has said. */
  covered(): GeoBounds | null {
    return unionOf([...this.areas.values()]);
  }

  /** Hear each change of {@link covered}. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** One layer's way of saying where its data is, keyed by the layer's own key. */
  forLayer(layer: string): LayerFrame {
    return {
      extent: (area) => {
        if (area === null) {
          if (!this.areas.delete(layer)) return;
        } else this.areas.set(layer, area);
        for (const listener of [...this.listeners]) listener();
      },
    };
  }

  dispose(): void {
    this.areas.clear();
    this.listeners.clear();
  }
}

/** For a layer set nobody gave a frame: what a layer says is heard by no one. */
export const NO_FRAME: LayerFrame = { extent: () => {} };

/**
 * A points layer's area, said again whenever its rows or the fields it reads them by change. Every
 * row with a place counts, not only those the clock shows now, so a globe that fits frames the data
 * as a whole rather than whichever moment it opened on.
 */
export function followFrame(context: { frame: LayerFrame }): (options: PointsOptions) => void {
  let said: { data: unknown; latitude?: string; longitude?: string } | null = null;
  return (options) => {
    if (
      said &&
      said.data === options.data &&
      said.latitude === options.latitude &&
      said.longitude === options.longitude
    )
      return;
    said = { data: options.data, latitude: options.latitude, longitude: options.longitude };
    context.frame.extent(boundsOf(pointFeatures(options).map((feature) => feature.position)));
  };
}
