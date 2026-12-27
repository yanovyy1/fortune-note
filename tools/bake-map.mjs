#!/usr/bin/env node
// Bakes the painted map texture the site drapes over the relief.
//
// Tiles are painted in world coordinates from the heightmap and SVG. Workers
// share the relief, shadows and biome masks. Only the overview covers open sea.
//
//   node bake-map.mjs                       bake everything into assets/map/tiles/
//   node bake-map.mjs --preview out.png     whole map at low resolution, for a quick look
//   node bake-map.mjs --window 0.7,0.4,0.0625 out.png
//                                           one 1024 px window: left, top and width as map
//                                           fractions (0.0625 is exactly one tile)

import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { availableParallelism } from 'node:os';
import { Worker, workerData, parentPort } from 'node:worker_threads';

import { clamp, sstep, hash, noise, facets, sculpt } from '../js/sculpt.mjs';

import { ROOT, loadConfig, loadHeights, rasterizeSvg } from './map-source.mjs';
const MAP_DIR = path.join(ROOT, 'assets/map');
const OUT_DIR = path.join(MAP_DIR, 'tiles');

const GRID = 16;
const TILE = 1024;
const BORDER = 8;
const FULL = GRID * TILE;
const OVERVIEW = 3072;
const QUALITY = 90;
const WORLD = 10; // noise is laid out in the site's world units

// ---------- small maths ----------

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

  // Match the site's single 3x3 pass on land. Keep the original soft
  // coastline exactly where it was, including the small offshore islands.
  const coast = new Field(n, n, heights).blurred(0.9).data;
  const smooth = heights.slice();
  for (let i = n + 1; i < smooth.length - n - 1; i++) {
    if (i % n === 0 || i % n === n - 1) continue;
    let sum = 0;
    for (let j = i - n; j <= i + n; j += n) sum += heights[j - 1] + heights[j] + heights[j + 1];
    const t = sstep(0.008, 0.033, coast[i] - sea);
    smooth[i] = coast[i] + t * (sum / 9 - coast[i]);
  }
  const relief = sculpt(smooth, n, WORLD, sea);
  // Cubic interpolation can overshoot even when the shore vertices are
  // untouched. Keep the original sea mask and fade inland in pixel space.
  function coastalGrid(size) {
    const original = upsampleGrid(coast, n, size);
    const result = upsampleGrid(relief, n, size);
    for (let i = 0; i < original.data.length; i++) {
      const h = original.data[i];
      if (h >= sea + 0.012) continue;
      const weight = sstep(0.002, 0.012, h - sea);
      result.data[i] = h + weight * (result.data[i] - h);
    }
    return result;
  }
  const height = coastalGrid(4096);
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

  const height2 = coastalGrid(2048);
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

  return { sea, peak: peak * 1.17, height, gradX, gradZ, shadow, hollow, coastNear, coastFar, artSoft, biome, lake: lake.blurred(1.2) };
}

// ---------- painting ----------

const C = {
  turquoise: [0x4c / 255, 0xe1 / 255, 0xc3 / 255],
  rose: [0xc4 / 255, 0x54 / 255, 0x7b / 255],
  charcoal: [0.09, 0.09, 0.13],
  meadow: [0.202, 0.303, 0.223],
  meadowLight: [0.4, 0.475, 0.285],
  dry: [0.55, 0.47, 0.34],
  dryLight: [0.71, 0.63, 0.47],
  sand: [0.76, 0.7, 0.56],
  rock: [0.55, 0.555, 0.575],
  rockWarm: [0.65, 0.54, 0.41],
  rockDark: [0.15, 0.15, 0.19],
  snow: [0.87, 0.93, 0.94],
  deep: [0.055, 0.07, 0.105],
  mid: [0.11, 0.165, 0.225],
  teal: [0.16, 0.31, 0.37],
  aqua: [0.33, 0.52, 0.53],
  foam: [0.78, 0.87, 0.88],
  lake: [0.13, 0.31, 0.39],
  lightSun: [1.13, 1.065, 0.95],
  lightShade: [0.34, 0.39, 0.54],
};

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

