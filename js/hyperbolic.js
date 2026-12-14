// Hyperbolic geometry on the Poincaré ball (curvature -1), in any dimension.
//
// Points are stored as one flat Float64Array: point i occupies
// coords[i*dim] ... coords[i*dim + dim - 1].
//
// The formulas match poincare_translation in the CPM code (c = 1),
// so re-centering here gives the same coordinates as the Python code.

/** Euclidean norm of point i. */
export function norm(coords, i, dim) {
  let s = 0;
  for (let k = 0; k < dim; k++) s += coords[i * dim + k] ** 2;
  return Math.sqrt(s);
}

/** Hyperbolic distance from point i to the origin: d = 2 artanh(|x|). */
export function distanceToOrigin(coords, i, dim) {
  return 2 * Math.atanh(Math.min(norm(coords, i, dim), 1 - 1e-12));
}

/** Hyperbolic distance between points i and j. */
export function distance(coords, i, j, dim) {
  let diff = 0, ni = 0, nj = 0;
  for (let k = 0; k < dim; k++) {
    const a = coords[i * dim + k], b = coords[j * dim + k];
    diff += (a - b) ** 2; ni += a * a; nj += b * b;
  }
  return Math.acosh(1 + (2 * diff) / ((1 - ni) * (1 - nj)));
}

/**
 * Möbius addition v ⊕ x for every point x in `coords`. Returns a new array.
 *
 *   v ⊕ x = ((1 + 2<v,x> + |x|²) v + (1 - |v|²) x) / (1 + 2<v,x> + |v|²|x|²)
 *
 * This is an isometry of the ball that sends the origin to v.
 * Passing v = -p therefore moves point p to the origin.
 */
export function mobiusAdd(v, coords, dim) {
  const n = coords.length / dim;
  const out = new Float64Array(coords.length);
  let vsq = 0;
  for (let k = 0; k < dim; k++) vsq += v[k] * v[k];

  for (let i = 0; i < n; i++) {
    let xsq = 0, xv = 0;
    for (let k = 0; k < dim; k++) {
      const x = coords[i * dim + k];
      xsq += x * x; xv += x * v[k];
    }
    const a = 1 + 2 * xv + xsq;            // coefficient of v
    const b = 1 - vsq;                     // coefficient of x
    const denom = 1 + 2 * xv + vsq * xsq;
    for (let k = 0; k < dim; k++) {
      out[i * dim + k] = (a * v[k] + b * coords[i * dim + k]) / denom;
    }
  }
  return out;
}

/**
 * The point a fraction t of the way along the geodesic from the origin to p
 * (t = 0 gives the origin, t = 1 gives p). Geodesics through the origin are
 * straight lines; hyperbolic distance grows linearly in t.
 */
export function geodesicFromOrigin(p, t) {
  const r = Math.hypot(...p);
  if (r === 0) return p.map(() => 0);
  const s = Math.tanh(t * Math.atanh(Math.min(r, 1 - 1e-12))) / r;
  return p.map((x) => x * s);
}

/**
 * Coordinates after moving point p a fraction t of the way to the origin.
 * At t = 1, p sits exactly at the origin. Used for the re-centering animation.
 */
export function recentre(coords, p, t, dim) {
  const q = geodesicFromOrigin(p, t);
  return mobiusAdd(q.map((x) => -x), coords, dim);
}

/** Coordinates of point i as a plain array. */
export function pointAt(coords, i, dim) {
  return Array.from(coords.subarray(i * dim, (i + 1) * dim));
}
