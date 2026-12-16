/**
 * What a template may name inside a `CesiumGlobe`.
 *
 * The globe's layer protocol was always good, and a template author could still not use it: props say
 * `planetLayers` is a list, and nothing said which `factory` strings exist or what options each takes,
 * so an LLM could not write a globe from the reference. This catalogue is that list. `@we/ai-context`
 * reads it (`context: { type: 'plugins' }` in this package's `package.json`) into the generated
 * reference, and the validator checks every literal `factory` against it through `placements`.
 *
 * Pure data, so importing it costs nothing: the layers themselves, which pull Cesium, are in
 * `./layers`. Keep each entry in step with its layer's options interface in `@we/globe-layers`; the
 * test in `@we/app-shell` (`globeModule.test.ts`) checks the names and slots against the registry.
 */
import type { PluginCatalog, PluginEntry } from '@we/schema-shared';

/**
 * What every data kind takes to follow a clock. Written once and spread into each, so the four kinds
 * and the heatmap cannot come to describe the same option differently.
 */
const TIME_OPTIONS: NonNullable<PluginEntry['options']> = [
  {
    name: 'time',
    type: 'string',
    description:
      'Field path to each row\'s moment — a date, a date-time or milliseconds ("createdAt", "startDate"). On a globe with a clock, only rows up to the clock\'s moment are drawn, so playing it shows them arriving; a row with no readable moment is drawn throughout. A rule reads a row\'s age in days as "data.age".',
  },
  {
    name: 'window',
    type: 'string | number',
    description:
      'With time: only rows this recent are drawn — "7d", "12h", "30m", or milliseconds — so the layer shows what is happening at the moment rather than everything up to it.',
  },
  {
    name: 'fade',
    type: 'boolean',
    description: 'With window: rows fade out over the last quarter of the window rather than vanishing. Default true.',
  },
  {
    name: 'inView',
    type: 'boolean',
    description:
      "With time: draw only rows whose moment lies within the clock's range in view (viewState.clocks.<name>.viewFrom/viewTo, set with viewState.setView, zoomView or panView), so a timeline scrolled beside the globe scrolls it too. Cuts as well as the moment, not instead of it: window is relative and moves with the moment, the view is absolute and moves when somebody scrolls. With no view set, nothing changes. Default false.",
  },
];

