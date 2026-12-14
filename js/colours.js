// Colour scales for the viewer.
//
// Categorical: colourblind-friendly colours with no repeats, Okabe-Ito first,
// then Paul Tol's "muted" and "light" schemes (24 colours in total). If a field
// has more categories than that, extra colours are spread evenly around the hue circle.
// Continuous: viridis (perceptually uniform, colourblind-friendly).

const CATEGORICAL = [
  // Okabe-Ito (black omitted: it marks the centre cell)
  "#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7",
  // Tol muted
  "#332288", "#88CCEE", "#44AA99", "#117733", "#999933", "#DDCC77", "#CC6677", "#882255", "#AA4499",
  // Tol light
  "#77AADD", "#EE8866", "#EEDD88", "#FFAABB", "#99DDFF", "#44BB99", "#BBCC33", "#AAAA00",
];

export const MISSING = "#BBBBBB";

/** n distinct colours as hex strings. */
export function categoricalPalette(n) {
  const out = CATEGORICAL.slice(0, n);
  for (let i = out.length; i < n; i++) {
    const hue = (i * 137.508) % 360;  // golden-angle spacing keeps neighbours distinct
    out.push(`hsl(${hue.toFixed(0)}, 55%, 55%)`);
  }
  return out;
}

// Viridis, sampled at 9 evenly spaced stops (matplotlib values).
const VIRIDIS = [
  [68, 1, 84], [71, 44, 122], [59, 81, 139], [44, 113, 142], [33, 144, 141],
  [39, 173, 129], [92, 200, 99], [170, 220, 50], [253, 231, 37],
];

/** Viridis colour for t in [0, 1], as [r, g, b] in 0..1. */
export function viridis(t) {
  t = Math.min(1, Math.max(0, t));
  const x = t * (VIRIDIS.length - 1);
  const i = Math.min(Math.floor(x), VIRIDIS.length - 2);
  const f = x - i;
  return VIRIDIS[i].map((c, k) => (c + f * (VIRIDIS[i + 1][k] - c)) / 255);
}

/** CSS linear-gradient string for the colour bar. */
export function viridisGradient() {
  return `linear-gradient(to right, ${VIRIDIS.map((c) => `rgb(${c.join(",")})`).join(", ")})`;
}

/**
 * Display range for a continuous field: 1st to 99th percentile, so a few
 * extreme cells do not wash out the scale. Missing values are ignored.
 */
export function robustRange(values) {
  const v = values.filter((x) => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return [0, 1];
  const q = (p) => v[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))];
  let lo = q(0.01), hi = q(0.99);
  if (hi <= lo) { lo = v[0]; hi = v[v.length - 1]; }
  if (hi <= lo) hi = lo + 1;
  return [lo, hi];
}
