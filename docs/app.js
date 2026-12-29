import * as maplibregl from "./vendor/maplibre-gl.mjs";
import { readGrid, fewest, under, place } from "./grid.js";
import { homesInside, doubt, tidy } from "./rules.js";
import { Squares } from "./squares.js";

const $ = (id) => document.getElementById(id);
const number = (n) => n.toLocaleString("en-US");
const LOWER_48 = [[-125, 24.4], [-66.5, 49.6]];
const PLACES = { "Atlanta": [-84.39, 33.75], "Chicago": [-87.75, 41.88], "Dallas": [-96.8, 32.78], "Denver": [-104.95, 39.74],
  "Los Angeles": [-118.25, 34.05], "Minneapolis": [-93.27, 44.98], "Moore, Oklahoma": [-97.49, 35.34], "Nashville": [-86.78, 36.16],
  "New York": [-73.95, 40.72], "Oklahoma City": [-97.52, 35.47], "Phoenix": [-112.07, 33.45], "Raleigh": [-78.64, 35.78],
  "St. Louis": [-90.25, 38.63], "Tulsa": [-95.94, 36.13], "Wichita": [-97.34, 37.69] };

async function get(url, read) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return read(response);
}
async function unpack(response) {
  const bytes = await response.arrayBuffer(), [a, b] = new Uint8Array(bytes, 0, 2);
  if (a !== 0x1f || b !== 0x8b) return bytes;    // some servers unzip it on the way
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

/** OpenFreeMap's light style, cut down to what helps here and recolored for a dark map. */
function darken(style) {
  const lines = { boundary_2: "#4d7a86", boundary_3: "#24505c", highway_motorway_inner: "#2f5d69", highway_major_inner: "#1f4854", highway_minor: "#183d48" };
  style.layers = style.layers.filter((l) => ["background", "water"].includes(l.id) || l.id in lines
    || /^label_(city|city_capital|town|village|state)$/.test(l.id));
  for (const l of style.layers) {
    if (l.id === "background") l.paint = { "background-color": "#0e333d" };
    else if (l.id === "water") l.paint = { "fill-color": "#071f27" };
    else if (l.id in lines) l.paint = { ...l.paint, "line-color": lines[l.id], "line-opacity": 1 };
    else l.paint = { "text-color": l.id === "label_state" ? "#9db9c0" : "#f4ece6", "text-halo-color": "#0a2a33", "text-halo-width": 1.4 };
  }
  return style;
}

async function start() {
  const [buffer, joplin, style] = await Promise.all([get("data/homes.bin.gz", unpack), get("data/joplin.json", (r) => r.json()),
    get("https://tiles.openfreemap.org/styles/positron", (r) => r.json())]);
  const phone = matchMedia("(max-width: 800px)").matches;
  const grid = readGrid(buffer), squares = new Squares(grid);
  const map = new maplibregl.Map({ container: "map", style: darken(style), bounds: LOWER_48, fitBoundsOptions: { padding: 20 },
    minZoom: 1.5, maxZoom: 13, maxPitch: 60, canvasContextAttributes: { antialias: true }, attributionControl: { compact: true },
    cooperativeGestures: phone });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }));
  map.addControl(new maplibregl.ScaleControl({ unit: "imperial" }));
  await map.once("style.load");    // don't wait for every basemap tile
  map.addLayer(squares, map.getStyle().layers.find((l) => l.type === "symbol")?.id);

  // Stage one: the fewest squares that hold a share of the homes.
  $("all-squares").textContent = number(grid.info.squares);
  $("none").textContent = `${Math.round(100 * (1 - grid.info.cells / grid.info.squares))}%`;
  function light() {
    const share = Number($("share").value), lit = fewest(grid, share / 100), percent = 100 * lit.squares / grid.info.squares;
    $("area").textContent = `${percent.toFixed(percent < 1 ? 2 : 1)}%`;
    $("share-text").textContent = share === 50 ? "half" : `${share}%`;
    $("share").setAttribute("aria-valuetext", `${share}% of homes`);
    $("squares").textContent = number(lit.squares);
    $("cutoff").textContent = `${number(lit.cutoff)} home${lit.cutoff === 1 ? "" : "s"}`;
    if (!$("empty").hidden) squares.update({ cutoff: lit.cutoff });
  }
  $("share").addEventListener("input", light);
  document.querySelectorAll("[data-share]").forEach((b) => b.addEventListener("click", () => { $("share").value = b.dataset.share; light(); }));
  $("columns").addEventListener("change", () => {
    squares.update({ columns: $("columns").checked });
    map.easeTo({ pitch: $("columns").checked ? 45 : 0, bearing: 0 });
  });

  // Stage two: the tornado's path.
  let center = joplin.home, turn = 0;
  const data = () => {
    const shape = place(joplin.outline, center, turn);
    return { shape, features: { type: "FeatureCollection", features: [
      { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...shape, shape[0]]] } },
      { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: place(joplin.track, center, turn) } }] } };
  };
  const count = (shape) => { const found = under(grid, shape); return { homes: homesInside(found), doubt: doubt(found) }; };
  const about = ({ homes }) => homes < 1 ? "0" : number(tidy(homes));
  map.addSource("path", { type: "geojson", data: data().features });
  map.addLayer({ id: "path-fill", type: "fill", source: "path", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#d8512f", "fill-opacity": 0.45 } });
  map.addLayer({ id: "path-edge", type: "line", source: "path", filter: ["==", ["geometry-type"], "Polygon"], paint: { "line-color": "#ffffff", "line-width": 2 } });
  map.addLayer({ id: "path-track", type: "line", source: "path", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": "#ffffff", "line-width": 1, "line-dasharray": [3, 3] } });
  // The path is thin on screen, so an unseen wider line makes it easy to grab, even with a finger.
  map.addLayer({ id: "path-grab", type: "line", source: "path", paint: { "line-width": 44, "line-opacity": 0 }, layout: { "line-cap": "round" } });
  const reach = Math.max(...joplin.track.map(([x]) => x)) + 2500;    // the turning handle sits just past the east end
  const grip = joplin.track.at(-1), gripAngle = Math.atan2(grip[0], grip[1]) * 180 / Math.PI;
  const gripOffset = [[reach * Math.sin(gripAngle * Math.PI / 180), reach * Math.cos(gripAngle * Math.PI / 180)]];
  const element = Object.assign(document.createElement("div"), { className: "handle", title: "Drag to turn the path" });
  const handle = new maplibregl.Marker({ element, draggable: true });

  function show() {
    const { shape, features } = data(), result = count(shape);
    map.getSource("path").setData(features);
    if (!turning) handle.setLngLat(place(gripOffset, center, turn)[0]);
    $("count").textContent = about(result);
    $("map-count").textContent = `${about(result)} homes`;
    $("here").textContent = about(result);
    $("count-label").textContent = `${tidy(result.homes) === 1 ? "home" : "homes"} in its path here today.`;
    const low = tidy(Math.max(0, result.homes - result.doubt)), high = tidy(result.homes + result.doubt);
    $("range").textContent = high > low ? `Likely between ${number(low)} and ${number(high)}.` : "";
    $("turn").value = turn;
    $("angle").textContent = `${Math.round(turn)}°`;
  }
  let turning = false, queued = false;
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; show(); }); } };
  const keep = (lon, lat) => [Math.min(-66, Math.max(-125.5, lon)), Math.min(49.8, Math.max(24, lat))];
  $("joplin").textContent = about(count(data().shape));
  $("turn").addEventListener("input", () => { turn = Number($("turn").value); soon(); });
  handle.on("dragstart", () => { turning = true; });
  handle.on("drag", () => {
    const { lng, lat } = handle.getLngLat();
    const bearing = Math.atan2((lng - center[0]) * Math.cos(center[1] * Math.PI / 180), lat - center[1]) * 180 / Math.PI;
    turn = Math.round(((bearing - gripAngle + 540) % 360 + 360) % 360 - 180); soon();
  });
  handle.on("dragend", () => { turning = false; show(); });

  function drag(event) {
    if (event.points?.length > 1 || element.contains(event.originalEvent.target)) return;    // two fingers, or the handle
    event.preventDefault();    // move the path and not the map
    const from = event.lngLat, start = center, [move, end] = event.type === "touchstart" ? ["touchmove", "touchend"] : ["mousemove", "mouseup"];
    const follow = (e) => { center = keep(start[0] + e.lngLat.lng - from.lng, start[1] + e.lngLat.lat - from.lat); soon(); };
    map.getCanvas().style.cursor = "grabbing";
    map.on(move, follow);
    map.once(end, () => { map.off(move, follow); map.getCanvas().style.cursor = ""; });
  }
  map.on("mousedown", "path-grab", drag);
  map.on("touchstart", "path-grab", drag);
  map.on("mouseenter", "path-grab", () => { map.getCanvas().style.cursor = "grab"; });
  map.on("mouseleave", "path-grab", () => { map.getCanvas().style.cursor = ""; });

  const go = (to, angle = turn) => { center = keep(...to); turn = angle; show(); map.flyTo({ center, zoom: 9.2, pitch: 0, bearing: 0 }); };
  $("bring").addEventListener("click", () => { const c = map.getCenter(); center = keep(c.lng, c.lat); show(); if (map.getZoom() < 7) go(center); });
  $("return").addEventListener("click", () => { $("places").value = ""; go(joplin.home, 0); });
  for (const name of Object.keys(PLACES)) $("places").add(new Option(name, name));
  $("places").addEventListener("change", () => { if ($("places").value) go(PLACES[$("places").value]); });

  function stage(name) {
    const tornado = name === "tornado";
    $("empty").hidden = tornado; $("tornado").hidden = !tornado;
    $("show-empty").setAttribute("aria-pressed", !tornado); $("show-tornado").setAttribute("aria-pressed", tornado);
    document.querySelectorAll("[data-for]").forEach((s) => { s.hidden = s.dataset.for !== name; });
    document.querySelector(".details").scrollTop = 0;
    for (const id of ["path-fill", "path-edge", "path-track", "path-grab"]) map.setLayoutProperty(id, "visibility", tornado ? "visible" : "none");
    $("map-count").hidden = !tornado;
    if (phone) map.cooperativeGestures[tornado ? "disable" : "enable"]();    // one finger moves the path, not the page
    if (tornado) {
      handle.setLngLat(center).addTo(map); show();
      squares.update({ cutoff: 1, columns: false, faintest: 0.1 });    // a quiet backdrop
      map.flyTo({ center, zoom: 9.2, pitch: 0, bearing: 0 });
    } else {
      handle.remove();
      squares.update({ columns: $("columns").checked, faintest: 0.5 }); light();
      map.fitBounds(LOWER_48, { padding: 20, pitch: $("columns").checked ? 45 : 0, bearing: 0 });
    }
  }
  $("show-empty").addEventListener("click", () => stage("empty"));
  $("show-tornado").addEventListener("click", () => stage("tornado"));
  stage("empty");
  document.querySelectorAll(".intro :disabled").forEach((control) => { control.disabled = false; });
  $("message").textContent = "";
}

start().catch((error) => {
  console.error(error);
  $("message").textContent = "The map didn’t load. Check your connection and reload the page.";
});
