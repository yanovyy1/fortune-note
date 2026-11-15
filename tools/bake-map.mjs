#!/usr/bin/env node
// Bakes the painted map texture the site drapes over the relief.
//
// The whole map is painted once at FULL × FULL pixels from the heightmap (relief, cast shadows,
// occlusion) and the SVG (where the land is dry or grassy, lakes and rivers), then cut into a
// GRID × GRID set of tiles plus one small overview. The site shows the overview and swaps in
// the tiles around the camera as it zooms in.
//
//   node bake-map.mjs                       bake everything into assets/map/tiles/
//   node bake-map.mjs --preview out.png     whole map at low resolution, for a quick look
//   node bake-map.mjs --window 0.7,0.4,0.125 out.png
//                                           one 1024 px window: left, top and width as map
//                                           fractions (0.125 is exactly one tile)

import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const MAP_DIR = path.join(ROOT, 'assets/map');
const OUT_DIR = path.join(MAP_DIR, 'tiles');

const GRID = 8;
const TILE = 1024;
const FULL = GRID * TILE;
const OVERVIEW = 2048;
const QUALITY = 90;
const WORLD = 10; // noise is laid out in the site's world units

// ---------- small maths ----------

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash(ix, iy) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x, y) {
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

// 0..1
function fbm(x, y, octaves) {
  let v = 0;
  let a = 0.5;
  let sum = 0;
  for (let i = 0; i < octaves; i++) {
    v += a * noise(x, y);
    sum += a;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 17.1;
    a *= 0.5;
  }
  return v / sum;
}

// 0..1, sharp crests: eroded rock
function ridged(x, y, octaves) {
  let v = 0;
  let a = 0.5;
  let sum = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(2 * noise(x, y) - 1);
    v += a * n * n;
    sum += a;
    x = x * 2.07 + 11.3;
    y = y * 2.07 + 11.3;
    a *= 0.5;
  }
  return v / sum;
}

// ---------- scalar fields over the map ----------

class Field {
  constructor(w, h, data = new Float32Array(w * h)) {
    this.w = w;
    this.h = h;
    this.data = data;
  }

  // bilinear, u and v are map fractions, samples sit at pixel centres
  at(u, v) {
    const { w, h, data } = this;
    const x = clamp(u * w - 0.5, 0, w - 1);
    const y = clamp(v * h - 0.5, 0, h - 1);
    const x0 = x | 0;
    const y0 = y | 0;
    const x1 = x0 + 1 < w ? x0 + 1 : x0;
    const y1 = y0 + 1 < h ? y0 + 1 : y0;
    const tx = x - x0;
    const ty = y - y0;
    const a = data[y0 * w + x0];
    const b = data[y0 * w + x1];
    const c = data[y1 * w + x0];
    const d = data[y1 * w + x1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  }

  // three box passes, close to a gaussian of the given sigma (in pixels)
  blurred(sigma) {
    const r = Math.max(1, Math.round(sigma * 0.92));
    let src = this.data;
    const { w, h } = this;
    for (let pass = 0; pass < 3; pass++) {
      const tmp = new Float32Array(w * h);
      const dst = new Float32Array(w * h);
      boxPass(src, tmp, w, h, r, 1, w);
      boxPass(tmp, dst, h, w, r, w, 1);
      src = dst;
    }
    return new Field(w, h, src);
  }
}

// running-sum box blur along lines of `len` samples, `lines` of them
function boxPass(src, dst, len, lines, r, step, lineStep) {
  const norm = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[base + clamp(i, 0, len - 1) * step];
    for (let i = 0; i < len; i++) {
      dst[base + i * step] = sum * norm;
      sum += src[base + Math.min(i + r + 1, len - 1) * step] - src[base + Math.max(i - r, 0) * step];
    }
  }
}

function cubic(a, b, c, d, t) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

