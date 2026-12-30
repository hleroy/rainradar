// The two MapLibre styles of the base map (basemap.js), both drawn from
// OpenFreeMap's vector tiles (OpenMapTiles schema):
//   underStyle() — land, sea, roads: goes UNDER the rain, pale and without a label.
//   overStyle()  — coastline, borders, city names: goes OVER the rain.
// MapLibre zooms are Leaflet zooms minus one: a `minzoom: 9` here is Leaflet's 10.

const SOURCE = "openmaptiles";
const TILEJSON = "https://tiles.openfreemap.org/planet";
const SPRITE = "https://tiles.openfreemap.org/sprites/ofm_f384/ofm";
const DEPARTMENTS = "/static/geo/departments.json"; // scripts/build_departments.py
const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

// The land is a cool near-white on purpose: the rain palette's faintest stops are
// beige, and on a beige land (OSM's own) light rain over the sea reads as a coast.
const LAND = "#f3f4f5";
const SEA = "#cbd8e1";
const TOWN = "#e9eaea";
const WOOD = "#e4e9e5";
const ROAD = "#d5d7d9";
const INK = "#1d2733";
const LABEL = "#0d141c";
const HALO = "#ffffff";

// France's main cities, most important first: [name, longitude, latitude].
// OpenFreeMap leaves Nantes, Brest, Dijon… out of its low-zoom tiles and has no
// country field to rank by, so foreign cities would win the space. These always win.
const FRENCH_CITIES = [
  ["Paris", 2.352, 48.857],
  ["Marseille", 5.37, 43.296],
  ["Lyon", 4.835, 45.764],
  ["Toulouse", 1.444, 43.605],
  ["Bordeaux", -0.579, 44.838],
  ["Nantes", -1.554, 47.218],
  ["Strasbourg", 7.752, 48.573],
  ["Lille", 3.057, 50.629],
  ["Rennes", -1.678, 48.117],
  ["Brest", -4.486, 48.39],
  ["Nice", 7.262, 43.71],
  ["Clermont-Ferrand", 3.087, 45.777],
  ["Dijon", 5.041, 47.322],
  ["Montpellier", 3.877, 43.611],
  ["Ajaccio", 8.739, 41.919],
  ["Limoges", 1.261, 45.834],
  ["Tours", 0.685, 47.394],
  ["Reims", 4.032, 49.258],
  ["Rouen", 1.1, 49.443],
  ["Caen", -0.371, 49.183],
  ["Grenoble", 5.725, 45.188],
  ["Perpignan", 2.896, 42.689],
  ["Bastia", 9.451, 42.697],
  ["Nancy", 6.184, 48.692],
  ["Le Mans", 0.2, 48.006],
  ["Orléans", 1.909, 47.903],
  ["Pau", -0.371, 43.295],
  ["Besançon", 6.024, 47.238],
  ["Poitiers", 0.34, 46.58],
  ["La Rochelle", -1.152, 46.16],
  ["Metz", 6.176, 49.119],
  ["Amiens", 2.302, 49.894],
  ["Le Havre", 0.107, 49.494],
  ["Quimper", -4.102, 47.996],
  ["Toulon", 5.928, 43.124],
  ["Angers", -0.556, 47.474],
  ["Saint-Étienne", 4.387, 45.44],
  ["Avignon", 4.806, 43.949],
  ["Bayonne", -1.475, 43.493],
  ["Troyes", 4.074, 48.297],
  ["Bourges", 2.396, 47.081],
  ["Mulhouse", 7.339, 47.75],
  ["Annecy", 6.129, 45.899],
  ["Nîmes", 4.36, 43.837],
  ["Rodez", 2.575, 44.35],
  ["Cherbourg-en-Cotentin", -1.622, 49.639],
  ["Calais", 1.858, 50.951],
  ["Saint-Brieuc", -2.765, 48.514],
  ["Lorient", -3.37, 47.748],
  ["Gap", 6.079, 44.559],
];

// Linear in the zoom, over the range the app uses.
const byZoom = (atMin, atMax) => ["interpolate", ["linear"], ["zoom"], 4, atMin, 11, atMax];

// Without a `layer`, for a source of our own. MapLibre rejects undefined properties.
const tiles = (id, type, layer, { filter, ...rest }) => ({
  id,
  type,
  source: SOURCE,
  ...(layer ? { "source-layer": layer } : {}),
  ...(filter ? { filter } : {}),
  ...rest,
});

const roads = (id, classes, width, minzoom) =>
  tiles(id, "line", "transportation", {
    minzoom,
    filter: ["in", ["get", "class"], ["literal", classes]],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": ROAD, "line-width": width },
  });

export function underStyle() {
  return {
    version: 8,
    sources: { [SOURCE]: { type: "vector", url: TILEJSON } },
    layers: [
      { id: "land", type: "background", paint: { "background-color": LAND } },
      tiles("wood", "fill", "landcover", {
        filter: ["==", ["get", "class"], "wood"],
        paint: { "fill-color": WOOD },
      }),
      tiles("residential", "fill", "landuse", {
        filter: ["==", ["get", "class"], "residential"],
        paint: { "fill-color": TOWN },
      }),
      tiles("water", "fill", "water", {
        filter: ["!=", ["get", "brunnel"], "tunnel"],
        paint: { "fill-color": SEA },
      }),
      tiles("river", "line", "waterway", {
        filter: ["==", ["get", "class"], "river"],
        paint: { "line-color": SEA, "line-width": byZoom(0.8, 2) },
      }),
      roads("secondary", ["secondary"], 0.8, 9),
      roads("major", ["trunk", "primary"], byZoom(0.5, 2), 6),
      roads("motorway", ["motorway"], byZoom(0.8, 3), 4),
    ],
  };
}

