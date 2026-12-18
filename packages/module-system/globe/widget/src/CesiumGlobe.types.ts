/**
 * Props for the globe widget itself.
 *
 * The **layer protocol** — what a layer implements — lives in `../protocol`, because writing a layer
 * and placing the globe are separate jobs done by different people, increasingly including
 * third-party authors. Re-exported below so existing imports keep working.
 */
export type * from '@we/globe-protocol';

import type { ClockRegistry, ClockSettings } from '@we/clock';
import type { GeoBounds, LayerConfig, LayerKinds } from '@we/globe-protocol';

/**
 * A clock for a globe to follow, written out. `id` names one of the app's clocks, shared with
 * `clockStore` and anything else of that name; without one, the globe keeps a clock of its own.
 * The rest are the clock's settings, applied when the prop changes — so the template's are a
 * starting point a scrubber can then change.
 */
export interface GlobeClockOptions extends ClockSettings {
  id?: string;
  /** Start playing as soon as the globe has its data. */
  autoplay?: boolean;
}

/**
 * Where a globe looks: a point and how close — `zoom` as a web map counts it, 0 the whole earth, 10 a
 * city, 16 a street; absent, 10 — or an area to fill the view with, in degrees.
 */
export type GlobeView = { longitude: number; latitude: number; zoom?: number } | GeoBounds;

/**
 * What a globe is showing, handed to `onView` as it moves: the area in view, in degrees, and the
 * centre and zoom it is seen from, counted as `GlobeView.zoom` counts them. `east` is less than `west`
 * when the view crosses the antimeridian. Pass the area to `inArea` to keep only the rows in view.
 */
export interface GlobeViewEvent extends GeoBounds {
  longitude: number;
  latitude: number;
  zoom: number;
}

/**
 * What the earth is drawn as. `earth` is the globe, from space down to the ground. `streets` is a flat
 * street map, the kind a person reads to find a place: roads, names, parks, no curvature.
 */
export type GlobeBase = 'earth' | 'streets';

/** Controls drawn over the globe. */
export interface GlobeControls {
  /** Buttons to zoom in and out, for a mouse with no wheel and a person who has not found pinching. */
  zoom?: boolean;
}

/** A commercial imagery provider and the key to reach it. See `imagery.ts`. */
export interface ImageryChoice {
  provider: 'ion' | 'esri' | 'mapbox';
  key: string;
}

/**
 * @ai 3D globe widget using CesiumJS with a modular layer system.
 * Layers are named by kind in two lists (planet surface + background).
 * Registered in the app's component registry, which injects `layerKinds`, so templates place it as
 * `CesiumGlobe` without supplying that prop themselves.
 */
export interface CesiumGlobeProps {
  /**
   * The commercial imagery to draw instead of NASA's, with its key. Absent draws NASA's. Injected by
   * the host from the globe module's `imagery` setting and the key setting for that provider, never
   * written in a template: a key in a schema is a credential handed to everyone who reads it.
   */
  imagery?: ImageryChoice;
  /**
   * A Cesium ion access token, whichever imagery is drawn. Admits layers that declare
   * `requiresIonAccount`. Injected by the host from the globe module's `ionAccessToken` setting.
   */
  ionAccessToken?: string;
  /** Planet surface layer configurations (locations, outlines, hexagons, etc.) */
  planetLayers?: LayerConfig[];
  /** Background/space layer configurations (skybox, stars, etc.) */
  backgroundLayers?: LayerConfig[];
  /** The kinds `factory` resolves against, by id. Injected by the host. */
  layerKinds: LayerKinds;
  /**
   * The clock the layers follow: a name (`"events"`), or {@link GlobeClockOptions}. A data layer with
   * a `time` field then draws only the rows up to the clock's moment. Absent: no clock, every row.
   */
  clock?: string | GlobeClockOptions;
  /** The app's clocks, which a name resolves against. Injected by the host. */
  clocks?: ClockRegistry;
  /**
   * Where the globe opens: `{ longitude, latitude, zoom }`, or an area `{ west, south, east, north }`.
   * Changed later, the globe flies there. Absent: the whole earth.
   */
  view?: GlobeView;
  /**
   * Frame the data the layers draw once it has arrived — the street whose tools are on it, the
   * country its events are in. Once: turning the globe afterwards is left alone.
   */
  fit?: boolean;
  /**
   * What the earth is drawn as: `earth`, the globe (the default), or `streets`, a flat street map. A
   * street map is always drawn by MapLibre, whichever engine is set, since Cesium has no street style;
   * it is flat, north up, and cannot be tilted or turned. Read once: the host draws a new globe when
   * it changes.
   */
  base?: GlobeBase;
  /**
   * The street map's style, a MapLibre style URL. Injected by the host from the globe module's
   * `streetsStyle` setting. Unreachable, the street map is drawn from the imagery the globe always
   * has, so it is never blank.
   */
  streetsStyle?: string;
  /** Controls drawn over the globe. Absent: none, as before. */
  controls?: GlobeControls;
  /**
   * Runs whenever the globe stops moving, and once when it opens, with what is in view — for a list
   * beside the map that keeps to the area shown. See {@link GlobeViewEvent}.
   */
  onView?: (view: GlobeViewEvent) => void;
}
