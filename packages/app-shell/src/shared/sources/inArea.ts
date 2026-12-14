/**
 * Whether a place is inside an area: the `places` catalog's `inArea`, for a list beside a map that
 * keeps to what the map is showing (its `onView` area, kept in local state).
 */

const finite = (value: unknown): number | undefined => {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
};

export function inArea(options: { latitude?: unknown; longitude?: unknown; area?: unknown }): boolean {
  const latitude = finite(options?.latitude);
  const longitude = finite(options?.longitude);
  if (latitude === undefined || longitude === undefined || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return false;
  }
  const area = options.area;
  if (!area || typeof area !== 'object') return false;
  const { west, south, east, north } = area as Record<string, unknown>;
  const [w, s, e, n] = [finite(west), finite(south), finite(east), finite(north)];
  if (w === undefined || s === undefined || e === undefined || n === undefined || s > n) return false;
  if (latitude < s || latitude > n) return false;
  // East less than west: the area crosses the antimeridian, and is the two stretches either side of it.
  return w <= e ? longitude >= w && longitude <= e : longitude >= w || longitude <= e;
}