// Catmull-Rom resample of a vertex grid (samples at 0 and 1) to a pixel grid
function upsampleGrid(grid, n, size) {
  const out = new Field(size, size);
  const row = new Float32Array(4);
  for (let y = 0; y < size; y++) {
    const gy = ((y + 0.5) / size) * (n - 1);
    const y0 = Math.floor(gy);
    const ty = gy - y0;
    for (let x = 0; x < size; x++) {
      const gx = ((x + 0.5) / size) * (n - 1);
      const x0 = Math.floor(gx);
      const tx = gx - x0;
      for (let j = 0; j < 4; j++) {
        const yy = clamp(y0 + j - 1, 0, n - 1) * n;
        row[j] = cubic(
          grid[yy + clamp(x0 - 1, 0, n - 1)],
          grid[yy + clamp(x0, 0, n - 1)],
          grid[yy + clamp(x0 + 1, 0, n - 1)],
          grid[yy + clamp(x0 + 2, 0, n - 1)],
          tx,
        );
      }
      out.data[y * size + x] = cubic(row[0], row[1], row[2], row[3], ty);
    }
  }
  return out;
}

// ---------- inputs ----------

async function loadConfig() {
  const src = await fs.readFile(path.join(ROOT, 'js/map-config.js'), 'utf8');
  return new Function(`${src}; return MAP_CONFIG;`)();
}

async function rasterizeSvg(file, size) {
  const svg = await fs.readFile(file);
  const { data } = await sharp(svg, { density: (72 * size) / 1280, unlimited: true })
    .resize(size, size, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data; // RGBA, not premultiplied
}

// the same heights the site builds: stored relief, with land the SVG paints lifted out of the sea
async function loadHeights(config, mask, maskSize) {
  const meta = JSON.parse(await fs.readFile(path.join(ROOT, config.heightmapMeta), 'utf8'));
  const buf = await fs.readFile(path.join(ROOT, config.heightmap));
  const raw = new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2);
  const n = meta.size;
  if (n < 1024) throw new Error('bake-map expects a heightmap of at least 1024², see obj2heightmap.mjs');
  if (maskSize !== n) throw new Error('land mask must match the heightmap size');
  const scale = config.heightScale;
  const range = meta.maxHeight - meta.minHeight;
  const sea = config.seaLevel * scale;
  const floor = meta.minHeight * scale;
  const band = 0.02 * scale;
  const heights = new Float32Array(n * n);
  for (let i = 0; i < heights.length; i++) {
    let h = (meta.minHeight + (raw[i] / 65535) * range) * scale;
    if (mask[i * 4 + 3] >= 128 && h < sea + band) {
      h = sea + band * (0.25 + (0.75 * (h - floor)) / (sea + band - floor));
    }
    heights[i] = h;
  }
  return { heights, n, sea, peak: heights.reduce((a, b) => Math.max(a, b), -Infinity) };
}

// ---------- precomputed layers ----------

const SUN = (() => {
  const v = [-0.55, 0.7, -0.45];
  const l = Math.hypot(...v);
  return v.map((c) => c / l);
})();

// how deep each point sits in the shadow of the relief towards the sun, 0..1
function castShadows(height, sea) {
  const { w, h } = height;
  const out = new Field(w, h);
  const len = Math.hypot(SUN[0], SUN[2]);
  const dx = SUN[0] / len;
  const dy = SUN[2] / len;
  const pixel = WORLD / w;
  const step = 1.25;
  const rise = 0.62 * step * pixel; // a lowish sun, so the ranges throw readable shadows
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const base = Math.max(height.data[y * w + x], sea);
      let occlusion = 0;
      let px = x;
      let py = y;
      let ray = base;
      for (let i = 0; i < 100; i++) {
        px += dx * step;
        py += dy * step;
        if (px < 0 || py < 0 || px > w - 1 || py > h - 1) break;
        ray += rise;
        const over = height.at((px + 0.5) / w, (py + 0.5) / h) - ray;
        if (over > occlusion) occlusion = over;
      }
      out.data[y * w + x] = sstep(0, 0.022, occlusion);
    }
  }
  return out.blurred(2.2);
}

