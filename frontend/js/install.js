// "Install the app" hint: a compact bar shown to returning visitors, plus a standing
// entry in the About dialog. Most people don't know a website can be installed, and
// browsers bury the command in a menu.
//
//   - Chromium (Android + desktop): `beforeinstallprompt` hands us the browser's own
//     install dialog, which our buttons open.
//   - iPhone/iPad: no API, so the buttons open a sheet with the manual steps.
//   - Safari on macOS: steps too, but from the About entry only, never the bar.
//   - Firefox for Android: installs from its own menu only, so steps again.
//   - Anything else (desktop Firefox, in-app browsers), or already installed: nothing
//     shows.
//
// The bar must stay unobtrusive: never on the first day of use, never over a dialog or
// a video export, never focused, and never again once answered. If merely ignored it
// gets one more try a week later. That state lives in localStorage and is never sent
// anywhere; without working storage the bar stays hidden, since "once" can't be kept.
// Purely additive: a failure here can never touch radar, lightning or alerts.

import { localDateStr } from "./localtime.js";

const STORAGE_KEY = "install_hint"; // { firstSeen, shown, lastShown, done } — epoch s
const SHOW_DELAY_MS = 20 * 1000;
const RETRY_AFTER_S = 7 * 86400;
const MAX_SHOWN = 2;

// Everything the bar must wait for: open whenever its `hidden` attribute is off.
const BLOCKER_IDS = [
  "about-overlay",
  "datesheet-overlay",
  "alert-overlay",
  "install-overlay",
  "alert-placebar",
  "settings-panel",
];

// Captured at import time: the browser fires this once, possibly while main() is still
// awaiting translations and radar data. preventDefault() keeps Chrome on Android from
// showing its own banner on top of ours.
let promptEvent = null;
let onPromptChange = () => {};
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  promptEvent = e;
  onPromptChange();
});

// iPadOS presents itself as a Mac by default; only the touch screen gives it away.
export function isIOS() {
  const ua = navigator.userAgent || "";
  return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function isInstalled() {
  return navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
}

// Which manual steps apply, if any. An allow-list, because in-app browsers (Facebook,
// Instagram…) can't add to the Home Screen and would make the steps a dead end.
function manualSteps() {
  const ua = navigator.userAgent || "";
  if (isIOS()) return /(Version|CriOS|EdgiOS)\/.*Safari\//.test(ua) ? "ios" : null;
  if (/Android.*Firefox\//.test(ua)) return "firefox";
  // "Add to Dock" arrived with Safari 17.
  const safari = /Macintosh.*Version\/(\d+)[\d.]* Safari\//.exec(ua);
  return safari && Number(safari[1]) >= 17 ? "mac" : null;
}

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return s && typeof s === "object" ? s : {};
  } catch {
    return {};
  }
}

function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function initInstall({ t, about }) {
  const bar = document.getElementById("install-bar");
  const entry = document.getElementById("about-install");
  const entrySub = document.getElementById("about-install-sub");
  const overlay = document.getElementById("install-overlay");
  const dialog = document.getElementById("install-dialog");
  const closeBtn = document.getElementById("install-close");
  const clipBtn = document.getElementById("clip-btn");
  if (!bar || !entry || !overlay || isInstalled()) return;

  const steps = manualSteps();
  const now = () => Math.floor(Date.now() / 1000);

  // -- eligibility ------------------------------------------------------------

  const state = loadState();
  let storageOk = true;
  if (!Number.isFinite(state.firstSeen)) {
    state.firstSeen = now();
    storageOk = saveState(state);
  }

  // Decided once per visit: a tab left open past midnight is still a first visit.
  let eligible =
    storageOk &&
    !state.done &&
    localDateStr(now()) > localDateStr(state.firstSeen) &&
    (state.shown || 0) < MAX_SHOWN &&
    now() - (state.lastShown || 0) >= RETRY_AFTER_S;
  let delayElapsed = false;
  let counted = false; // this visit's showing is recorded once

  const blockers = BLOCKER_IDS.map((id) => document.getElementById(id)).filter(Boolean);
  const isBlocked = () =>
    document.hidden ||
    blockers.some((el) => !el.hidden) ||
    clipBtn?.getAttribute("aria-busy") === "true";

  function sync() {
    entry.hidden = !(promptEvent || steps);
    const show =
      eligible && delayElapsed && !!(promptEvent || (steps && steps !== "mac")) && !isBlocked();
    if (show && !counted) {
      counted = true;
      state.shown = (state.shown || 0) + 1;
      state.lastShown = now();
      if (!saveState(state)) eligible = false;
    }
    bar.hidden = !(show && eligible);
  }

  // The user answered, either way: the bar never comes back. The About entry stays.
  function finish() {
    eligible = false;
    state.done = true;
    saveState(state);
    sync();
  }

  // -- installing -------------------------------------------------------------

  async function install() {
    finish();
    if (!promptEvent) {
      if (steps) openSteps();
      return;
    }
    const event = promptEvent;
    promptEvent = null; // single use; the browser fires a new one if still installable
    sync();
    try {
      await event.prompt();
    } catch {
      /* the browser refused to show its dialog; nothing to recover */
    }
  }

  // -- manual steps sheet -----------------------------------------------------

  function openSteps() {
    for (const name of ["ios", "firefox", "mac"]) {
      document.getElementById(`install-steps-${name}`).hidden = steps !== name;
    }
    // Firefox runs the installed app on its own storage, so alerts carry over there.
    document.getElementById("install-alerts-note").hidden = steps === "firefox";
    overlay.hidden = false;
    dialog.focus();
  }

  function closeSteps() {
    overlay.hidden = true;
    // Both ways in are gone by now (bar answered, About closed): land on the title.
    document.getElementById("about-trigger")?.focus();
  }

  // -- wiring -----------------------------------------------------------------

  const subKey = steps === "ios" || /Android/.test(navigator.userAgent) ? "home" : "window";
  entrySub.dataset.i18n = `install.about.${subKey}`; // so the language toggle follows
  entrySub.textContent = t(entrySub.dataset.i18n);

  document.getElementById("install-go").addEventListener("click", install);
  document.getElementById("install-dismiss").addEventListener("click", finish);
  entry.addEventListener("click", () => {
    about.close();
    install();
  });
  closeBtn.addEventListener("click", closeSteps);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeSteps();
  });
  document.addEventListener("keydown", (e) => {
    if (overlay.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeSteps();
    } else if (e.key === "Tab") {
      e.preventDefault(); // focus trap: the close button is the only control
      closeBtn.focus();
    }
  });

  const observer = new MutationObserver(sync);
  for (const el of blockers) observer.observe(el, { attributeFilter: ["hidden"] });
  if (clipBtn) observer.observe(clipBtn, { attributeFilter: ["aria-busy"] });
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("appinstalled", () => {
    promptEvent = null;
    finish();
  });
  onPromptChange = sync;
  setTimeout(() => {
    delayElapsed = true;
    sync();
  }, SHOW_DELAY_MS);
  sync();
}
