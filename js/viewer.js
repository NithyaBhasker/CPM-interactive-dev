// Interactive Poincaré ball viewer for CPM embeddings.
//
// What it does:
//   - draws the embedding in the Poincaré disk (2D) or ball (3D), as trained (not re-centred);
//   - marks the suggested root cells with rings; clicking one (or its button) moves that
//     cell to the centre;
//   - clicking any cell moves it to the centre along a hyperbolic geodesic (Möbius translation);
//   - colours cells by any exported field (cell type, pseudotime, gene expression, ...).
//
// The hyperbolic maths lives in hyperbolic.js; this file only handles drawing and interaction.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import * as H from "./hyperbolic.js";
import { categoricalPalette, viridis, viridisGradient, robustRange, MISSING } from "./colours.js";

const ANIMATION_MS = 900;
const PICK_RADIUS_PX = 8;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
  data: null,        // the loaded dataset JSON
  dim: 2,            // dimension currently shown
  raw: null,         // coordinates as trained (Float64Array)
  coords: null,      // coordinates currently shown (Float64Array)
  origin: null,      // where the trained embedding's origin currently sits (for "Original view")
  centre: -1,        // index of the cell at the centre; -1 = original (trained) view
  field: 0,          // index into data.fields used for colouring
  animating: false,
  spread: 1,         // display-only boundary spread (1 = standard Poincaré ball)
};

// ---------------------------------------------------------------------------
// Scene setup
// ---------------------------------------------------------------------------

const canvasBox = document.getElementById("canvas-box");
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setClearColor(0xffffff);
canvasBox.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// Round point sprites.
function discTexture(size = 64) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 1, 0, 2 * Math.PI);
  g.fillStyle = "#fff";
  g.fill();
  return new THREE.CanvasTexture(c);
}

const pointMaterial = new THREE.PointsMaterial({
  size: 5, sizeAttenuation: false, vertexColors: true,
  map: discTexture(), alphaTest: 0.5,
});
const points = new THREE.Points(new THREE.BufferGeometry(), pointMaterial);
scene.add(points);

// Markers. Suggested roots are black rings with a white halo: solid for the first,
// dashed for any further ones so they can be told apart. The cell currently at the
// centre gets a thin grey ring.
const ROOT_STYLES = [{ dash: [] }, { dash: [7, 5] }];

function ringTexture(colour, width, halo, dash = [], size = 64) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const r = size / 2 - width - 2;
  if (halo) {
    g.beginPath(); g.arc(size / 2, size / 2, r, 0, 2 * Math.PI);
    g.lineWidth = width + 4; g.strokeStyle = "#fff"; g.stroke();
  }
  g.setLineDash(dash);
  g.beginPath(); g.arc(size / 2, size / 2, r, 0, 2 * Math.PI);
  g.lineWidth = width; g.strokeStyle = colour; g.stroke();
  return new THREE.CanvasTexture(c);
}
function marker(texture, scale) {
  const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, sizeAttenuation: false, depthTest: false }));
  m.scale.set(scale, scale, 1);
  m.renderOrder = 1;
  scene.add(m);
  return m;
}
let rootMarkers = [];                          // one per suggested root, rebuilt per dataset
const centreMarker = marker(ringTexture("#666", 5, false), 0.02);

// Boundary of the disk / ball.
const boundary = new THREE.Group();
scene.add(boundary);

function circle(rotX = 0, rotY = 0, color = 0x555555) {
  const pts = [];
  for (let k = 0; k <= 128; k++) {
    const a = (k / 128) * 2 * Math.PI;
    pts.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0));
  }
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
                              new THREE.LineBasicMaterial({ color }));
  line.rotation.set(rotX, rotY, 0);
  return line;
}

function drawBoundary(dim) {
  boundary.clear();
  if (dim === 2) {
    boundary.add(circle());
  } else {
    boundary.add(new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 32),
      new THREE.MeshBasicMaterial({ color: 0x8899aa, transparent: true, opacity: 0.06, depthWrite: false }),
    ));
    boundary.add(circle(0, 0, 0xaaaaaa), circle(Math.PI / 2, 0, 0xaaaaaa), circle(0, Math.PI / 2, 0xaaaaaa));
  }
}

function resetCamera(dim) {
  if (dim === 2) camera.position.set(0, 0, 3.6);
  else camera.position.set(2.3, 1.5, 2.4);
  camera.up.set(0, 1, 0);
  controls.target.set(0, 0, 0);
  controls.enableRotate = dim === 3;
  controls.update();
}

