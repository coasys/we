/**
 * Framework components the host lends to bundled modules that contribute them.
 *
 * The globe module contributes `CesiumGlobe`, the graph module `GraphView` and the vis module
 * `VisChart`, and none of them may import Solid — a module package importing a framework is the second-runtime hazard the whole
 * contract is arranged to avoid. So the host holds the Solid half, hands it to each module's
 * `createModule(host)`, and the module hands it back as a contribution the registry records. That
 * round trip is what makes `moduleRegistry.components()` the truth about which module a component
 * came from, which is what `requiredBy` and the settings screen depend on.
 *
 * Fetched when something first renders them, rather than before anything renders at all: each
 * carries a dependency far larger than the app around it. This is code-splitting inside one build —
 * Rollup still gives every chunk the same `solid-js`, so the single-instance guarantee holds.
 */
import {
  deviceHints,
  engineChoiceFrom,
  imageryChoiceFrom,
  ionTokenFrom,
  resolveEngine,
  streetsStyleFrom,
} from '@we/module-globe';
import { createMemo, Show } from 'solid-js';

import { appClocks } from '../../../shared/clocks';
import { moduleRegistry } from '../../../shared/registries/moduleRegistry';
import { onDemand } from './onDemand';

/**
 * The globe, drawn by whichever engine the globe module's `engine` setting resolves to on this device:
 * Cesium, the full 3D globe, or MapLibre, the light one. Templates name `CesiumGlobe` and never an
 * engine; the name predates the second engine and is kept so no template, stored or shipped, changes.
 *
 * Each engine is its own chunk, with its own layer registry, so a device on MapLibre never downloads
 * Cesium. The imagery choice and its key are filled in here from the module's settings, after the
 * template's own props so a template cannot supply them: see `CesiumGlobeProps.imagery`. So are the
 * app's clocks, which a template's `clock: "<name>"` resolves against, so the globe follows the same
 * clock `clockStore` plays.
 */
const globeSettings = () => moduleRegistry.settingsOf('globe');

const CesiumEngine = onDemand(async () => {
  const [{ CesiumGlobe }, { layerKinds }] = await Promise.all([
    import('@we/globe-widget'),
    import('@we/module-globe/layers'),
  ]);
  return {
    default: (props: Record<string, unknown>) => (
      <CesiumGlobe
        {...props}
        layerKinds={layerKinds}
        clocks={appClocks()}
        imagery={imageryChoiceFrom(globeSettings())}
        ionAccessToken={ionTokenFrom(globeSettings())}
      />
    ),
  };
});

const MapLibreEngine = onDemand(async () => {
  const [{ MapLibreGlobe }, { maplibreLayerKinds }] = await Promise.all([
    import('@we/globe-widget/maplibre'),
    import('@we/module-globe/layers-maplibre'),
  ]);
  return {
    default: (props: Record<string, unknown>) => (
      <MapLibreGlobe
        {...props}
        layerKinds={maplibreLayerKinds}
        clocks={appClocks()}
        imagery={imageryChoiceFrom(globeSettings())}
        streetsStyle={streetsStyleFrom(globeSettings())}
      />
    ),
  };
});

/**
 * A street map, `base: "streets"`, is always MapLibre's, whatever the setting: Cesium has no street
 * style to draw. And the globe reads `base` once, so a change of base draws a new one — keyed here on
 * the base, as the engine is keyed on the setting.
 */
export function GlobeOnDemand(props: Record<string, unknown>) {
  // The device does not change under a mounted globe; the setting can, and switches the engine.
  const device = deviceHints();
  const streets = createMemo(() => props.base === 'streets');
  const engine = createMemo(() => resolveEngine(engineChoiceFrom(globeSettings()), device, props.base));
  /** Changes when the globe must be drawn anew: the engine, or the base within MapLibre. */
  const drawing = createMemo(() => `${engine()}:${streets() ? 'streets' : 'earth'}`);
  return (
    <Show when={drawing()} keyed>
      {(key) => (key.startsWith('maplibre') ? <MapLibreEngine {...props} /> : <CesiumEngine {...props} />)}
    </Show>
  );
}

/** The graph engine, its expanders, layouts and d3-force — loaded when a template first draws one. */
export const GraphViewOnDemand = onDemand(() => import('../components/GraphHost'));

/**
 * The chart, loaded when a template first draws one. The app's clocks are filled in here, as they
 * are for the globe, so a spec's `time.clock` names the same clock a scrubber or a globe follows.
 */
const VisChartEngine = onDemand(async () => {
  const { VisChart } = await import('@we/vis-solid');
  return { default: (props: Record<string, unknown>) => <VisChart {...props} clocks={appClocks()} /> };
});

export function VisChartOnDemand(props: Record<string, unknown>) {
  return <VisChartEngine {...props} />;
}

/** What `initializeIntegrations` hands each module factory. */
export const moduleHostComponents: Record<string, unknown> = {
  CesiumGlobe: GlobeOnDemand,
  GraphView: GraphViewOnDemand,
  VisChart: VisChartOnDemand,
};
