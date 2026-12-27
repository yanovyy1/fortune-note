// Build an irregular triangular height field. Run with node tools/low-poly.mjs.
import fs from 'node:fs/promises';
import path from 'node:path';
import Delaunator from 'delaunator';
import { ROOT, loadConfig, loadHeights, rasterizeSvg } from './map-source.mjs';
import { hash, noise, sstep, clamp, sculpt } from '../js/sculpt.mjs';

const config = await loadConfig();
const meta = JSON.parse(await fs.readFile(path.join(ROOT, config.heightmapMeta), 'utf8'));
const mask = await rasterizeSvg(path.join(ROOT, config.src), meta.size);
const { heights, n, sea } = await loadHeights(config, mask, meta.size);
const locations = JSON.parse(await fs.readFile(path.join(ROOT, 'data/locations.json'), 'utf8'));
const extent = 1024;
const stride = extent + 1;
const step = meta.worldSize / extent;
const water = sea + 0.001;
const base = heights.slice();
for (let i = n + 1; i < base.length - n - 1; i++) {
  if (i % n === 0 || i % n === n - 1) continue;
  let sum = 0;
  for (let j = i - n; j <= i + n; j += n) sum += heights[j - 1] + heights[j] + heights[j + 1];
  base[i] = sum / 9;
}

// Sample the same grid as Three.js. Retain the previous ground directly
// under each city, with a small level shelf for its plinth.
function sample(data, x, z) {
  const u = x * (n - 1) / extent, v = z * (n - 1) / extent;
  const ix = Math.min(n - 2, Math.floor(u)), iz = Math.min(n - 2, Math.floor(v));
  const i = ix + iz * n, a = u - ix, b = v - iz;
  return (data[i] * (1-a) + data[i+1] * a) * (1-b) + (data[i+n] * (1-a) + data[i+n+1] * a) * b;
}
const old = sculpt(base, n, meta.worldSize, sea);
const sites = locations.filter(l => l.terrainModel).map(l => {
  const x = l.x * extent / config.width, z = l.y * extent / config.height;
  return { x, z, y: sample(old, x, z), r: l.terrainModel.diameter * extent / config.width / 2 };
});

const field = new Float32Array(stride * stride);
const shore = new Set();
const crossings = new Set();
const key = (a,b) => Math.min(a,b)*field.length + Math.max(a,b);
const points = new Set();
for (let z = 0; z <= extent; z++) {
  for (let x = 0; x <= extent; x++) {
    const i = z * stride + x;
    field[i] = sample(base, x, z);
    // Endpoints of every edge intersecting the sea, including the original
    // north-east to south-west cell diagonal, must survive triangulation.
    for (const j of [x ? i-1 : -1, z ? i-stride : -1, z && x < extent ? i-stride+1 : -1]) {
      if (j >= 0 && (field[i] > water) !== (field[j] > water)) {
        shore.add(i);
        shore.add(j);
        crossings.add(key(i,j));
      }
    }
  }
}

function at(x, z) {
  return field[clamp(Math.round(z), 0, extent) * stride + clamp(Math.round(x), 0, extent)];
}
function mean(x, z, r) {
  return (at(x-r,z) + at(x+r,z) + at(x,z-r) + at(x,z+r) +
    at(x-r,z-r) + at(x+r,z+r) + at(x-r,z+r) + at(x+r,z-r)) / 8;
}

// Carve broad ledges and tighten the crests. Do not disturb shoreline vertices.
const shape = field.slice();
for (let i = 0; i < field.length; i++) {
  const x = i % stride, z = Math.floor(i / stride), y = field[i];
  if (shore.has(i)) { points.add(i); continue; }
  if (x % 64 === 0 && z % 64 === 0) points.add(i);
  if (y <= water) continue;
  const bulge = y - mean(x, z, 7);
  const relief = Math.max(0, y) * 0.21 + 0.34 * bulge;
  const ledge = Math.sin((y + 0.024 * noise(x / 32, z / 32)) * 105);
  const cut = relief - 0.006 * ledge + 0.008 * (noise(x / 14, z / 14) - 0.5);
  shape[i] = Math.max(water + 0.0001, y + sstep(0.008, 0.045, y - sea) * cut);
  for (const site of sites) {
    const d = Math.hypot(x - site.x, z - site.z) / site.r;
    if (d < 2.1) shape[i] += (site.y - shape[i]) * (1 - sstep(1.05, 2.1, d));
  }
}

// Shorten the triangle fans where a dense coast meets a broad slope.
for (let z = 5; z < extent - 5; z += 4) {
  for (let x = 5; x < extent - 5; x += 4) {
    if (at(x,z) <= water) continue;
    if (Math.min(at(x-5,z),at(x+5,z),at(x,z-5),at(x,z+5)) <= water) {
      points.add(x + stride * z);
    }
  }
}