export const GLOBE_LAYER_CATALOG: PluginCatalog = {
  component: 'CesiumGlobe',
  description:
    'Layers are listed in two props: planetLayers (drawn on the earth) and backgroundLayers (the space around it). ' +
    'Each entry is { factory, id?, enabled?, zIndex?, options? }: factory names the kind below; id is required ' +
    'when one kind appears twice, or the two collide and one is not drawn; enabled takes an expression, so a ' +
    "layer can follow a toggle; zIndex is a planet layer's stacking order, which each kind interprets. Options take expressions and handlers like any prop, so a layer can draw " +
    'what a $queries entry fetched: read it with { "$": "local.rows.map(…)" }. The imagery is the globe\'s own ' +
    'and is not a layer. A globe is drawn by one of two engines, which the deployment or the person chooses and ' +
    'a template never names: Cesium, the full 3D globe, or MapLibre, a lighter one for phones. Both draw every ' +
    'planet kind; only Cesium draws the background kinds. Read ' +
    'modules.globe.drawsSpace to leave the background kinds out of a menu where they would do nothing. ' +
    'A kind an engine does not draw is simply absent there, so place them as you would anyway. ' +
    'The data kinds (pointsLayer, pathsLayer, areasLayer, hexbinLayer) each take rows as `data`, field paths saying ' +
    'where in a row its geometry is (dotted for nested fields: "location.latitude"), and `style`: rules in the ' +
    "GraphView's dialect, [{ when?, style }], applied in order with later matches winning per property. A rule's " +
    '`when` reads a row\'s fields as "data.<field>"; a style value is a literal, { "from": "data.<field>" } to read ' +
    'it off the row, or { "metric": "field", "options": { "from": "<field>" }, "range": [min, max] } (a number) or ' +
    '"scale": { "from": colour, "to": colour } (a colour) to scale it across all ' +
    'the rows. Colours are roles or tokens ("accent", "warning-500") or CSS. For a heat, use ' +
    '{ "from": "success-500", "to": "danger-500" }, green to red, which reads the same way round in a light and a ' +
    'dark theme; the graph\'s named scales ("heat") fade from the page\'s own colour, which over satellite imagery ' +
    'reads as nothing to do with the earth. Start a height range above 0 so the least still shows. Pressing a feature calls onSelect. ' +
    'A globe can follow a clock, to play its data through time: give it clock: "<name>" (or { id, duration, loop, autoplay }), ' +
    'and give a data kind time: "<field>" naming each row\'s moment. Rows from after the clock\'s moment are not drawn, and ' +
    "the clock's range is worked out from the rows. The controls are ordinary nodes beside the globe reading " +
    'viewState.clocks.<name> — playing, progress (0–1), atIso for a we-timestamp, canPlay — and calling ' +
    'viewState.toggle and viewState.seekProgress. Until somebody plays or scrubs, the clock has no moment and every row is drawn. ' +
    'Statistics a style scales across the rows (a heat, a height) are relative to the rows drawn at that moment; give the ' +
    'metric min and max to hold its scale still while it plays. ' +
    'The globe itself takes base: "streets" for a flat street map (roads and names, north up, no tilt) instead of the ' +
    'globe — always drawn by MapLibre, from the street style the deployment or person sets; the same layers draw on it. ' +
    'controls: { zoom: true } puts zoom buttons on it. onView runs whenever it stops moving, and once as it opens, with ' +
    '{ west, south, east, north, longitude, latitude, zoom } — keep it in local state ({ "$setLocal": "view", "value": { "$": "event" } }) ' +
    "and filter a list beside the map with the places catalog's inArea: " +
    'rows.filter(r, local.view ? inArea({ latitude: r.location.latitude, longitude: r.location.longitude, area: local.view }) : true). ' +
    'view (where it opens; { longitude, latitude, zoom } or { west, south, east, north }) and fit (frame the data once it arrives) place the camera.',
  placements: [
    { prop: 'planetLayers', key: 'factory', categories: ['planet'] },
    { prop: 'backgroundLayers', key: 'factory', categories: ['background'] },
  ],
  plugins: [
    // ─── Planet ────────────────────────────────────────────────────────────────
    {
      id: 'pointsLayer',
      category: 'planet',
      description:
        'A marker per row: a dot, or a picture, with a label. For members, spaces, events, sightings — anything with a place. Thousands are fine; close together they can cluster into one marker with a count.',
      options: [
        { name: 'data', type: 'object[]', description: 'The rows. Rows without a place are left out.' },
        { name: 'latitude', type: 'string', description: 'Field path to the latitude. Default "latitude".' },
        { name: 'longitude', type: 'string', description: 'Field path to the longitude. Default "longitude".' },
        {
          name: 'id',
          type: 'string',
          description: 'Field naming each row, so an update restyles rather than redraws. Default "id".',
        },
        { name: 'label', type: 'string', description: 'Field shown beside each marker. Default "name"; "" for none.' },
        {
          name: 'labelMaxAltitude',
          type: 'number',
          description:
            'Labels show only while the camera is below this many metres — e.g. 2000000 to hide them from orbit.',
        },
        {
          name: 'style',
          type: 'rules',
          description:
            'Properties: size (pixels, default 12), color, opacity, borderColor (default white), borderWidth (default 2), image (a picture instead of a dot, usually { "from": "data.avatar" }), labelColor.',
        },
        {
          name: 'cluster',
          type: 'boolean | { radius?, color? }',
          description:
            'Draw markers within radius pixels (default 60) of each other as one, with a count; pressing one zooms in.',
        },
        ...TIME_OPTIONS,
        { name: 'onSelect', type: 'handler', description: 'Runs when a marker is pressed, with its row as event.' },
      ],
      example: `{ "factory": "pointsLayer", "id": "members", "options": { "data": { "$": "identity.memberDids.map(d, find(identity.profiles, { did: d })).filter(m, m && m.location)" }, "latitude": "location.latitude", "longitude": "location.longitude", "label": "name", "style": [{ "style": { "color": "accent", "image": { "from": "data.avatar" } } }, { "when": { "data.role": "admin" }, "style": { "borderColor": "warning-500" } }], "cluster": true, "onSelect": { "$setLocal": "selected", "value": { "$": "event" } } } }`,
    },
    {
      id: 'pathsLayer',
      category: 'planet',
      description:
        "A line per row: between two places, or along a list of them. Follows the earth's curve, and can arc — a share of its own length, so longer routes arc higher. For travel, routes between events, who replied to whom across the world.",
      options: [
        { name: 'data', type: 'object[]', description: 'The rows. Rows without both ends are left out.' },
        {
          name: 'from',
          type: '{ latitude, longitude }',
          description: 'Field paths to where each line starts. Default "from.latitude" / "from.longitude".',
        },
        {
          name: 'to',
          type: '{ latitude, longitude }',
          description: 'Field paths to where it ends. Default "to.latitude" / "to.longitude".',
        },
        {
          name: 'coordinates',
          type: 'string',
          description: 'Instead of from/to: a field holding the whole line as [longitude, latitude] pairs.',
        },
        { name: 'id', type: 'string', description: 'Field naming each row. Default "id".' },
        {
          name: 'style',
          type: 'rules',
          description:
            'Properties: width (pixels, default 2), color, opacity, dashed (true/false; an arc is drawn solid), arcHeight (0 flat … 0.5 tall, a share of the line\'s length; default 0; only a line between two places arcs). A rule can read a line\'s length in kilometres as "data.length".',
        },
        ...TIME_OPTIONS,
        { name: 'onSelect', type: 'handler', description: 'Runs when a line is pressed, with its row as event.' },
      ],
      example: `{ "factory": "pathsLayer", "id": "trips", "options": { "data": { "$": "local.trips" }, "from": { "latitude": "origin.latitude", "longitude": "origin.longitude" }, "to": { "latitude": "destination.latitude", "longitude": "destination.longitude" }, "style": [{ "style": { "color": "accent", "width": 2, "arcHeight": 0.2 } }, { "when": { "data.length": { "gt": 5000 } }, "style": { "color": "warning-500" } }] } }`,
    },
    {
      id: 'areasLayer',
      category: 'planet',
      description:
        'Filled shapes. Each row carries its own (GeoJSON), or a distance drawn as a circle around its place, or the rows name countries and are grouped into them: rows naming the same country become one shaded country, with how many rows (or the sum, mean, least or greatest of a field) as data.value — shaded green to red by it when no style is given. For choropleths: members per country, posts per country, a region somebody drew, how near a sighting was.',
      options: [
        { name: 'data', type: 'object[]', description: 'The rows.' },
        {
          name: 'area',
          type: '"countries"',
          description: 'Group the rows into the countries they name, rather than drawing their own shapes.',
        },
        {
          name: 'key',
          type: 'string',
          description: 'With area: the field naming a row\'s country. Default "country".',
        },
        {
          name: 'match',
          type: '"iso_a2" | "iso_a3" | "name"',
          description: 'With area: what key holds — "FR", "FRA" or "France". Default "iso_a2". Case does not matter.',
        },
        {
          name: 'aggregate',
          type: '"count" | "sum" | "mean" | "min" | "max"',
          description: 'With area: how a country\'s rows become data.value. Default "count".',
        },
        { name: 'value', type: 'string', description: 'With area: the field summed, averaged or compared.' },
        {
          name: 'geometry',
          type: 'string',
          description:
            'Without area: the field holding each row\'s shape as a GeoJSON Polygon or MultiPolygon. Default "geometry".',
        },
        {
          name: 'radius',
          type: 'string',
          description:
            "Instead of geometry: the field holding a distance in metres, drawn as a circle that far around the row's latitude and longitude — a place known only roughly, a delivery radius. Rows with no distance above 0 draw nothing.",
        },
        {
          name: 'latitude',
          type: 'string',
          description: 'With radius: field path to the latitude. Default "latitude".',
        },
        {
          name: 'longitude',
          type: 'string',
          description: 'With radius: field path to the longitude. Default "longitude".',
        },
        {
          name: 'style',
          type: 'rules',
          description:
            'Properties: color (the fill), opacity (default 0.6), borderColor, borderWidth (default 1 with a border colour), height (metres to raise it as a solid; default 0, flat). With area, a rule reads "data.value", "data.count" and "data.name".',
        },
        ...TIME_OPTIONS,
        {
          name: 'onSelect',
          type: 'handler',
          description: 'Runs when a shape is pressed: with the row, or with area, { key, name, rows, count, value }.',
        },
      ],
      example: `{ "factory": "areasLayer", "id": "members-by-country", "options": { "data": { "$": "identity.memberDids.map(d, find(identity.profiles, { did: d })).filter(m, m && m.location)" }, "area": "countries", "key": "location.countryCode", "style": [{ "style": { "color": { "metric": "field", "options": { "from": "value" }, "scale": { "from": "success-500", "to": "danger-500" } }, "opacity": 0.7, "height": { "metric": "field", "options": { "from": "value" }, "range": [30000, 400000] } } }] } }`,
    },
    {
      id: 'hexbinLayer',
      category: 'planet',
      description:
        "Rows gathered into hexagonal H3 cells, one shaded cell per place with rows in it, so density reads without placing every row. A cell's data.value is how many rows (or the sum, mean, least or greatest of a field); shaded green to red by it when no style is given, and raised into a column by a height rule. Different from h3HexagonsLayer, which draws the empty grid.",
      options: [
        { name: 'data', type: 'object[]', description: 'The rows. Rows without a place are left out.' },
        { name: 'latitude', type: 'string', description: 'Field path to the latitude. Default "latitude".' },
        { name: 'longitude', type: 'string', description: 'Field path to the longitude. Default "longitude".' },
        {
          name: 'resolution',
          type: 'number',
          description: 'Cell size: 2 is countries, 4 (default) about 22 km across, 7 a town, 10 a few streets.',
        },
        {
          name: 'aggregate',
          type: '"count" | "sum" | "mean" | "min" | "max"',
          description: 'How a cell\'s rows become data.value. Default "count".',
        },
        { name: 'value', type: 'string', description: 'The field summed, averaged or compared.' },
        {
          name: 'style',
          type: 'rules',
          description:
            'Properties: color, opacity (default 0.7), height (metres to raise the cell; default 0). A rule reads "data.value" and "data.count".',
        },
        ...TIME_OPTIONS,
        {
          name: 'onSelect',
          type: 'handler',
          description: 'Runs when a cell is pressed, with { cell, rows, count, value }.',
        },
      ],
      example: `{ "factory": "hexbinLayer", "id": "post-heat", "enabled": { "$": "local.showHeat" }, "options": { "data": { "$": "local.posts" }, "latitude": "location.latitude", "longitude": "location.longitude", "resolution": 3, "style": [{ "style": { "color": { "metric": "field", "options": { "from": "value" }, "scale": { "from": "success-500", "to": "danger-500" } }, "height": { "metric": "field", "options": { "from": "value" }, "range": [30000, 300000] } } }], "onSelect": { "$setLocal": "cell", "value": { "$": "event" } } } }`,
    },
    {
      id: 'heatmapLayer',
      category: 'planet',
      description:
        'Rows as a continuous glow, bright where they gather and fading out around them, green through amber to red. Where a hexbin gives cells to count and press, a heatmap shows at a glance where things concentrate, with no cell edges to read as boundaries — and nothing to press. For dense points: posts, sightings, check-ins.',
      options: [
        { name: 'data', type: 'object[]', description: 'The rows. Rows without a place are left out.' },
        { name: 'latitude', type: 'string', description: 'Field path to the latitude. Default "latitude".' },
        { name: 'longitude', type: 'string', description: 'Field path to the longitude. Default "longitude".' },
        {
          name: 'weight',
          type: 'string',
          description: 'A field whose number is how much each row adds. Default: each row adds the same.',
        },
        {
          name: 'radius',
          type: 'number',
          description: "How far one row's glow spreads, in pixels on screen. Default 30.",
        },
        {
          name: 'intensity',
          type: 'number',
          description: "Multiplies every row's heat: raise it for sparse data, lower it for dense. Default 1.",
        },
        { name: 'opacity', type: 'number', description: '0 to 1. Default 0.8.' },
        {
          name: 'colors',
          type: 'string[]',
          description:
            'The ramp, coolest to hottest, as roles, tokens or CSS. Default ["success-500", "warning-500", "danger-500"].',
        },
        ...TIME_OPTIONS,
      ],
      example: `{ "factory": "heatmapLayer", "id": "post-glow", "enabled": { "$": "local.showGlow" }, "options": { "data": { "$": "local.posts" }, "latitude": "location.latitude", "longitude": "location.longitude", "radius": 40, "time": "createdAt", "window": "14d" } }`,
    },
    {
      id: 'satelliteOverlayLayer',
      category: 'planet',
      description:
        "NASA's satellite imagery of one day, laid over the earth beneath the data: the day's photograph from orbit with its clouds, active fires, snow, rain, smoke and dust, sea ice, or the lights at night. No account needed. On a globe with a clock it shows the clock's day, so scrubbing moves the weather; otherwise the most recent day there is.",
      options: [
        {
          name: 'product',
          type: '"true-color" | "fires" | "snow" | "precipitation" | "aerosols" | "sea-ice" | "night-lights"',
          description:
            'What to show. Default "true-color", the day\'s photograph. "aerosols" is smoke and dust; "night-lights" is one picture rather than a day each.',
        },
        {
          name: 'date',
          type: 'string',
          description:
            'A day as YYYY-MM-DD, which overrides the clock. Kept between the first day the product has and the most recent.',
        },
        {
          name: 'opacity',
          type: 'number',
          description: '0 to 1. Default 1 for the photograph, fires and night lights, a little less for the others.',
        },
      ],
      example: `{ "factory": "satelliteOverlayLayer", "id": "fires", "enabled": { "$": "local.showFires" }, "options": { "product": "fires" } }`,
    },
    {
      id: 'pointLocationsLayer',
      category: 'planet',
      description:
        'Markers at places on the earth, each with a label, drawn as the avatar when one is given and as a coloured dot otherwise. Pressing one calls onLocationClick with that location, every field included, so a location can carry what a modal needs (a kind, an id).',
      options: [
        {
          name: 'locations',
          type: '{ id, name, latitude, longitude, avatar?, color? }[]',
          description:
            'What to mark. Usually an expression over a query or a store — any extra fields ride along to onLocationClick.',
        },
        { name: 'markerSize', type: 'number', description: 'Diameter in pixels. Default 15.' },
        {
          name: 'defaultColor',
          type: 'string',
          description: 'CSS colour of a dot with no avatar or color. Default "#00ffff".',
        },
        {
          name: 'onLocationClick',
          type: 'handler',
          description: 'Runs when a marker is pressed, with the location as event.',
        },
      ],
      example: `{ "factory": "pointLocationsLayer", "id": "space-locations", "enabled": { "$": "local.showSpaces" }, "options": { "locations": { "$": "local.spaceRows.map(s, { id: s.id, kind: 'space', name: s.name, latitude: s.location.latitude, longitude: s.location.longitude, avatar: s.avatar })" }, "markerSize": 20, "defaultColor": "#a855f7", "onLocationClick": { "$setLocal": "selectedPin", "value": { "$": "event" } } } }`,
    },
    {
      id: 'countryOutlinesLayer',
      category: 'planet',
      description:
        'Country borders, from Natural Earth 1:50m. The app serves the data itself, so the borders draw offline. Draped on the surface, so markers and hexagons always sit above them.',
      options: [
        { name: 'color', type: 'string', description: 'CSS colour of the lines. Default "#ffffff".' },
        { name: 'opacity', type: 'number', description: '0 to 1. Default 0.5.' },
        { name: 'width', type: 'number', description: 'Line width in pixels. Default 2.' },
        {
          name: 'dataUrl',
          type: 'string',
          description:
            "Another GeoJSON of boundaries to draw instead. Only a URL on the app's own origin is fetched; any other is ignored, with a warning, and the default drawn.",
        },
      ],
      example: `{ "factory": "countryOutlinesLayer", "options": { "color": "#ffffff", "opacity": 0.5, "width": 2 } }`,
    },
    {
      id: 'h3HexagonsLayer',
      category: 'planet',
      description:
        'The H3 hexagon grid, finer as the camera comes closer: each zoom draws the resolution whose cells suit it. A hovered cell is highlighted.',
      options: [
        { name: 'maxResolution', type: 'number', description: 'Finest H3 resolution drawn, 0–15. Default 8.' },
        { name: 'color', type: 'string', description: 'CSS colour of the cell edges. Default "#3388ff".' },
        { name: 'opacity', type: 'number', description: 'Edge opacity, 0 to 1. Default 0.6.' },
        { name: 'width', type: 'number', description: 'Edge width in pixels. Default 2.' },
        { name: 'hoverColor', type: 'string', description: 'CSS colour of a hovered cell. Default "#3388ff".' },
        { name: 'hoverOpacity', type: 'number', description: 'Opacity of a hovered cell. Default 0.3.' },
        {
          name: 'onHexagonClick',
          type: 'handler',
          description: "Runs when a cell is pressed, with the cell's H3 index as event.",
        },
      ],
      example: `{ "factory": "h3HexagonsLayer", "enabled": { "$": "local.showHexagons" }, "options": { "maxResolution": 8, "color": "#3388ff", "opacity": 0.6 } }`,
    },

    // ─── Background ────────────────────────────────────────────────────────────
    {
      id: 'skyboxLayer',
      category: 'background',
      description:
        "A star map around the globe, from NASA's Tycho-2 catalogue. Cesium's own copy shows at once and offline; the set asked for replaces it once it has loaded. Drawn by the Cesium engine only.",
      options: [
        {
          name: 'textureSet',
          type: '"tycho2-1k" | "tycho2-2k" | "tycho2-4k" | "custom"',
          description: 'Resolution of each face: 1k is 2.4 MB, 2k 5.8 MB, 4k 20 MB. Default "tycho2-1k".',
        },
        {
          name: 'customPaths',
          type: '{ px, nx, py, ny, pz, nz }',
          description: 'One image URL per cube face, with textureSet "custom".',
        },
      ],
      example: `{ "factory": "skyboxLayer", "enabled": { "$": "local.showSkybox" }, "options": { "textureSet": "tycho2-4k" } }`,
    },
    {
      id: 'proceduralStarsLayer',
      category: 'background',
      description:
        'Points of light at random depths around the earth, which move against each other as the camera turns. Drawn by the Cesium engine only.',
      options: [
        { name: 'count', type: 'number', description: 'How many stars. Default 5000.' },
        { name: 'minDistance', type: 'number', description: 'Nearest star, in metres from the surface.' },
        { name: 'maxDistance', type: 'number', description: 'Farthest star, in metres from the surface.' },
        { name: 'minBrightness', type: 'number', description: 'Dimmest star, 0 to 1. Default 0.3.' },
        { name: 'maxBrightness', type: 'number', description: 'Brightest star, 0 to 1. Default 1.' },
        { name: 'minSize', type: 'number', description: 'Smallest star in pixels. Default 1.' },
        { name: 'maxSize', type: 'number', description: 'Largest star in pixels. Default 3.' },
        { name: 'color', type: 'string', description: 'CSS colour. Default "#ffffff".' },
      ],
      example: `{ "factory": "proceduralStarsLayer", "enabled": { "$": "local.showStars" }, "options": { "count": 2000, "minDistance": 10000, "maxDistance": 100000000 } }`,
    },
    {
      id: 'solarSystemLayer',
      category: 'background',
      description:
        'The sun, the planets at their positions for today, and their orbits, scaled down to be seen from the earth. Drawn by the Cesium engine only.',
      options: [
        {
          name: 'planets',
          type: 'string[]',
          description: 'Which to draw: mercury, venus, earth, mars, jupiter, saturn, uranus, neptune.',
        },
        { name: 'showSun', type: 'boolean', description: 'Default true.' },
        { name: 'showOrbits', type: 'boolean', description: 'Default true.' },
        { name: 'showPlanets', type: 'boolean', description: 'Default true.' },
        { name: 'showLabels', type: 'boolean', description: 'Default true.' },
        { name: 'planetScale', type: 'number', description: 'Multiplies the size of each planet’s point. Default 1.' },
        {
          name: 'orbitScale',
          type: 'number',
          description: 'Shrinks the orbits to fit the view; the real system is far too large. Default 0.0001.',
        },
        { name: 'orbitWidth', type: 'number', description: 'Orbit line width in pixels. Default 2.' },
        { name: 'orbitResolution', type: 'number', description: 'Points per orbit; more is smoother. Default 360.' },
      ],
      example: `{ "factory": "solarSystemLayer", "enabled": { "$": "local.showSolarSystem" }, "options": { "planets": ["mercury", "venus", "earth", "mars"], "orbitScale": 0.01 } }`,
    },
  ],
};
