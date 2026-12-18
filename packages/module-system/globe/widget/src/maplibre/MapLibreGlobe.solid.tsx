/**
 * The light globe: MapLibre on its globe projection, drawing the same layers as `CesiumGlobe` from the
 * same props.
 *
 * For phones and lighter builds. It draws the earth and the data on it: imagery, markers, lines,
 * shaded and raised shapes. It does not draw the space around the earth (no skybox, stars or planets),
 * and lines lie flat on the ground rather than arcing — a template's layers that need either are
 * absent here, said once, rather than broken. Which globe a person gets is the host's decision, from
 * the globe module's `engine` setting; no template names an engine.
 *
 * Imported from `@we/globe-widget/maplibre`, an entry of its own, so a MapLibre build never loads
 * Cesium.
 *
 * It also draws the street map, `base: 'streets'`, whichever engine is set: a vector street style,
 * flat on MapLibre's Mercator projection, north up. See `streets.ts`.
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import { ClockLink, EventBus, FrameLink, LayerSet, normaliseArea } from '@we/globe-core';
import type { MapLibreRendererContext } from '@we/globe-protocol';
import { type LayerSpecification, Map as MapLibreMap, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import maplibreWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from 'solid-js';

import type {} from '../cesium-env';
import type { CesiumGlobeProps, ImageryChoice } from '../CesiumGlobe.types';
import { followClock } from '../clock';
import { followView, viewEventOf } from '../view';
import { ZoomControl } from '../ZoomControl.solid';
import { baseSource, detailSources, registerImageryProtocols } from './imagery';
import { STREETS_PAPER, streetsStyle } from './streets';

// MapLibre finds its worker beside its own file, which a bundle moves; this is the copy Vite built.
setWorkerUrl(maplibreWorker);

/** The same props as `CesiumGlobe`: a template places either the same way, and never chooses. */
export type MapLibreGlobeProps = CesiumGlobeProps;

/** The space behind the earth: plain dark, where Cesium draws stars. */
const SPACE = '#000005';

function initialStyle(): StyleSpecification {
  const base = baseSource();
  const layers: LayerSpecification[] = [{ id: 'space', type: 'background', paint: { 'background-color': SPACE } }];
  if (base) layers.push({ id: 'imagery-base', type: 'raster', source: 'imagery-base' });
  return {
    version: 8,
    projection: { type: 'globe' },
    sources: base ? { 'imagery-base': base } : {},
    layers,
    // A thin atmosphere at the limb, as Cesium draws one; fully faded once close to the ground.
    sky: { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0] },
  };
}

