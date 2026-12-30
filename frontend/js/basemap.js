// The base map, split around the rain so that places stay readable under it:
//
//   pane "tilePane" (200)  land, sea, roads      MapLibre, underStyle()
//   pane "radar"    (250)  the rain              radar.js
//   pane "over"     (350)  coast, borders, names MapLibre, overStyle()
//
// The two MapLibre maps are Leaflet layers (vendor/maplibre/leaflet-maplibre-gl.js)
// fed by OpenFreeMap, a free service that promises no availability. So this module
// always has a way out: without WebGL 2, or when OpenFreeMap doesn't answer, both
// layers are dropped for the plain OpenStreetMap raster map under the rain. The rest
// of the app never waits for the base map and never learns which one is showing,
// except the video export, which asks for a snapshot().

import { currentLocale } from "./i18n.js";
import { overStyle, setLabelLocale, setOverlay, underStyle } from "./basemap-style.js";

const OSM_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
const LEAFLET_ATTR = link("https://leafletjs.com", "Leaflet");
const OSM_ATTR = `© ${link("https://www.openstreetmap.org/copyright", "OpenStreetMap")}`;
const VECTOR_ATTR =
  `${link("https://openfreemap.org", "OpenFreeMap")} ` +
  `${link("https://www.openmaptiles.org/", "© OpenMapTiles")} ${OSM_ATTR}`;

// Drawn by our own file, not by the tiles: see scripts/build_departments.py.
// Its licence (ODbL) is one tap away, on the linked page.
const DEPARTMENTS_ATTR =
  `${link("https://www.data.gouv.fr/datasets/contours-administratifs/", "IGN Admin Express")} 2026`;

const VENDOR = "/static/vendor/maplibre/";
const START_TIMEOUT_MS = 12_000; // no tile at all by then: use the raster map
// Errors in a row before giving up: quickly when nothing was ever drawn, patiently on
// a map that was working.
const MAX_FAILURES_AT_START = 3;
const MAX_FAILURES = 8;
const SETTLE_TIMEOUT_MS = 5000; // the export won't wait longer for missing tiles

// Classic scripts, loaded on demand: MapLibre is ~1 MB, and neither the radar nor a
// browser without WebGL should wait for it. Order matters: the plugin reads both globals.
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.onload = resolve;
    el.onerror = () => reject(new Error(`cannot load ${src}`));
    document.head.append(el);
  });
}

function hasWebGL2() {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext(); // browsers cap live contexts
  return !!gl;
}