async function buildLayers() {
  const config = await loadConfig();
  const svgFile = path.join(ROOT, config.src);

  const mask = await rasterizeSvg(svgFile, 1024);
  const { heights, n, sea, peak } = await loadHeights(config, mask, 1024);

  // one texel of blur takes the stair steps out of the coast and the facets out of the sculpt
  const smooth = new Field(n, n, heights).blurred(0.9).data;
  const height = upsampleGrid(smooth, n, 4096);
  // gradient in world units, from the upsampled relief
  const gradX = new Field(4096, 4096);
  const gradZ = new Field(4096, 4096);
  const pixel = WORLD / 4096;
  for (let y = 0; y < 4096; y++) {
    for (let x = 0; x < 4096; x++) {
      const i = y * 4096 + x;
      const xl = x > 0 ? i - 1 : i;
      const xr = x < 4095 ? i + 1 : i;
      const yu = y > 0 ? i - 4096 : i;
      const yd = y < 4095 ? i + 4096 : i;
      gradX.data[i] = (height.data[xr] - height.data[xl]) / ((xr - xl) * pixel || pixel);
      gradZ.data[i] = (height.data[yd] - height.data[yu]) / (((yd - yu) / 4096) * pixel || pixel);
    }
  }

  const height2 = upsampleGrid(smooth, n, 2048);
  const shadow = castShadows(height2, sea);
  // hollows sit below their surroundings, crests above
  const local = height2.blurred(5);
  const wide = height2.blurred(22);
  const hollow = new Field(2048, 2048);
  for (let i = 0; i < hollow.data.length; i++) {
    const h = height2.data[i];
    hollow.data[i] = clamp((local.data[i] - h) * 55 + (wide.data[i] - h) * 9, -1, 1);
  }

  // land silhouette spread outwards: how close the coast is, near and far
  const land = new Field(1024, 1024);
  for (let i = 0; i < land.data.length; i++) land.data[i] = height.at(((i % 1024) + 0.5) / 1024, (Math.floor(i / 1024) + 0.5) / 1024) > sea ? 1 : 0;
  const coastNear = land.blurred(26);
  const coastFar = land.blurred(90);

  // the painted map: softened for local colour, blurred for the regional tint
  const art = [0, 1, 2].map((c) => {
    const f = new Field(1024, 1024);
    for (let i = 0; i < f.data.length; i++) {
      const a = mask[i * 4 + 3] / 255;
      // land the SVG doesn't cover gets a neutral lowland colour
      f.data[i] = (mask[i * 4 + c] / 255) * a + [0.54, 0.545, 0.36][c] * (1 - a);
    }
    return f;
  });
  const artSoft = art.map((f) => f.blurred(2.5));
  const biome = art.map((f) => f.blurred(12));

  // lakes and rivers are the blue strokes of the SVG
  const fine = await rasterizeSvg(svgFile, 4096);
  const lake = new Field(4096, 4096);
  for (let i = 0; i < lake.data.length; i++) {
    const r = fine[i * 4] / 255;
    const g = fine[i * 4 + 1] / 255;
    const b = fine[i * 4 + 2] / 255;
    lake.data[i] = sstep(0.05, 0.14, b - Math.max(r, g)) * (fine[i * 4 + 3] / 255);
  }

  return { sea, peak, height, gradX, gradZ, shadow, hollow, coastNear, coastFar, artSoft, biome, lake: lake.blurred(1.2) };
}

// ---------- painting ----------

const C = {
  meadow: [0.25, 0.33, 0.24],
  meadowLight: [0.37, 0.42, 0.29],
  dry: [0.55, 0.47, 0.34],
  dryLight: [0.71, 0.63, 0.47],
  sand: [0.76, 0.7, 0.56],
  rock: [0.45, 0.46, 0.5],
  rockWarm: [0.56, 0.48, 0.4],
  rockDark: [0.15, 0.15, 0.19],
  snow: [0.87, 0.93, 0.94],
  deep: [0.055, 0.07, 0.105],
  mid: [0.11, 0.165, 0.225],
  teal: [0.16, 0.31, 0.37],
  aqua: [0.33, 0.52, 0.53],
  foam: [0.78, 0.87, 0.88],
  lake: [0.13, 0.31, 0.39],
  lightSun: [1.16, 1.1, 0.98],
  lightShade: [0.27, 0.31, 0.46],
};