function cut(x, z, h) {
  return facets(x, z, h) * 0.057 + facets(2.64 * x + 7, 2.64 * z, h * 2) * 0.011;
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

  // Rock planes, cuts between them and small stepped ledges. Perturb the
  // height along the slope as well as across it to wrap the cuts over cliffs.
  const gx = L.gradX.at(u, v);
  const gz = L.gradZ.at(u, v);
  const slope = Math.hypot(gx, gz);
  const rough = fbm(x * 12 + 9.1, z * 12, 3);
  const chisel = facets(x, z, h);
  const chips = facets(2.64 * x + 7, 2.64 * z, h * 2);
  const fleck = facets(6.7 * x, 6.7 * z + 29, h * 5);
  const broken = rough - 0.5 + 0.55 * chisel + 0.43 * chips + 0.18 * fleck;
  const rock = sstep(0.37, 0.62, slope + broken * 0.77 + sstep(0.055, 0.19, h) * 0.25);
  const e = Math.max(texel, 0.001);
  const center = chisel * 0.057 + chips * 0.011;
  const grit = 0.023 + 0.977 * rock;
  const bx = (cut(x + e, z, h + gx * e) - center) * grit / e;
  const bz = (cut(x, z + e, h + gz * e) - center) * grit / e;
  const nx = -(gx * 1.65 + bx);
  const nz = -(gz * 1.65 + bz);
  const diff = (nx * SUN[0] + SUN[1] + nz * SUN[2]) / Math.hypot(nx, 1, nz);

  const wu = u + (fbm(x * 5 + 3.3, z * 5, 3) - 0.5) * 0.006;
  const wv = v + (fbm(x * 5, z * 5 + 8.1, 3) - 0.5) * 0.006;
  const br = L.biome[0].at(wu, wv);
  const bg = L.biome[1].at(wu, wv);
  const variation = fbm(x * 14, z * 14, 4);
  const dry = sstep(-0.014, 0.036, br - bg + (variation - 0.5) * 0.05 + chips * 0.014);

  // Overlapping washes, then shorter, drier strokes with visible bristles.
  const sweep = z + noise(x * 5, z * 6) * 0.08;
  const fine = strokes(x + 31.7, sweep, 34);
  const bristle = noise(x * 102 + sweep * 49, sweep * 348 - x * 169);
  const wash = sstep(0.43, 0.51, 0.48 * dab + 0.52 * variation + 0.1 * chisel);
  const scuff = sstep(0.55, 0.65, fine * 0.82 + bristle * 0.18);
  const tone = clamp(0.48 + variation - 0.5 + 0.29 * (wash - 0.5) + 0.23 * scuff + chips * 0.4, 0, 1);
  for (let c = 0; c < 3; c++) {
    const meadow = C.meadow[c] + (C.meadowLight[c] - C.meadow[c]) * tone;
    const steppe = C.dry[c] + (C.dryLight[c] - C.dry[c]) * tone;
    col[c] = (meadow + (steppe - meadow) * dry) * 0.83 + L.artSoft[c].at(wu, wv) * 0.14;
  }
  const beach = 1 - sstep(0.005, 0.01, above + broken * 0.008);
  blend(C.sand, beach * 0.83, 0.93 + 0.14 * dab);

  const bed = h * 11 + x * 3.8 - z * 2.7 + rough * 0.58 + chisel * 0.26;
  const layer = bed - Math.floor(bed);
  const lipWeight = sstep(0.37, 0.6, dab);
  const lip = sstep(0.82, 0.98, layer);
  const seam = sstep(0.14, 0, layer);
  if (rock > 0) {
    const strata = clamp(0.57 + broken * 0.64 + (0.13 * lip - 0.15 * seam) * lipWeight + 0.15 * wash, 0, 1);
    for (let c = 0; c < 3; c++) {
      const stone = C.rock[c] + (C.rockWarm[c] - C.rock[c]) * dry * 0.78;
      col[c] += (C.rockDark[c] + (stone - C.rockDark[c]) * strata - col[c]) * rock;
    }
  }

  // Small chips of exposed stone on scree and dry ground.
  const gravel = sstep(0.264, 0.319, fleck + 0.28 * chips + 0.08 * (dry - 0.5));
  const flake = gravel * (0.32 * sstep(0.29, 0.348, fleck + 0.22 * chips) - 0.16);

  const snowLine = h / L.peak + broken * 0.26 + (dab - 0.5) * 0.08 - Math.min(slope * 0.06, 0.26);
  const snow = sstep(0.415, 0.49, snowLine);
  blend(C.snow, snow * (0.91 - rock * 0.22 + chips * 0.18));

  // Warm planes facing the sun, blue reflected light under the shelves.
  const hollow = L.hollow.at(u, v);
  const ramp = 0.55 * sstep(-0.42, 0.94, diff) + 0.26 * sstep(0.04, 0.21, diff) + 0.19 * sstep(0.61, 0.8, diff);
  const lit = ramp * (1 - 0.59 * shadow);
  const occl = 1 - 0.31 * clamp(hollow, 0, 1) + 0.09 * clamp(-hollow, 0, 1);
  const pigment = 0.93 + 0.12 * fine + 0.11 * (bristle - 0.5) + scuff * 0.046 + 0.1 * fleck + flake * 0.8;
  for (let c = 0; c < 3; c++) {
    col[c] *= (C.lightShade[c] + (C.lightSun[c] - C.lightShade[c]) * lit) * occl * pigment;
  }

  // Narrow bevels catch the sky along some of the angular breaks.
  const fracture = chisel + 0.21 * chips + 0.047 * fleck;
  const edge = rock * sstep(0.39, 0.61, rough) * sstep(0.092, 0.022, Math.abs(fracture));
  blend(C.charcoal, edge * sstep(0.02, -0.02, fracture) * 0.37);
  blend(C.sand, edge * sstep(0.013, 0.03, fracture) * 0.42 * (1 - shadow * 0.6));

  // A few hand-drawn accents on bevels, snow margins and bedding planes.
  // Vary pressure and drift slightly off the edge to break the contour.
  const ink = noise(x * 16 + 71, z * 15);
  if (ink > 0.655 && rock > 0) {
    const jitter = (bristle - 0.5) * 0.016 + (fine - 0.5) * 0.019;
    const seamWidth = (0.00052 + texel * 0.32) * (5 + 11 * slope);
    const seamLine = sstep(seamWidth * 1.5, seamWidth * 0.4, Math.abs(layer - 0.038 + jitter));
    const bevelLine = sstep(0.018, 0.003, Math.abs(fracture - 0.021 + jitter));
    const snowEdge = sstep(0.022, 0.003, Math.abs(snowLine - 0.46 + jitter));
    const pressure = sstep(0.655, 0.805, ink) * Math.max(seamLine * 0.74 * lipWeight, bevelLine * 0.85, snowEdge);
    const color = noise(x * 6 + 17, z * 8);
    blend(color < 0.39 ? C.rose : color > 0.61 ? C.turquoise : C.charcoal, pressure * rock * 0.83);
  }
  const lake = L.lake.at(u, v);
  if (lake > 0.001) blend(C.lake, lake, 0.9 + 0.2 * variation);
}

