// Common to the offline painter and the live mesh. Coordinates are relative
// to the north-west corner, in the same world units as the height samples.
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export function sstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function hash(ix, iy) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

// Linear interpolation on alternating diagonals gives stone flat faces.
function plane(x, z) {
  const i = Math.floor(x), j = Math.floor(z);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  const u = x - i, v = z - j;
  const twist = a - b - c + d;
  return a + (b - a) * u + (c - a) * v + twist * (a + d > b + c ? Math.min(u, v) : Math.max(0, u + v - 1));
}

// Fold intersecting, tilted beds of rock into broad caps and sharp clefts.
// Vary their spacing along the ridge so parallel faces break up into spurs.
export function facets(x, z, h) {
  const p = x + 0.023 * noise(x * 7, z * 6) + h * 0.18;
  const q = z + 0.021 * noise(x * 6 + 13, z * 7) - h * 0.12;
  const a = Math.abs(plane(14 * p + 5 * q, 8 * q - 2 * p) - 0.55);
  const b = Math.abs(plane(10 * p - 6 * q, 11 * q + 8 * p) - 0.54);
  const cap = noise(6 * p + 34, 7 * q);
  return Math.min(0.35 + cap * 0.22, a * 1.65 + b * 0.55) - 0.95 * b + 0.38 * cap - 0.31;
}

export function sculpt(heights, n, worldSize, sea) {
  const out = heights.slice();
  const dx = worldSize / (n - 1);
  for (let z = 2; z < n - 2; z++) {
    for (let x = 2; x < n - 2; x++) {
      const i = z * n + x;
      const h = heights[i];
      if (h <= sea + 0.018) continue;
      // Both ends of a shoreline edge are bilinearly resampled. Protect
      // their entire footprint, including steep cliffs right at the sea.
      let coastal = false;
      for (let j = i - 2 * n; j <= i + 2 * n && !coastal; j += n) {
        for (let k = j - 2; k <= j + 2; k++) {
          if (heights[k] <= sea + 0.001) { coastal = true; break; }
        }
      }
      if (coastal) continue;
      const slope = Math.hypot(heights[i + 1] - heights[i - 1], heights[i + n] - heights[i - n]) / (2 * dx);
      const stone = sstep(0.25, 0.85, slope + Math.max(0, h - 0.05) * 4);
      const weight = sstep(0.018, 0.065, h - sea);
      out[i] += weight * (0.17 * Math.max(h, 0) + stone * 0.046 * facets(x * dx, z * dx, h));
    }
  }
  return out;
}