const RELIEF = 3.0; // the sculpt is shallow: shade it as if it were this much taller
const STROKE = [Math.cos(0.6), Math.sin(0.6)]; // direction of the brush

// long soft dabs along the brush direction, 0..1
function strokes(x, z, scale) {
  const a = (x * STROKE[0] + z * STROKE[1]) * scale;
  const b = (z * STROKE[0] - x * STROKE[1]) * scale * 4.5;
  return fbm(a, b, 3);
}

const col = new Float32Array(3);
const set = (c, k = 1) => { col[0] = c[0] * k; col[1] = c[1] * k; col[2] = c[2] * k; };
const blend = (c, t, k = 1) => {
  col[0] += (c[0] * k - col[0]) * t;
  col[1] += (c[1] * k - col[1]) * t;
  col[2] += (c[2] * k - col[2]) * t;
};

// crags: sharp crests with hollows between them, 0..1
function crags(x, z) {
  return 0.7 * ridged(x * 15 + 2.7, z * 15, 4) + 0.3 * ridged(x * 44, z * 44 + 6.1, 3);
}

// a height added to the relief only for shading: rolling ground in the lowlands, crags on rock
function bumps(x, z, rock) {
  let b = fbm(x * 9, z * 9, 4) * 0.02 + fbm(x * 26 + 4.2, z * 26, 3) * 0.005 * (1 - rock);
  if (rock > 0.001) b += crags(x, z) * 0.026 * rock;
  return b;
}