// `overlay`: what to draw over the rain, "none", "borders" or "cities" (overlay.js).
export function initBasemap(map, { overlay }) {
  let layers = []; // [under, over] while the vector map is in use, else empty
  let raster = null;
  let startTimer = null;
  let onFallback = null;

  const overPane = map.createPane("over");
  overPane.style.zIndex = 350; // above the rain (250), below the lightning (400)
  overPane.style.pointerEvents = "none";

  function useRaster(reason) {
    if (raster) return;
    clearTimeout(startTimer);
    if (reason) console.warn("base map: using OpenStreetMap tiles,", reason);
    map.off("moveend", resync);
    for (const layer of layers) {
      try {
        layer.remove();
      } catch {
        layer.getContainer()?.remove(); // WebGL never started: nothing else to undo
      }
    }
    layers = [];
    // crossOrigin keeps the tiles CORS-clean, so the video export can read them back
    // off a canvas from the HTTP cache (no extra OSM request).
    raster = L.tileLayer(OSM_URL, {
      maxZoom: 19,
      crossOrigin: "anonymous",
    }).addTo(map);
    onFallback?.();
  }

  // The plugin stops following the map between `zoomstart` and `zoomend`, but
  // Leaflet can leave a zoomstart unpaired (a pinch or one-finger zoom that ends where
  // it began). `moveend` always comes: it is where we make the plugin catch up.
  function resync() {
    for (const layer of layers) {
      layer._zooming = false;
      layer._update();
    }
  }

  // Count what MapLibre reports for one map, and give up on it when it can't work.
  function watch(glMap) {
    const state = { drawn: false };
    let failures = 0;
    glMap.on("data", (e) => {
      if (e.sourceId !== "openmaptiles" || e.tile?.state !== "loaded") return;
      state.drawn = true;
      failures = 0;
    });
    glMap.on("error", (e) => {
      if (e.sourceId === "departments") return; // our own file; the map is fine without it
      if (!navigator.onLine && state.drawn) return; // our side; the raster would fail too
      failures += 1;
      const noTileIndex = e.sourceId === "openmaptiles" && !e.tile;
      const limit = state.drawn ? MAX_FAILURES : MAX_FAILURES_AT_START;
      if (noTileIndex || failures >= limit) useRaster(e.error?.message);
    });
    return state;
  }

  async function start() {
    if (!hasWebGL2()) throw new Error("no WebGL 2");
    await loadScript(`${VENDOR}maplibre-gl.js`);
    await loadScript(`${VENDOR}leaflet-maplibre-gl.js`);
    const layer = (style, pane) =>
      L.maplibreGL({ style, pane, attributionControl: false });
    layers = [layer(underStyle(), "tilePane"), layer(overStyle(currentLocale(), overlay), "over")];
    // The land alone tells whether OpenFreeMap answers: the other map fetches no tile
    // while nothing is shown over the rain.
    const [under] = layers.map((l) => watch(l.addTo(map).getMaplibreMap()));
    map.on("moveend", resync);
    startTimer = setTimeout(() => {
      if (!under.drawn) useRaster("no tile received");
    }, START_TIMEOUT_MS);
  }

  start().catch((e) => useRaster(e.message));

  // Resolve once both maps have drawn every tile in view, or after a while.
  function settled(glMap) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, SETTLE_TIMEOUT_MS);
      glMap.once("idle", () => {
        clearTimeout(timer);
        resolve();
      });
      glMap.triggerRepaint(); // a map already at rest says `idle` only after a new frame
    });
  }

  // One map, as currently on screen, on a canvas the size of the viewport.
  function capture(layer) {
    const canvas = document.createElement("canvas");
    const size = map.getSize();
    canvas.width = size.x;
    canvas.height = size.y;
    const glMap = layer.getMaplibreMap();
    // A WebGL canvas is only readable in the task that drew it, hence the redraw.
    glMap.redraw();
    const from = glMap.getCanvas().getBoundingClientRect();
    const origin = map.getContainer().getBoundingClientRect();
    canvas
      .getContext("2d")
      .drawImage(
        glMap.getCanvas(),
        from.left - origin.left,
        from.top - origin.top,
        from.width,
        from.height,
      );
    return canvas;
  }

  // Change the map over the rain. Its style takes a moment to load after start(), and
  // refuses changes until then.
  function restyle(change) {
    if (!layers.length) return;
    const glMap = layers[1].getMaplibreMap();
    if (glMap.getLayer("coast")) change(glMap);
    else glMap.once("style.load", () => change(glMap));
  }

  return {
    refreshI18n() {
      restyle((glMap) => setLabelLocale(glMap, currentLocale()));
    },
    setOverlay(next) {
      overlay = next;
      restyle((glMap) => setOverlay(glMap, overlay));
    },
    onFallback(fn) {
      onFallback = fn;
      if (raster) fn();
    },
    // Full credits for the About dialog; departments only while we draw them ourselves.
    credits: () => ({
      software: LEAFLET_ATTR,
      map: raster ? OSM_ATTR : VECTOR_ATTR,
      departments: raster ? null : DEPARTMENTS_ATTR,
    }),
    // For the video export. `ready()` first, then `snapshot()` in the same task as the
    // rest of the geometry. Null while the raster map is showing: its tiles are plain
    // images, which clip.js draws itself.
    async ready() {
      await Promise.all(layers.map((l) => settled(l.getMaplibreMap())));
    },
    snapshot() {
      if (!layers.length) return null;
      const [under, over] = layers.map(capture);
      const attribution =
        overlay === "none" ? VECTOR_ATTR : `${VECTOR_ATTR} · ${DEPARTMENTS_ATTR}`;
      return { under, over, attribution };
    },
  };
}