function resize() {
  const { clientWidth: w, clientHeight: h } = canvasBox;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);

// ---------------------------------------------------------------------------
// Drawing the data
// ---------------------------------------------------------------------------

function nCells() { return state.coords.length / state.dim; }

/** Copy state.coords into the GPU buffer (z = 0 in 2D). */
/**
 * Display position of cell i. With boundary spread k > 1, the cell keeps its direction
 * from the centre but is drawn at radius tanh(d / 2k), d = its hyperbolic distance to the
 * centre: the Poincaré ball of a space with curvature -1/k². This spreads out cells
 * crowded against the boundary; order by distance from the centre is unchanged.
 * Display only: hover distances and all maths use the true coordinates.
 */
function displayPoint(i) {
  const d = state.dim, c = H.pointAt(state.coords, i, d);
  if (state.spread !== 1) {
    const r = Math.hypot(...c);
    if (r > 0) {
      const s = Math.tanh(Math.atanh(Math.min(r, 1 - 1e-12)) / state.spread) / r;
      for (let k = 0; k < d; k++) c[k] *= s;
    }
  }
  return [c[0], c[1], d === 3 ? c[2] : 0];
}

function updatePositions() {
  const n = nCells();
  const pos = points.geometry.getAttribute("position");
  for (let i = 0; i < n; i++) pos.setXYZ(i, ...displayPoint(i));
  pos.needsUpdate = true;
  points.geometry.computeBoundingSphere();
  const place = (m, i) => m.position.set(...displayPoint(i));
  state.data.roots.forEach((r, k) => place(rootMarkers[k], r.index));
  centreMarker.visible = state.centre >= 0 && rootOf(state.centre) < 0;
  if (centreMarker.visible) place(centreMarker, state.centre);
}

/** Gene fields are stored in separate files; fetch one the first time it is selected. */
async function ensureValues(field) {
  if (field.file && !field.values) {
    field.values = (await (await fetch(`data/${field.file}`)).json()).values;
  }
}

/** Colours for a categorical field: distinct hues, or viridis steps if the categories are ordered. */
function categoryColours(field) {
  const k = field.categories.length;
  if (field.colours) return field.colours.map((c) => new THREE.Color(c));   // paper colours
  if (field.ordered) return field.categories.map((_, i) => new THREE.Color(...viridis(k > 1 ? i / (k - 1) : 0.5)));
  return categoricalPalette(k).map((c) => new THREE.Color(c));
}