// colour of the map at (u, v), written into `col`; `texel` is the pixel size in world units
function paint(L, u, v, texel) {
  const x = u * WORLD;
  const z = v * WORLD;
  const h = L.height.at(u, v);
  const above = h - L.sea;
  const shadow = L.shadow.at(u, v);
  const dab = strokes(x, z, 9);

  if (above < 0) {
    const depth = -above;
    const wobble = (fbm(x * 3, z * 3, 4) - 0.5) * 0.15;
    const near = L.coastNear.at(u, v) + wobble;
    const far = L.coastFar.at(u, v) + wobble;
    set(C.deep);
    blend(C.mid, sstep(0.0, 0.5, far));
    blend(C.teal, 0.85 * sstep(0.22, 0.78, near));
    blend(C.aqua, 0.55 * sstep(0.5, 0.95, near) * sstep(0.017, 0.0, depth));
    // slow, cloudy water and a hint of brushwork
    const swell = fbm(x * 1.3 + 7.1, z * 1.3, 4);
    const k = (0.86 + 0.28 * swell) * (0.95 + 0.1 * dab) * (1 - 0.3 * shadow);
    col[0] *= k; col[1] *= k; col[2] *= k;
    // surf along the shore
    const surf = sstep(0.0045, 0.0, depth) * sstep(0.3, 0.6, fbm(x * 30 + 2.1, z * 30, 3));
    blend(C.foam, surf * 0.6);
    return;
  }

  const gx = L.gradX.at(u, v);
  const gz = L.gradZ.at(u, v);
  const slope = Math.hypot(gx, gz);
  const b0 = fbm(x * 9, z * 9, 4);
  const rock = sstep(0.35, 0.9, slope + (b0 - 0.5) * 0.4);

  const e = Math.max(texel, WORLD / FULL);
  const bump = bumps(x, z, rock);
  const bx = (bumps(x + e, z, rock) - bump) / e;
  const bz = (bumps(x, z + e, rock) - bump) / e;
  let nx = -(gx * RELIEF + bx);
  let nz = -(gz * RELIEF + bz);
  const nl = 1 / Math.hypot(nx, 1, nz);
  nx *= nl;
  nz *= nl;
  const diff = nx * SUN[0] + nl * SUN[1] + nz * SUN[2];

  // organic edges: everything sampled from the painted map is nudged by a slow warp
  const wu = u + (fbm(x * 5 + 3.3, z * 5, 3) - 0.5) * 0.006;
  const wv = v + (fbm(x * 5, z * 5 + 8.1, 3) - 0.5) * 0.006;
  const br = L.biome[0].at(wu, wv);
  const bg = L.biome[1].at(wu, wv);
  const variation = fbm(x * 14, z * 14, 4);
  const edge = (variation - 0.5) * 0.05;
  const dry = sstep(-0.015, 0.045, br - bg + edge);

  // ground: meadow or dry steppe, tinted by the painted map and dabbed by the brush
  const fineDab = strokes(x + 31.7, z, 34);
  const tone = clamp(0.25 + variation * 0.5 + (dab - 0.5) * 0.9 + (fineDab - 0.5) * 0.5, 0, 1);
  for (let c = 0; c < 3; c++) {
    const meadow = C.meadow[c] + (C.meadowLight[c] - C.meadow[c]) * tone;
    const steppe = C.dry[c] + (C.dryLight[c] - C.dry[c]) * tone;
    col[c] = meadow + (steppe - meadow) * dry;
  }
  const ar = L.artSoft[0].at(wu, wv);
  const ag = L.artSoft[1].at(wu, wv);
  const ab = L.artSoft[2].at(wu, wv);
  col[0] += (ar * 0.8 - col[0]) * 0.22;
  col[1] += (ag * 0.8 - col[1]) * 0.22;
  col[2] += (ab * 0.8 - col[2]) * 0.22;

  const beach = (1 - sstep(0.003, 0.012, above + (variation - 0.5) * 0.008)) * (1 - rock);
  blend(C.sand, beach * 0.85, (0.92 + 0.16 * dab) * (0.72 + 0.28 * sstep(0.0, 0.003, above)));

  // rock: layered strata, warmer in dry country
  if (rock > 0.001) {
    // paler on the crests of the crags, darker in the hollows between them
    const strata = sstep(0.15, 0.75, 0.5 * fbm(x * 8 + 9.1, z * 8, 4) + 0.5 * crags(x, z));
    const k = 0.92 + 0.16 * dab;
    const rr = (C.rockDark[0] + (C.rock[0] + (C.rockWarm[0] - C.rock[0]) * dry * 0.6 - C.rockDark[0]) * strata) * k;
    const rg = (C.rockDark[1] + (C.rock[1] + (C.rockWarm[1] - C.rock[1]) * dry * 0.6 - C.rockDark[1]) * strata) * k;
    const rb = (C.rockDark[2] + (C.rock[2] + (C.rockWarm[2] - C.rock[2]) * dry * 0.6 - C.rockDark[2]) * strata) * k;
    col[0] += (rr - col[0]) * rock;
    col[1] += (rg - col[1]) * rock;
    col[2] += (rb - col[2]) * rock;
  }

  const snowLine = h + (b0 - 0.5) * L.peak * 0.3 + (dab - 0.5) * L.peak * 0.08;
  blend(C.snow, sstep(L.peak * 0.4, L.peak * 0.6, snowLine) * (1 - rock * 0.5));

  // light: sun and sky, the shadow the ranges throw, and darker hollows
  const hollow = L.hollow.at(u, v);
  const lit = sstep(-0.2, 0.8, diff) * (1 - 0.62 * shadow);
  const occl = 1 - 0.38 * clamp(hollow, 0, 1) + 0.12 * clamp(-hollow, 0, 1);
  col[0] *= (C.lightShade[0] + (C.lightSun[0] - C.lightShade[0]) * lit) * occl;
  col[1] *= (C.lightShade[1] + (C.lightSun[1] - C.lightShade[1]) * lit) * occl;
  col[2] *= (C.lightShade[2] + (C.lightSun[2] - C.lightShade[2]) * lit) * occl;
  const glint = Math.pow(Math.max(diff, 0), 6) * 0.14 * sstep(0.2, 0.6, slope) * (1 - shadow);
  col[0] += C.snow[0] * glint; col[1] += C.snow[1] * glint; col[2] += C.snow[2] * glint;

  const lake = L.lake.at(u, v);
  if (lake > 0.001) blend(C.lake, lake, 0.9 + 0.2 * variation);
}