// renders the square [u0, u0 + span] × [v0, v0 + span] at size × size; returns RGB bytes
function render(L, u0, v0, span, size) {
  const out = Buffer.alloc(size * size * 3);
  const texel = (span * WORLD) / size;
  for (let y = 0; y < size; y++) {
    const v = v0 + ((y + 0.5) / size) * span;
    for (let x = 0; x < size; x++) {
      const u = u0 + ((x + 0.5) / size) * span;
      paint(L, u, v, texel);
      const o = (y * size + x) * 3;
      // a touch of ordered grain keeps the smooth sea from banding once it is compressed
      const grain = (hash(Math.floor(u * FULL) + 3, Math.floor(v * FULL) + 11) - 0.5) / 255;
      out[o] = clamp(Math.round((col[0] + grain) * 255), 0, 255);
      out[o + 1] = clamp(Math.round((col[1] + grain) * 255), 0, 255);
      out[o + 2] = clamp(Math.round((col[2] + grain) * 255), 0, 255);
    }
  }
  return out;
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
    await image(render(L, 0, 0, 1, size), size).png().toFile(args[1]);
    return;
  }
  if (args[0] === '--window') {
    const [u0, v0, span] = args[1].split(',').map(Number);
    await image(render(L, u0, v0, span, TILE), TILE).png().toFile(args[2]);
    return;
  }

  // Bake into a temporary directory, keeping the previous map usable until
  // every tile has finished. Workers read the same immutable field arrays.
  const dir = await fs.mkdtemp(path.join(MAP_DIR, '.bake-'));
  const overview = Buffer.alloc(OVERVIEW * OVERVIEW * 3);
  const cell = OVERVIEW / GRID;
  const tiles = [];
  let done = 0;
  let bytes = 0;
  const fields = Object.values(L).flat().filter(f => f instanceof Field);
  for (const field of fields) {
    const data = new Float32Array(new SharedArrayBuffer(field.data.byteLength));
    data.set(field.data);
    field.data = data;
  }
  const count = Math.min(5, availableParallelism());
  await Promise.all(Array.from({ length: count }, (_, id) => new Promise((resolve, reject) => {
    const worker = new Worker(import.meta.filename, { workerData: { L, dir, id, count } });
    worker.on('message', ({ row, column, small, size }) => {
      for (let y = 0; y < cell; y++) {
        const offset = ((row * cell + y) * OVERVIEW + column * cell) * 3;
        overview.set(small.subarray(y * cell * 3, (y + 1) * cell * 3), offset);
      }
      if (size) {
        bytes += size;
        tiles.push([row, column]);
      }
      process.stdout.write(`\rtile ${++done}/${GRID * GRID}`);
    });
    worker.on('error', reject);
    worker.on('exit', code => code ? reject(new Error(`Worker exited with ${code}`)) : resolve());
  })));
  const info = await image(overview, OVERVIEW).webp({ quality: 92, effort: 5 }).toFile(path.join(dir, 'z1.webp'));
  bytes += info.size;
  tiles.sort(([a, b], [c, d]) => a - c || b - d);
  const manifest = { grid: GRID, tileSize: TILE, border: BORDER, version: Date.now().toString(36), overview: 'z1.webp', tiles };
  await fs.writeFile(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest)}\n`);
  await fs.mkdir(OUT_DIR, { recursive: true });
  for (const file of await fs.readdir(dir)) await fs.rename(path.join(dir, file), path.join(OUT_DIR, file));
  await fs.rmdir(dir);
  const keep = new Set(tiles.map(([row, col]) => tileName(row, col)));
  for (const file of await fs.readdir(OUT_DIR)) {
    if (/^z2_\d+_\d+\.webp$/.test(file) && !keep.has(file)) await fs.unlink(path.join(OUT_DIR, file));
  }
  console.log(`\n${tiles.length} tiles + overview, ${(bytes / 1048576).toFixed(1)} MB, ${((Date.now() - started) / 1000).toFixed(0)} s`);
}

const tileName = (row, column) => `z2_${row}_${column}.webp`;

async function bakeTiles({ L, dir, id, count }) {
  // Structured cloning transfers the field data, but not the .at method.
  for (const f of Object.values(L).flat()) {
    if (f.data) Object.setPrototypeOf(f, Field.prototype);
  }
  const cell = OVERVIEW / GRID;
  for (let i = id; i < GRID * GRID; i += count) {
    const row = Math.floor(i / GRID);
    const column = i % GRID;
    const u = column / GRID, v = row / GRID;
    // Open sea needs only the overview. Sample the full height field for
    // this cell to retain small islands and thin headlands.
    const n = L.height.w / GRID;
    let land = false;
    for (let y = 0; y < n && !land; y++) {
      const start = (row * n + y) * L.height.w + column * n;
      for (let x = 0; x < n; x++) {
        if (L.height.data[start + x] > L.sea) { land = true; break; }
      }
    }
    let small, size = 0;
    if (land) {
      const side = TILE + BORDER * 2;
      const rgb = render(L, u - BORDER / FULL, v - BORDER / FULL, side / FULL, side);
      const tile = image(rgb, side);
      const info = await tile.clone().webp({ quality: QUALITY, effort: 4, smartSubsample: true }).toFile(path.join(dir, tileName(row, column)));
      size = info.size;
      small = await tile.extract({ left: BORDER, top: BORDER, width: TILE, height: TILE })
        .resize(cell, cell, { kernel: 'lanczos3' }).raw().toBuffer();
    } else {
      small = render(L, u, v, 1 / GRID, cell);
    }
    parentPort.postMessage({ row, column, small, size });
  }
}

(workerData ? bakeTiles(workerData) : main()).catch((err) => {
  console.error(err);
  process.exit(1);
});
