// Bootstraps the map, base layer, radar animation, geolocation and i18n.

import { currentLocale, formatDate, formatDateShort, formatTime, initI18n, setLang, t } from "./i18n.js";
import { initBasemap } from "./basemap.js";
import { initCredits } from "./credits.js";
import { initGeo } from "./geo.js";
import { initRadar } from "./radar.js";
import { initLightning } from "./lightning.js";
import { initOverlayButton, savedOverlay } from "./overlay.js";
import { initAbout } from "./about.js";
import { initClip } from "./clip.js";
import { initAlerts } from "./alerts.js";
import { initDateSheet } from "./datesheet.js";
import { initInstall } from "./install.js";
import { initSettings } from "./settings.js";
import { initOneFingerZoom } from "./onefingerzoom.js";

let toastTimer = null;
function showToast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.dataset.show = "true";
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.dataset.show = "false";
  }, 3500);
}

const langButtons = document.querySelectorAll("#setting-lang [data-lang]");
function updateLangButtons() {
  for (const btn of langButtons) {
    btn.setAttribute("aria-pressed", String(btn.dataset.lang === currentLocale()));
  }
}

async function main() {
  await initI18n();
  // app.title is the short label in the <h1>; app.document_title is the long,
  // search-facing one. They are separate keys because this assignment overwrites
  // whatever index.html shipped — and the rendered DOM is what crawlers read, so
  // reusing the short label here would silently undo the served <title>.
  document.title = t("app.document_title");

  const map = L.map("map", { maxZoom: 12, attributionControl: false }).setView([46.6, 2.5], 6); // France center

  // Land and sea under the rain; coast, borders and city names over it. Loads on its
  // own and falls back to OpenStreetMap tiles, so nothing below waits for it.
  const basemap = initBasemap(map, { overlay: savedOverlay() });
  const overlayButton = initOverlayButton({ basemap, t });

  // One-finger zoom shortcut (double-tap, hold, slide). Additive and touch-only:
  // it recognises the gesture ahead of Leaflet's own handlers and stands aside for
  // everything else, so pan, pinch and plain double-tap zoom are unchanged.
  initOneFingerZoom(map);

  // The active provider's mandatory credit (HTML w/ link) comes from the
  // backend: named in the credit line on the map, given verbatim in the About dialog.
  // The lightning layer and the alerts add/remove the Blitzortung credit the same way.
  let about = null; // created below, once radar has the credits to put in it
  const credits = initCredits({ onOpen: () => about?.open({ atCredits: true }) });
  const onAttribution = credits.add;
  const onAttributionRemove = credits.remove;

  // Forward-declared so radar's onState can reach the lightning controller, which
  // is created just after radar (it needs radar's bootstrap "lightning" advert).
  let lightning = null;
  const radar = await initRadar(map, {
    formatTime,
    formatDateShort,
    t,
    showToast,
    onAttribution,
    onAttributionRemove,
    onState: (state) => lightning && lightning.onRadarState(state),
  });

  // Lightning overlay. Hidden entirely when the backend reports it disabled.
  lightning = initLightning(map, {
    t,
    onAttribution,
    onAttributionRemove,
    config: radar.lightning,
  });
  lightning.onRadarState(radar.getState()); // sync to the current radar mode/cursor

  // About dialog: opened from the app title, independent of radar/lightning.
  about = initAbout({
    t,
    formatDate,
    formatTime,
    currentLocale,
    credits: () => ({
      ...basemap.credits(),
      ...radar.credits(),
      lightning: radar.lightning?.enabled ? radar.lightning.attribution : null,
    }),
  });

  // Install hint: a one-line bar for returning visitors + a standing About entry.
  // Shows nothing where the app can't be installed or already is.
  initInstall({ t, about });

  // Client-side video export: composites the current view + radar (+ lightning)
  // into a short H.264 MP4, then shares/downloads it. Purely additive — a failed
  // export only toasts and never touches radar/lightning.
  const clip = initClip({ map, basemap, t, showToast, formatTime, formatDate, radar, lightning });
  document.getElementById("clip-btn").addEventListener("click", clip.export);

  document.getElementById("play-btn").addEventListener("click", radar.toggle);
  document.getElementById("next-btn").addEventListener("click", radar.next);
  document.getElementById("prev-btn").addEventListener("click", radar.prev);

  // Archive seek: date-navigation sheet (calendar + quick jumps + day-step) +
  // LIVE button (replaces the old inline
  // date/time/Go row, which vanished on mobile portrait for lack of space).
  const dateNav = initDateSheet({ currentLocale, radar });
  document.getElementById("live-btn").addEventListener("click", () => radar.enterLive());

  const geo = initGeo(map, { t, showToast });

  // Storm proximity alerts: foreground notifications when lightning strikes
  // near a user-chosen anchor. Purely additive — hidden when the backend doesn't
  // advertise lightning; a failure here only toasts, never touching radar/lightning.
  const alerts = initAlerts(map, {
    t,
    showToast,
    geo,
    config: radar.lightning,
    currentLocale,
    onAttribution,
    onAttributionRemove,
  });

  // Display settings (gear on the tool rail): rain-tile opacity + warning-ring
  // visibility. All static labels are [data-i18n], so no refreshI18n hook needed.
  initSettings({ radar, alerts, lightningEnabled: !!(radar.lightning && radar.lightning.enabled) });

  async function switchLang(lang) {
    if (lang === currentLocale()) return;
    await setLang(lang);
    updateLangButtons();
    overlayButton.refreshI18n(); // the button's name says what the map shows
    basemap.refreshI18n(); // city names in the new language
    radar.refreshI18n(); // re-translate the pill / forecast label / forecast credit
    lightning.refreshI18n(); // re-translate the legend + toggle (built in JS)
    about.refreshI18n(); // re-translate the dialog's JS-built prose + stats
    dateNav.refreshI18n(); // re-render the calendar's locale month/weekday labels
    alerts.refreshI18n(); // re-translate the alert button title/aria
  }
  for (const btn of langButtons) {
    btn.addEventListener("click", () => switchLang(btn.dataset.lang));
  }
  updateLangButtons();

  // PWA: register the service worker for an installable + offline-shell app.
  // Strictly progressive enhancement — a missing SW or a failed registration leaves
  // the app fully functional, just without install or offline support.
  if ("serviceWorker" in navigator) {
    // `load` may already have fired: main() has awaited the API by now.
    if (document.readyState === "complete") registerServiceWorker(clip);
    else window.addEventListener("load", () => registerServiceWorker(clip));
  }
}

// Register the root-scope service worker and wire silent auto-update: on a new
// deploy the new SW skipWaiting()s + claims clients, firing `controllerchange`, and
// we reload — but only on an UPDATE (a controller already existed), never on the
// first-ever install, and never while a video export is mid-render.
function registerServiceWorker(clip) {
  let reloading = false;
  navigator.serviceWorker.register("/sw.js", { scope: "/" })
    .then(() => {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!hadController || reloading) return;
        maybeReload(clip, () => {
          reloading = true;
        });
      });
    })
    .catch(() => {
      /* PWA is progressive enhancement; ignore registration failure */
    });
}

// Reload to the new version, deferring while a video export (M5) is rendering so a
// half-rendered share is never killed. Falls through to an immediate reload if clip
// doesn't expose isExporting() (safe default).
function maybeReload(clip, markReloading) {
  if (clip && typeof clip.isExporting === "function" && clip.isExporting()) {
    const timer = setInterval(() => {
      if (!clip.isExporting()) {
        clearInterval(timer);
        markReloading();
        location.reload();
      }
    }, 1000);
    return;
  }
  markReloading();
  location.reload();
}

main();
