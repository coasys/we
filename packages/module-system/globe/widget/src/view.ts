/**
 * Where a globe looks, from its `view` and `fit` props. Shared by both engines' globes, which only
 * say how their camera moves.
 *
 * `view` is where it opens, and where it goes whenever the template changes it. `fit` frames what the
 * layers draw once they have said where it is, and only then: a globe that went on reframing as rows
 * arrived would pull the earth away from someone turning it. Turning `fit` off and on frames again.
 *
 * `view` is compared by content, as `clock` is: a template's expressions hand the globe a new object
 * whenever anything they read changes, and each one would otherwise move the camera back.
 */
import { atLeast, type FrameLink } from '@we/globe-core';
import type { GeoBounds } from '@we/globe-protocol';
import { createEffect, createMemo, onCleanup } from 'solid-js';

import type { GlobeView } from './CesiumGlobe.types';

/** How far in a `view` with no `zoom` opens: about a city. */
export const DEFAULT_VIEW_ZOOM = 10;

/** The least a fitted area spans each way, in degrees (about a kilometre): one point frames as a neighbourhood. */
export const FIT_MIN_DEGREES = 0.01;

/** How long the layers have, after the last one said where its data is, before the globe frames them. */
export const FIT_SETTLE_MS = 250;

/**
 * How high above the ground a camera sees what a web map shows at `zoom`, in metres — for the 3D
 * engine, which places a camera rather than a zoom. Fitted at the opening view: zoom 1.4 is the
 * whole earth from twenty thousand kilometres.
 */
export const altitudeForZoom = (zoom: number) => 20_000_000 * 2 ** (1.4 - zoom);

/** The zoom a camera this high above the ground sees, the inverse of {@link altitudeForZoom}. */
export const zoomForAltitude = (metres: number) => 1.4 - Math.log2(Math.max(1, metres) / 20_000_000);

const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

/**
 * What `onView` is handed, from what an engine measured: rounded to about a metre, so a view that has
 * not really moved compares equal and a template's state is not written for nothing.
 */
export function viewEventOf(area: GeoBounds, centre: { longitude: number; latitude: number }, zoom: number) {
  return {
    west: round(area.west, 5),
    south: round(area.south, 5),
    east: round(area.east, 5),
    north: round(area.north, 5),
    longitude: round(centre.longitude, 5),
    latitude: round(centre.latitude, 5),
    zoom: round(zoom, 2),
  };
}

/** What a globe is asked to look at: a point and how close, or an area to fill the view with. */
export type LookAt = { longitude: number; latitude: number; zoom: number } | GeoBounds;

/** An engine's camera, as far as these props need it. `fly` animates; otherwise it is placed there. */
export interface GlobeCamera {
  look(target: LookAt, fly: boolean): void;
}

const isArea = (view: GlobeView): view is GeoBounds => 'west' in view;

function targetOf(view: GlobeView): LookAt | null {
  if (isArea(view)) {
    const { west, south, east, north } = view;
    return [west, south, east, north].every(Number.isFinite) ? { west, south, east, north } : null;
  }
  const { longitude, latitude } = view;
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
  return { longitude, latitude, zoom: Number.isFinite(view.zoom) ? Number(view.zoom) : DEFAULT_VIEW_ZOOM };
}

export function followView(
  props: { view?: GlobeView; fit?: boolean },
  frame: FrameLink,
  ready: () => boolean,
  camera: GlobeCamera,
): void {
  const view = createMemo(() => props.view, undefined, {
    equals: (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null),
  });

  // The first view is placed, as the globe opens; a later one is flown to.
  let opened = false;
  createEffect(() => {
    const chosen = view();
    if (!ready()) return;
    const target = chosen ? targetOf(chosen) : null;
    if (target) camera.look(target, opened);
    opened = true;
  });

  createEffect(() => {
    if (!props.fit || !ready()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let framed = false;
    const settle = () => {
      if (framed) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const area = frame.covered();
        if (!area) return;
        framed = true;
        camera.look(atLeast(area, FIT_MIN_DEGREES), true);
      }, FIT_SETTLE_MS);
    };
    const unsubscribe = frame.subscribe(settle);
    if (frame.covered()) settle();
    onCleanup(() => {
      unsubscribe();
      clearTimeout(timer);
    });
  });
  onCleanup(() => frame.dispose());
}