// renders the square [u0, u0 + span] × [v0, v0 + span] at size × size; returns RGB bytes and
// the share of the pixels that are land
function render(L, u0, v0, span, size) {
  const out = Buffer.alloc(size * size * 3);
  const texel = (span * WORLD) / size;
  let landPixels = 0;
  for (let y = 0; y < size; y++) {
    const v = v0 + ((y + 0.5) / size) * span;
    for (let x = 0; x < size; x++) {
      const u = u0 + ((x + 0.5) / size) * span;
      paint(L, u, v, texel);
      const o = (y * size + x) * 3;
      // a touch of ordered grain keeps the smooth sea from banding once it is compressed
      const grain = (hash(x + 3, y + 11) - 0.5) / 255;
      out[o] = clamp(Math.round((col[0] + grain) * 255), 0, 255);
      out[o + 1] = clamp(Math.round((col[1] + grain) * 255), 0, 255);
      out[o + 2] = clamp(Math.round((col[2] + grain) * 255), 0, 255);
      if (L.height.at(u, v) > L.sea) landPixels++;
    }
  }
  return { rgb: out, land: landPixels / (size * size) };
}

const image = (rgb, size) => sharp(rgb, { raw: { width: size, height: size, channels: 3 } });

// ---------- commands ----------

async function main() {
  const args = process.argv.slice(2);
  const started = Date.now();
  const L = await buildLayers();
  console.log(`layers ready in ${((Date.now() - started) / 1000).toFixed(1)} s`);

  if (args[0] === '--preview') {
    const size = Number(args[2]) || 1536;
    await image(render(L, 0, 0, 1, size).rgb, size).png().toFile(args[1]);
    return;
  }
  if (args[0] === '--window') {
    const [u0, v0, span] = args[1].split(',').map(Number);
    await image(render(L, u0, v0, span, TILE).rgb, TILE).png().toFile(args[2]);
    return;
  }

  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(OUT_DIR, { recursive: true });
  const overview = Buffer.alloc(OVERVIEW * OVERVIEW * 3);
  const cell = OVERVIEW / GRID;
  const tiles = [];
  let bytes = 0;
  for (let row = 0; row < GRID; row++) {
    for (let column = 0; column < GRID; column++) {
      const { rgb, land } = render(L, column / GRID, row / GRID, 1 / GRID, TILE);
      const small = await image(rgb, TILE).resize(cell, cell, { kernel: 'lanczos3' }).raw().toBuffer();
      for (let y = 0; y < cell; y++) {
        small.copy(overview, ((row * cell + y) * OVERVIEW + column * cell) * 3, y * cell * 3, (y + 1) * cell * 3);
      }
      // open sea is smooth enough for the overview alone
      if (land > 0.002) {
        const name = `z2_${row}_${column}.webp`;
        const info = await image(rgb, TILE).webp({ quality: QUALITY, effort: 5 }).toFile(path.join(OUT_DIR, name));
        bytes += info.size;
        tiles.push([row, column]);
      }
      process.stdout.write(`\rtile ${row * GRID + column + 1}/${GRID * GRID}`);
    }
  }
  const info = await image(overview, OVERVIEW).webp({ quality: QUALITY + 4, effort: 5 }).toFile(path.join(OUT_DIR, 'z1.webp'));
  bytes += info.size;
  // the version lets the site ask for fresh files after a new bake
  const manifest = { grid: GRID, version: Date.now().toString(36), overview: 'z1.webp', tiles };
  await fs.writeFile(path.join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest)}\n`);
  console.log(`\n${tiles.length} tiles + overview, ${(bytes / 1048576).toFixed(1)} MB, ${((Date.now() - started) / 1000).toFixed(0)} s`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