// A dark line over a wider white one, so it stays readable on any rain colour.
function outlined(id, layer, { filter, width, opacity, halo, minzoom = 0, maxzoom = 24, dash }) {
  const [thin, thick] = width;
  const layout = { "line-join": "round" };
  const line = (suffix, paint) =>
    tiles(id + suffix, "line", layer, { filter, minzoom, maxzoom, layout, paint });
  return [
    line("-halo", {
      "line-color": HALO,
      "line-opacity": halo,
      "line-width": byZoom(thin + 1.4, thick + 1.8),
    }),
    line("", {
      "line-color": INK,
      "line-opacity": opacity,
      "line-width": byZoom(thin, thick),
      ...(dash ? { "line-dasharray": dash } : {}),
    }),
  ];
}

const border = (level) => [
  "all",
  ["==", ["get", "admin_level"], level],
  ["!=", ["get", "maritime"], 1],
];

const localName = (locale) => [
  "coalesce",
  ["get", `name:${locale}`],
  ["get", "name:latin"],
  ["get", "name"],
];

const cityLook = (font, size) => ({
  layout: {
    "text-font": [font],
    "text-size": size,
    "text-max-width": 8,
    "text-padding": 4,
    // A dot marks the spot while zoomed out; closer in, the name sits on the town.
    "icon-image": ["step", ["zoom"], "circle_11_black", 9, ""],
    "icon-size": 0.4,
    "text-anchor": ["step", ["zoom"], "bottom", 9, "center"],
    "text-offset": ["step", ["zoom"], ["literal", [0, -0.2]], 9, ["literal", [0, 0]]],
  },
  paint: { "text-color": LABEL, "text-halo-color": HALO, "text-halo-width": 1.8 },
});

// What goes over the rain, by overlay state (overlay.js).
const isShown = (layer, overlay) =>
  overlay === "cities" || (overlay === "borders" && layer.type !== "symbol");

const withOverlay = (layers, overlay) =>
  layers.map((layer) => ({
    ...layer,
    layout: { ...layer.layout, visibility: isShown(layer, overlay) ? "visible" : "none" },
  }));

// Layers whose text comes from the tiles, hence follows the interface language.
const LOCALISED = ["town", "city"];

export function overStyle(locale, overlay) {
  const names = FRENCH_CITIES.map(([name]) => name);
  const place = (id, minzoom, font, size) => {
    const look = cityLook(font, size);
    return tiles(id, "symbol", "place", {
      minzoom,
      filter: [
        "all",
        ["==", ["get", "class"], id],
        ["!", ["in", ["get", "name"], ["literal", names]]], // drawn from our own list
      ],
      layout: {
        ...look.layout,
        "text-field": localName(locale),
        "symbol-sort-key": ["coalesce", ["get", "rank"], 99],
      },
      paint: look.paint,
    });
  };
  const main = cityLook("Noto Sans Bold", byZoom(12, 18));
  return {
    version: 8,
    sprite: SPRITE,
    glyphs: GLYPHS,
    sources: {
      [SOURCE]: { type: "vector", url: TILEJSON },
      // MapLibre fetches this in a worker, which needs the full URL.
      departments: { type: "geojson", data: new URL(DEPARTMENTS, location.href).href },
      cities: {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: FRENCH_CITIES.map(([name, lon, lat], order) => ({
            type: "Feature",
            properties: { name, order },
            geometry: { type: "Point", coordinates: [lon, lat] },
          })),
        },
      },
    },
    layers: withOverlay([
      // Departments are only in the tiles from zoom 9 on: our own file covers the rest.
      ...outlined("department-far", null, {
        width: [0.35, 0.9], opacity: 0.6, halo: 0.35, maxzoom: 9,
      }).map((line) => ({ ...line, source: "departments" })),
      ...outlined("department", "boundary", {
        filter: border(6), width: [0.5, 0.9], opacity: 0.55, halo: 0.45, minzoom: 9, dash: [3, 2],
      }),
      ...outlined("region", "boundary", {
        filter: border(4), width: [0.5, 1.1], opacity: 0.55, halo: 0.4,
      }),
      ...outlined("country", "boundary", {
        filter: border(2), width: [0.9, 1.6], opacity: 0.8, halo: 0.7,
      }),
      ...outlined("coast", "water", {
        filter: ["==", ["get", "class"], "ocean"], width: [0.7, 1.1], opacity: 0.85, halo: 0.7,
      }),
      // Cities and towns only: no country, region or village names. Labels are
      // placed from the last layer back, so the French cities get the space first.
      place("town", 6, "Noto Sans Regular", byZoom(11, 14)),
      place("city", 3, "Noto Sans Regular", byZoom(11, 16)),
      {
        id: "french-city",
        type: "symbol",
        source: "cities",
        layout: {
          ...main.layout,
          "text-field": ["get", "name"],
          "symbol-sort-key": ["get", "order"],
        },
        paint: main.paint,
      },
    ], overlay),
  };
}

export function setLabelLocale(glMap, locale) {
  for (const id of LOCALISED) glMap.setLayoutProperty(id, "text-field", localName(locale));
}

export function setOverlay(glMap, overlay) {
  for (const layer of glMap.getStyle().layers) {
    glMap.setLayoutProperty(layer.id, "visibility", isShown(layer, overlay) ? "visible" : "none");
  }
}