export function MapLibreGlobe(props: MapLibreGlobeProps) {
  let containerRef: HTMLDivElement | undefined;
  /** What the earth is drawn as, read once: the host draws a new globe when it changes. */
  // eslint-disable-next-line solid/reactivity -- read once, as documented on `base`
  const streets = props.base === 'streets';
  let map: MapLibreMap | undefined;
  let planet: LayerSet<MapLibreRendererContext> | undefined;
  let background: LayerSet<MapLibreRendererContext> | undefined;
  let resizeObserver: ResizeObserver | undefined;
  const [ready, setReady] = createSignal(false);
  /** The clock the layers follow, from the `clock` prop. See `../clock.ts`. */
  const clock = new ClockLink();
  // eslint-disable-next-line solid/reactivity -- followClock reads the accessor inside its own effect
  followClock(props, clock, ready);
  /** Where the layers' data is, for `fit`. See `../view.ts`. */
  const frame = new FrameLink();
  // eslint-disable-next-line solid/reactivity -- followView reads the props inside its own effects
  followView(props, frame, ready, {
    look: (target, fly) => {
      if (!map) return;
      if ('west' in target) {
        // MapLibre reads an area across the antimeridian as one whose east is past 180.
        const east = target.east < target.west ? target.east + 360 : target.east;
        map.fitBounds(
          [
            [target.west, target.south],
            [east, target.north],
          ],
          { padding: 48, animate: fly, duration: fly ? 1500 : 0 },
        );
      } else {
        const to = { center: [target.longitude, target.latitude] as [number, number], zoom: target.zoom };
        if (fly) map.flyTo({ ...to, duration: 1500 });
        else map.jumpTo(to);
      }
    },
  });

  let disposed = false;
  onMount(() => {
    if (!containerRef) return;
    registerImageryProtocols();
    const container = containerRef;
    // The street map's style is fetched before the map is made, so one that cannot be reached is
    // swapped for the fallback rather than leaving a map that never loads.
    const style = streets ? streetsStyle(props.streetsStyle) : Promise.resolve(initialStyle());
    void style.then((chosen) => {
      if (disposed) return;
      create(container, chosen);
    });
  });

  function create(container: HTMLDivElement, style: StyleSpecification) {
    map = new MapLibreMap({
      container,
      style,
      center: [0, 20],
      zoom: streets ? 1 : 1.4,
      attributionControl: { compact: true },
      // A globe is turned, not rotated about its axis like a road map; a street map is read north up.
      dragRotate: false,
      pitchWithRotate: false,
      ...(streets ? { maxPitch: 0, touchPitch: false } : {}),
    });
    if (streets) map.touchZoomRotate.disableRotation();
    // A tile that cannot be fetched (offline, or past what a source serves) shows the one beneath; it
    // is not worth a console line each.
    map.on('error', (event) => {
      const message = String((event.error as Error | undefined)?.message ?? '');
      if (!/tile|fetch|Failed to load|answered|glyph|sprite/i.test(message)) console.error('[globe]', event.error);
    });
    resizeObserver = new ResizeObserver(() => map?.resize());
    resizeObserver.observe(container);

    const loaded = map;
    const report = () => {
      const handler = props.onView;
      if (!handler) return;
      const bounds = loaded.getBounds();
      const centre = loaded.getCenter();
      handler(
        viewEventOf(
          normaliseArea(bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()),
          { longitude: ((((centre.lng + 180) % 360) + 360) % 360) - 180, latitude: centre.lat },
          loaded.getZoom(),
        ),
      );
    };
    map.on('moveend', report);
    // eslint-disable-next-line solid/reactivity -- a callback, reading the props when the map calls it
    map.on('load', () => {
      const events = new EventBus();
      const layers = () =>
        new LayerSet<MapLibreRendererContext>({
          engine: 'maplibre',
          kinds: () => props.layerKinds,
          context: (shared) => ({ ...shared, map: loaded }),
          events,
          clock,
          frame,
        });
      planet = layers();
      background = layers();
      setReady(true);
      report();
    });
  }

  /** Compared by content, as on Cesium: the host rebuilds the choice whenever settings re-emit. */
  const suppliedImagery = createMemo<ImageryChoice | undefined>(() => props.imagery, undefined, {
    equals: (a, b) => a?.provider === b?.provider && a?.key === b?.key,
  });
  const [refusedKey, setRefusedKey] = createSignal<string>();
  const imageryChoice = createMemo<ImageryChoice | undefined>(
    () => {
      const choice = suppliedImagery();
      return choice && choice.key !== refusedKey() ? choice : undefined;
    },
    undefined,
    { equals: (a, b) => a?.provider === b?.provider && a?.key === b?.key },
  );

  /** Bumped when the network comes back, so imagery that failed offline is asked for again. */
  const [onlineEpoch, setOnlineEpoch] = createSignal(0);
  const onOnline = () => {
    setRefusedKey(undefined);
    setOnlineEpoch((n) => n + 1);
  };
  window.addEventListener('online', onOnline);
  onCleanup(() => window.removeEventListener('online', onOnline));

  /** The imagery sources above the base that this globe added, replaced as a whole. */
  let detail: string[] = [];
  let generation = 0;
  createEffect(() => {
    onlineEpoch();
    const choice = imageryChoice();
    // A street map is its style; imagery is the globe's.
    if (streets || !ready() || !map) return;
    const current = ++generation;
    const target = map;
    void detailSources(choice, () => setRefusedKey(choice?.key)).then((sources) => {
      if (current !== generation || target !== map) return;
      // Beneath every layer a template added: directly above the base.
      const beneath = target
        .getStyle()
        .layers.find((layer) => !layer.id.startsWith('imagery-') && layer.id !== 'space')?.id;
      const previous = detail;
      detail = [];
      for (const { id, source, minzoom } of sources) {
        const name = `${id}:${current}`;
        target.addSource(name, source);
        target.addLayer(
          { id: name, type: 'raster', source: name, ...(minzoom !== undefined ? { minzoom } : {}) },
          beneath,
        );
        detail.push(name);
      }
      // The old imagery goes once the new is in place; Natural Earth II stays beneath throughout.
      for (const name of previous) {
        if (target.getLayer(name)) target.removeLayer(name);
        if (target.getSource(name)) target.removeSource(name);
      }
    });
  });

  createEffect(() => {
    if (!ready()) return;
    background?.sync(props.backgroundLayers);
  });
  createEffect(() => {
    if (!ready()) return;
    planet?.sync(props.planetLayers);
  });

  onCleanup(() => {
    disposed = true;
    planet?.dispose();
    background?.dispose();
    resizeObserver?.disconnect();
    map?.remove();
    map = undefined;
  });

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        'min-width': '200px',
        'min-height': '200px',
      }}
    >
      <div
        ref={containerRef}
        style={{
          position: 'absolute',
          inset: '0',
          // role-audit: palette — space behind the earth, the same in every theme, as Cesium's is; and
          // the street style's own paper, which no theme repaints.
          background: streets ? STREETS_PAPER : SPACE,
        }}
      />
      <Show when={props.controls?.zoom}>
        <ZoomControl zoomIn={() => map?.zoomIn()} zoomOut={() => map?.zoomOut()} />
      </Show>
    </div>
  );
}
