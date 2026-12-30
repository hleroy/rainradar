// The top-bar button that decides what is drawn over the rain. Each tap moves on to the
// next state, and the last choice is kept per browser:
//   none    → nothing over the rain
//   borders → coastline and borders, down to the departments
//   cities  → the same plus city names (the default)
// basemap.js does the drawing. The button goes away with the vector map: OpenStreetMap's
// fallback tiles have their names baked in, so there is nothing left to switch.

const STATES = ["none", "borders", "cities"];
const DEFAULT = "cities";
const KEY = "map_overlay";

export function savedOverlay() {
  try {
    const saved = localStorage.getItem(KEY);
    return STATES.includes(saved) ? saved : DEFAULT;
  } catch {
    return DEFAULT; // storage blocked
  }
}

export function initOverlayButton({ basemap, t }) {
  const btn = document.getElementById("overlay-btn");
  const icon = btn.querySelector("use");
  let state = savedOverlay();

  function render() {
    icon.setAttribute("href", `#i-overlay-${state}`);
    btn.title = t(`overlay.${state}`);
    btn.setAttribute("aria-label", btn.title);
  }

  btn.addEventListener("click", () => {
    state = STATES[(STATES.indexOf(state) + 1) % STATES.length];
    try {
      localStorage.setItem(KEY, state);
    } catch {
      /* storage blocked; the choice still applies this session */
    }
    basemap.setOverlay(state);
    render();
  });
  basemap.onFallback(() => {
    btn.hidden = true;
  });
  render();

  return { refreshI18n: render };
}
