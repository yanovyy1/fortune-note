import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

export const ROOT = path.resolve(import.meta.dirname, '..');

// ---------- inputs ----------

export async function loadConfig() {
  const src = await fs.readFile(path.join(ROOT, 'js/map-config.js'), 'utf8');
  return new Function(`${src}; return MAP_CONFIG;`)();
}

export async function rasterizeSvg(file, size) {
  const svg = await fs.readFile(file);
  const { data } = await sharp(svg, { density: (72 * size) / 1280, unlimited: true })
    .resize(size, size, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data; // RGBA, not premultiplied
}

// the same heights the site builds: stored relief, with land the SVG paints lifted out of the sea
export async function loadHeights(config, mask, maskSize) {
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
