// The mandatory data credits, in two places: one short line always on the map, naming
// every source in use, and the full wording in the About dialog, one tap away on that
// line. It stands in for Leaflet's attribution control, which grew to four lines on a
// phone. The full credits are HTML strings from the backend and from basemap.js.

const OSM = "© OpenStreetMap"; // under every base map we can show

const parse = (html) => new DOMParser().parseFromString(html, "text/html").body;

// A credit's short name is its first link's text, whoever the provider is.
function shortName(html) {
  const body = parse(html);
  const name = (body.querySelector("a") ?? body).textContent.trim();
  return name.replace(/ and contributors$/, "");
}

// The credit as DOM nodes: its text and its https links, and no other markup.
export function creditNodes(html) {
  return [...parse(html).childNodes].map((node) => {
    if (node.nodeName !== "A" || node.protocol !== "https:") return node.textContent;
    const a = document.createElement("a");
    a.href = node.href;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = node.textContent;
    return a;
  });
}

export function initCredits({ onOpen }) {
  const line = document.getElementById("credit-line");
  const names = document.getElementById("credit-names"); // after Leaflet's, in the markup
  // Credit → how many layers asked for it (the strikes and the alerts share one).
  const shown = new Map();

  function render() {
    names.textContent = [...new Set([OSM, ...[...shown.keys()].map(shortName)])].join(" · ");
  }

  line.addEventListener("click", onOpen);
  render();

  return {
    add(html) {
      shown.set(html, (shown.get(html) ?? 0) + 1);
      render();
    },
    remove(html) {
      const left = (shown.get(html) ?? 0) - 1;
      if (left > 0) shown.set(html, left);
      else shown.delete(html);
      render();
    },
  };
}