async function updateColours() {
  const field = state.data.fields[state.field];
  await ensureValues(field);
  const col = points.geometry.getAttribute("color");
  const n = nCells();
  const tmp = new THREE.Color();

  if (field.kind === "categorical") {
    const palette = categoryColours(field);
    for (let i = 0; i < n; i++) col.setXYZ(i, ...palette[field.codes[i]].toArray());
    drawCategoricalLegend(field, palette);
  } else {
    const [lo, hi] = robustRange(field.values);
    const missing = tmp.set(MISSING).toArray();
    for (let i = 0; i < n; i++) {
      const v = field.values[i];
      col.setXYZ(i, ...(v === null ? missing : viridis((v - lo) / (hi - lo))));
    }
    drawContinuousLegend(field, lo, hi);
  }
  col.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Re-centering
// ---------------------------------------------------------------------------

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/**
 * Animate the point p (any point of the ball) to the centre along the geodesic.
 * The trained embedding's origin is moved along with the cells, so "Original view"
 * can always undo the moves. `done` runs at the end.
 */
function animateToCentre(p, done) {
  if (state.animating) return;
  const start = state.coords, origin0 = Float64Array.from(state.origin);
  state.animating = true;
  const t0 = performance.now();

  function step(now) {
    const t = Math.min(1, (now - t0) / ANIMATION_MS);
    state.coords = H.recentre(start, p, ease(t), state.dim);
    state.origin = H.recentre(origin0, p, ease(t), state.dim);
    if (t === 1) {
      state.animating = false;
      done();
      updatePositions();
      updateInfo();
      return;
    }
    updatePositions();
    requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

/** Index into data.roots if cell i is a suggested root, else -1. */
function rootOf(i) { return state.data.roots.findIndex((r) => r.index === i); }

/** Click on a cell: move it to the centre. */
function centreOnCell(i) {
  if (rootOf(i) >= 0) return centreOnRoot(rootOf(i));
  animateToCentre(H.pointAt(state.coords, i, state.dim), () => { state.centre = i; });
}

/** Move suggested root k to the centre; end on the exact view used in the paper figures. */
function centreOnRoot(k) {
  const r = state.data.roots[k].index, d = state.dim;
  const p = H.pointAt(state.raw, r, d);
  animateToCentre(H.pointAt(state.coords, r, d), () => {
    // Composing Möbius translations can leave a rigid rotation; snap to the exact root view.
    state.coords = H.recentre(state.raw, p, 1, d);
    state.origin = H.recentre(new Float64Array(d), p, 1, d);
    state.centre = r;
  });
}

/** Back to the embedding as trained. */
function originalView() {
  animateToCentre(Array.from(state.origin), () => {
    state.coords = state.raw;
    state.origin = new Float64Array(state.dim);
    state.centre = -1;
  });
}

// ---------------------------------------------------------------------------
// Picking (nearest cell on screen to the mouse)
// ---------------------------------------------------------------------------

const v3 = new THREE.Vector3();

function pick(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  const mx = event.clientX - rect.left, my = event.clientY - rect.top;
  const pos = points.geometry.getAttribute("position");
  let best = -1, bestDepth = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v3.fromBufferAttribute(pos, i).project(camera);
    const sx = (v3.x + 1) / 2 * rect.width, sy = (1 - v3.y) / 2 * rect.height;
    if ((sx - mx) ** 2 + (sy - my) ** 2 <= PICK_RADIUS_PX ** 2 && v3.z < bestDepth) {
      best = i; bestDepth = v3.z;   // frontmost cell under the cursor
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Panel: legend, tooltip, info
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);

function labelOf(i) {
  const f = state.data.fields.find((x) => x.kind === "categorical");
  return f ? f.categories[f.codes[i]] : "";
}

function formatValue(field, i) {
  if (field.kind === "categorical") return field.categories[field.codes[i]];
  const v = field.values[i];
  return v === null ? "n/a" : v.toFixed(3);
}

function drawCategoricalLegend(field, palette) {
  const counts = new Array(field.categories.length).fill(0);
  field.codes.forEach((c) => counts[c]++);
  $("legend").innerHTML = field.categories.map((c, k) =>
    `<div class="legend-row"><span class="swatch" style="background:#${palette[k].getHexString()}"></span>` +
    `${c} <span class="muted">(${counts[k]})</span></div>`).join("");
}

function drawContinuousLegend(field, lo, hi) {
  $("legend").innerHTML =
    `<div class="colourbar" style="background:${viridisGradient()}"></div>` +
    `<div class="colourbar-labels"><span>${lo.toFixed(2)}</span><span>${hi.toFixed(2)}</span></div>` +
    `<div class="muted">${field.unit ? field.unit + "; " : ""}scale clipped to 1st–99th percentile</div>`;
}

function updateInfo() {
  const i = state.centre, k = rootOf(i);
  $("centre-info").textContent = i < 0 ? "Showing the embedding as trained."
    : `Centre: cell ${i} (${labelOf(i)})` + (k >= 0 ? `, suggested root: ${state.data.roots[k].name}` : "");
  $("original-view").disabled = i < 0;
}

/** One button and legend entry per suggested root. */
function buildRootControls() {
  const svgRing = ({ dash }) =>
    `<svg width="13" height="13" viewBox="0 0 64 64" style="vertical-align:-2px"><circle cx="32" cy="32" r="24" ` +
    `fill="none" stroke="#000" stroke-width="9" stroke-dasharray="${dash.join(" ")}"/></svg>`;

  $("root-buttons").innerHTML = state.data.roots.map((r, k) =>
    `<button data-root="${k}" title="${r.note || ""}">${svgRing(ROOT_STYLES[k % ROOT_STYLES.length])} ` +
    `Centre on ${r.name}</button>`).join("");
  for (const b of document.querySelectorAll("#root-buttons button")) {
    b.addEventListener("click", () => centreOnRoot(+b.dataset.root));
  }
  $("root-notes").innerHTML = state.data.roots.filter((r) => r.note)
    .map((r) => `<div>${r.name}: ${r.note}</div>`).join("");

  rootMarkers.forEach((m) => scene.remove(m));
  rootMarkers = state.data.roots.map((_, k) => marker(ringTexture("#000", 6, true, ROOT_STYLES[k % ROOT_STYLES.length].dash), 0.028));
}

function showTooltip(event, i) {
  const tip = $("tooltip");
  if (i < 0) { tip.style.display = "none"; return; }
  const field = state.data.fields[state.field];
  const d = H.distanceToOrigin(state.coords, i, state.dim);
  const showField = field !== state.data.fields.find((x) => x.kind === "categorical") && (field.values || field.codes);
  tip.innerHTML =
    `<b>cell ${i}</b> · ${labelOf(i)}${rootOf(i) >= 0 ? " · suggested root: " + state.data.roots[rootOf(i)].name : ""}<br>` +
    (showField ? `${field.name}: ${formatValue(field, i)}<br>` : "") +
    `hyperbolic distance to centre: ${d.toFixed(3)}`;
  tip.style.left = `${event.clientX + 14}px`;
  tip.style.top = `${event.clientY + 14}px`;
  tip.style.display = "block";
}

// ---------------------------------------------------------------------------
// Loading datasets
// ---------------------------------------------------------------------------

function setDimension(dim) {
  state.dim = dim;
  state.raw = Float64Array.from(state.data.embeddings[dim].flat());
  state.coords = state.raw;                  // open on the embedding as trained
  state.origin = new Float64Array(dim);
  state.centre = -1;

  const n = nCells();
  points.geometry.dispose();
  points.geometry = new THREE.BufferGeometry();
  points.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  points.geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3), 3));

  for (const b of document.querySelectorAll("#dims button")) b.classList.toggle("active", +b.dataset.dim === dim);
  drawBoundary(dim);
  resetCamera(dim);
  updatePositions();
  updateColours();
  updateInfo();
}

async function loadDataset(file) {
  $("description").textContent = "Loading …";
  state.data = await (await fetch(`data/${file}`)).json();
  // Colour field to start with: the dataset's default (e.g. lineage group), else the first.
  state.field = Math.max(0, state.data.fields.findIndex((f) => f.name === state.data.default_field));

  const n = state.data.fields[0].codes.length;
  const size = n > 50000 ? 2 : n > 5000 ? 3.5 : 5;     // smaller points for larger datasets
  pointMaterial.size = size;
  $("point-size").value = size;

  $("description").textContent = state.data.description;
  $("field").innerHTML = state.data.fields.map((f, k) => `<option value="${k}">${f.name}</option>`).join("");
  $("field").value = state.field;

  const dims = Object.keys(state.data.embeddings).map(Number).sort();
  $("dims").innerHTML = dims.map((d) => `<button data-dim="${d}">${d}D</button>`).join("");
  for (const b of document.querySelectorAll("#dims button")) {
    b.addEventListener("click", () => !state.animating && setDimension(+b.dataset.dim));
  }
  buildRootControls();
  setDimension(dims[dims.length - 1]);   // open in the highest available dimension
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

let down = null;
renderer.domElement.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener("pointerup", (e) => {
  const isClick = down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5 && e.button === 0;
  down = null;
  if (!isClick || state.animating) return;
  const i = pick(e);
  if (i >= 0 && i !== state.centre) centreOnCell(i);
});
let hoverPending = false;
renderer.domElement.addEventListener("pointermove", (e) => {
  if (down || state.animating || hoverPending) return;
  hoverPending = true;
  requestAnimationFrame(() => { hoverPending = false; showTooltip(e, pick(e)); });
});
renderer.domElement.addEventListener("pointerleave", () => { $("tooltip").style.display = "none"; });

$("field").addEventListener("change", (e) => { state.field = +e.target.value; updateColours(); });
$("original-view").addEventListener("click", originalView);
$("point-size").addEventListener("input", (e) => { pointMaterial.size = +e.target.value; });
$("spread").addEventListener("input", (e) => {
  state.spread = +e.target.value;
  $("spread-value").textContent = state.spread === 1 ? "off (standard Poincaré ball)" : `×${state.spread}`;
  updatePositions();
});
$("reset-camera").addEventListener("click", () => resetCamera(state.dim));

const manifest = await (await fetch("data/manifest.json")).json();
$("dataset").innerHTML = manifest.map((m) => `<option value="${m.file}">${m.title}</option>`).join("");
$("dataset").addEventListener("change", (e) => loadDataset(e.target.value));

resize();
await loadDataset(manifest[0].file);

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});