// Jittered samples give quiet, wide facets on the plains.
for (let z = 0; z < extent; z += 13) {
  for (let x = 0; x < extent; x += 13) {
    const u = x + 1 + Math.floor(11 * hash(x, z));
    const v = z + 1 + Math.floor(11 * hash(z, x + 7));
    if (u < extent && v < extent && at(u, v) > water) points.add(u + stride * v);
  }
}
for (const { x, z, r } of sites) {
  for (let k = 0; k < 10; k++) {
    const angle = k * Math.PI / 5;
    points.add(Math.round(x + r * Math.cos(angle)) + stride * Math.round(z + r * Math.sin(angle)));
  }
}

function triangulate() {
  const ids = [...points];
  // A tiny shear breaks ties on square cells in favour of the original diagonal.
  const mesh = Delaunator.from(ids, i => i % stride + (1 / 65536) * Math.floor(i / stride), i => Math.floor(i / stride));
  return { ids, triangles: mesh.triangles };
}

// Refine only where the plane misses a crest or a valley by more than
// the error budget. The most significant break is inserted first.
function refine({ ids, triangles }) {
  for (let j = 0; j < triangles.length; j += 3) {
    const a = ids[triangles[j]], b = ids[triangles[j+1]], c = ids[triangles[j+2]];
    if (Math.max(shape[a], shape[b], shape[c]) <= water) continue;
    const ax = a % stride, az = Math.floor(a / stride);
    const bx = b % stride, bz = Math.floor(b / stride);
    const cx = c % stride, cz = Math.floor(c / stride);
    const det = (bx-ax)*(cz-az) - (bz-az)*(cx-ax);
    if (Math.abs(det) < 14) continue;
    let best = -1, error = 0.017;
    for (let z = Math.min(az,bz,cz); z <= Math.max(az,bz,cz); z++) {
      for (let x = Math.min(ax,bx,cx); x <= Math.max(ax,bx,cx); x++) {
        const u = ((x-ax)*(cz-az) - (z-az)*(cx-ax)) / det;
        const v = ((z-az)*(bx-ax) - (x-ax)*(bz-az)) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const i = x + stride * z;
        if (shape[i] <= water) continue;
        const diff = Math.abs(shape[i] - (shape[a]*(1-u-v) + shape[b]*u + shape[c]*v));
        if (diff > error) { error = diff; best = i; }
      }
    }
    if (best >= 0) points.add(best);
  }
}
for (let pass = 0; pass < 5; pass++) refine(triangulate());
const { ids, triangles } = triangulate();

// Interleaved position, dryness, ambient occlusion and cast shadow per vertex.
const vertices = new Float32Array(ids.length * 6);
for (let k = 0; k < ids.length; k++) {
  const i = ids[k], x = i % stride, z = Math.floor(i / stride), y = shape[i];
  let tint = 0, weight = 0, shade = 0;
  for (let dz = -16; dz <= 16; dz += 4) {
    for (let dx = -16; dx <= 16; dx += 4) {
      const px = clamp(x+dx, 0, n-1), pz = clamp(z+dz, 0, n-1);
      const p = 4 * (px + n * pz);
      if (mask[p+3] < 128) continue;
      tint += mask[p] - mask[p+1];
      weight++;
    }
  }
  for (let d = 2; d <= 60; d += 2) {
    const sx = Math.round(x - 0.774 * d), sz = Math.round(z - 0.633 * d);
    if (sx < 0 || sz < 0) break;
    shade = Math.max(shade, shape[sx + sz * stride] - y - step * d * 0.75);
  }
  const dry = sstep(-5, 10, tint / Math.max(weight, 1));
  const ao = clamp((mean(x,z,9) - field[i]) * 6 + (mean(x,z,22) - field[i]) * 2, -0.5, 1);
  vertices.set([(x - extent/2)*step, y, (z - extent/2)*step, dry, ao, sstep(0,0.06,shade)], 6*k);
}

// Verify every sea crossing survived, with exactly the same endpoint heights.
const count = crossings.size;
for (let j = 0; j < triangles.length; j++) {
  const a = ids[triangles[j]], b = ids[triangles[j%3 === 2 ? j-2 : j+1]];
  if ((shape[a] > water) !== (shape[b] > water) && a < b && !crossings.delete(key(a,b))) {
    throw Error('New shoreline edge');
  }
}
if (crossings.size) throw Error('Missing shoreline edges: ' + crossings.size);
const header = new Uint32Array([ids.length, triangles.length]);
await fs.writeFile(path.join(ROOT, 'assets/map/low-poly.bin'),
  Buffer.concat([header, vertices, triangles].map(a => Buffer.from(a.buffer, a.byteOffset, a.byteLength))));
console.log({ vertices: ids.length, faces: triangles.length / 3, shoreline: count });
