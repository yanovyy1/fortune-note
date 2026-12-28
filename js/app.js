import * as THREE from 'three';
import { hash, sculpt } from './sculpt.mjs?v=20261226b';
import { createMapControls } from './map-controls.js?v=20261227q'; // bump ?v= with index.html so phones drop cached files
import { createForceField } from './force-field.js?v=20261229e';

// icons: brandbook line set, 24 × 24 grid, 1.5 stroke, square-cut ends
const LAYER_TYPES = [
  { key: 'capital', label: 'Столицы', one: 'Столица', icon: 'M3 7l4.5 5L12 5l4.5 7L21 7l-2 12H5z' },
  { key: 'ruins', label: 'Руины', one: 'Руины', icon: 'M5 21V6l2-2 2 1v16M15 21V9l2-2 2 2v12M3 21h18' },
  { key: 'city', label: 'Города', one: 'Город', icon: 'M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-6h4v6' },
  { key: 'poi', label: 'Точки интереса', one: 'Точка интереса', icon: 'M12 21s-7-6-7-11.5a7 7 0 0 1 14 0C19 15 12 21 12 21zM14.5 9.5a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0z' },
];

// which marker keeps its place when two collide
const PRIORITY = { capital: 0, city: 1, ruins: 2, poi: 3 };
const LABEL_GAP = 6;
const LABEL_HEIGHT = 13;
// markers and labels fade and scale in or out over FADE_TIME; a label waits LABEL_DELAY
// with room to spare before it shows, so it doesn't flicker while the map moves
const FADE_TIME = 0.28;
const LABEL_DELAY = 0.15;

const mobileQuery = window.matchMedia('(max-width: 720px)');

// camera: distance range and tilt (angle from straight down) at each end of it;
// the far end is fitted to the viewport so narrow screens can see all continents
const MIN_DIST = 1.7;
let maxDist = 15;
const TILT_FAR = 0.3;
const TILT_NEAR = 1.0;
const WATER_COLOR = '#21303f'; // brandbook bg-1
const FOG_COLOR = '#0f0505'; // brandbook bg-3

const hiddenTypes = new Set();
const markers = []; // { loc, el, world: Vector3 }
let locationsIndex = [];
let openPopup = null; // marker entry
let continents = null;
let heightmap = null; // { size, worldSize, heights: Float32Array (already scaled) }
let tween = null;
const preview = new URLSearchParams(location.search).get('terrain') === 'lowpoly';
const painted = new THREE.Group();
let lowPoly = null;

let renderer;
let scene;
let sun;
let camera;
let controls;

function iconSvg(d, size = 14) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="butt" stroke-linejoin="miter" aria-hidden="true"><path d="${d}"/></svg>`;
}

function typeOf(key) {
  return LAYER_TYPES.find((t) => t.key === key);
}

function markerSize() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--marker-size')) || 40;
}

// ---------- coordinates ----------

// data uses image coordinates (0,0 = top-left, y grows downward) in MAP_CONFIG units;
// the terrain spans [-worldSize/2, worldSize/2] on x and z, with z growing "down" the image.
function toWorldXZ(x, y) {
  const ws = (continents ?? heightmap).worldSize;
  return [(x / MAP_CONFIG.width - 0.5) * ws, (y / MAP_CONFIG.height - 0.5) * ws];
}

function toMapXY(wx, wz) {
  const ws = (continents ?? heightmap).worldSize;
  return [(wx / ws + 0.5) * MAP_CONFIG.width, (wz / ws + 0.5) * MAP_CONFIG.height];
}

function rawHeight(ix, iz) {
  return heightmap.heights[iz * heightmap.size + ix];
}

function heightAt(wx, wz) {
  if (continents) return continents.heightAt(wx, wz);
  const { size, worldSize } = heightmap;
  const fx = THREE.MathUtils.clamp((wx / worldSize + 0.5) * (size - 1), 0, size - 1);
  const fz = THREE.MathUtils.clamp((wz / worldSize + 0.5) * (size - 1), 0, size - 1);
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const x1 = Math.min(x0 + 1, size - 1);
  const z1 = Math.min(z0 + 1, size - 1);
  const tx = fx - x0;
  const tz = fz - z0;
  const top = rawHeight(x0, z0) * (1 - tx) + rawHeight(x1, z0) * tx;
  const bottom = rawHeight(x0, z1) * (1 - tx) + rawHeight(x1, z1) * tx;
  return top * (1 - tz) + bottom * tz;
}

// ---------- scene ----------

async function loadMapImage() {
  // the SVG says where the land is; the picture itself is baked from it by tools/bake-map.mjs
  const img = new Image();
  img.src = MAP_CONFIG.src;
  await img.decode();
  return img;
}

function drawMap(img, size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d').drawImage(img, 0, 0, size, size);
  return canvas;
}

async function loadHeightmap(img) {
  const [meta, buf] = await Promise.all([
    fetch(MAP_CONFIG.heightmapMeta).then((r) => r.json()),
    fetch(MAP_CONFIG.heightmap).then((r) => r.arrayBuffer()),
  ]);
  const data = new Uint16Array(buf);
  const n = meta.size;
  const range = meta.maxHeight - meta.minHeight;

  // coarse bakes get upsampled 2× and smoothed, so the coastlines don't show the source grid
  // as stair steps; detailed ones (≥1024²) are used as-is to keep the sculpted detail
  const up = n < 1024 ? 2 : 1;
  const size = (n - 1) * up + 1;
  let heights = new Float32Array(size * size);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const x0 = Math.floor(x / up);
      const z0 = Math.floor(z / up);
      const x1 = Math.min(x0 + (x % up), n - 1);
      const z1 = Math.min(z0 + (z % up), n - 1);
      const avg = (data[z0 * n + x0] + data[z0 * n + x1] + data[z1 * n + x0] + data[z1 * n + x1]) / 4;
      heights[z * size + x] = (meta.minHeight + (avg / 65535) * range) * MAP_CONFIG.heightScale;
    }
  }

  // the sculpt dips below the sea where the texture paints land (the basin in the east is open
  // to the ocean through narrow channels, so it can't be told apart by flood fill): squeeze
  // those heights into a thin band above the water, keeping their relative shape
  const mask = drawMap(img, size).getContext('2d').getImageData(0, 0, size, size).data;
  const sea = MAP_CONFIG.seaLevel * MAP_CONFIG.heightScale;
  const floor = meta.minHeight * MAP_CONFIG.heightScale;
  const band = 0.02 * MAP_CONFIG.heightScale;
  for (let i = 0; i < heights.length; i++) {
    if (mask[i * 4 + 3] < 128 || heights[i] >= sea + band) continue;
    heights[i] = sea + band * (0.25 + 0.75 * (heights[i] - floor) / (sea + band - floor));
  }
  for (let pass = 0; pass < up; pass++) {
    const out = new Float32Array(heights.length);
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        let sum = 0;
        let count = 0;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const zz = z + dz;
            if (xx < 0 || zz < 0 || xx >= size || zz >= size) continue;
            sum += heights[zz * size + xx];
            count++;
          }
        }
        out[z * size + x] = sum / count;
      }
    }
    heights = out;
  }

  heightmap = { size, worldSize: meta.worldSize, heights: sculpt(heights, size, meta.worldSize, sea) };
}


// The map is painted offline (tools/bake-map.mjs): one overview picture of the whole world and a
// grid of detailed tiles. The relief is split into the same grid of chunks; every chunk shows
// the overview and cross-fades to its own tile once the camera is close enough to need it.
const TERRAIN_SEGMENTS = 1024;
const TILE_SHOW_DIST = 4.5; // camera distance under which the detailed tiles come in
const TILE_FADE_TIME = 0.4;
const HAZE_COLOR = '#5d7389';

const chunks = []; // { cx, cz, half, url, uniforms, texture, loading, mix }
// uniforms every chunk shares, so one write reaches them all
const shared = {
  uOverview: { value: null },
  uBrush: { value: null },
  uSea: { value: MAP_CONFIG.seaLevel * MAP_CONFIG.heightScale },
  uHazeColor: { value: new THREE.Color(HAZE_COLOR) },
  uHazeNear: { value: 10 },
  uHazeFar: { value: 30 },
};
let previewClouds = null;

// A small repeating dry-brush grain. Mips filter away the bristles at a
// distance. The two projections below keep them fine even on near-vertical rock.
function brushTexture() {
  const side = 256;
  const data = new Uint8Array(side * side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      let sum = 0;
      for (let k = 0; k < 8; k++) sum += hash(x, (y + k) % side);
      data[y * side + x] = 255 * (0.74 * sum / 8 + 0.26 * hash(x + side, y));
    }
  }
  const texture = new THREE.DataTexture(data, side, side, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function paintedTexture(texture) {
  // rows of the picture run north to south like the heightmap, and the shaders work on raw sRGB
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

async function loadTiles() {
  const manifest = await fetch(`${MAP_CONFIG.tiles}manifest.json`, { cache: 'no-cache' }).then((r) => r.json());
  const url = (name) => `${MAP_CONFIG.tiles}${name}?v=${manifest.version}`;
  const overview = paintedTexture(await new THREE.TextureLoader().loadAsync(url(manifest.overview)));
  return { ...manifest, overview, tileUrl: (row, column) => url(`z2_${row}_${column}.webp`) };
}

// radial alpha fade, so the square edges of the map dissolve into the page background;
// it starts outside the outermost land
function radialFade() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(256, 256, 512 * 0.42, 256, 256, 512 * 0.5);
  gradient.addColorStop(0, '#fff');
  gradient.addColorStop(1, '#000');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 512);
  return new THREE.CanvasTexture(canvas);
}

const TERRAIN_VERTEX = /* glsl */ `
  #include <fog_pars_vertex>
  attribute vec2 tileUv;
  varying vec3 vPos;
  varying vec2 vUv;
  varying vec2 vTileUv;
  void main() {
    vPos = position;
    vUv = uv;
    vTileUv = tileUv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

// The light, the shadows and the sea are all in the painted picture; the shader adds grain and
// a pale haze over whatever lies beyond the point the camera looks at.
const TERRAIN_FRAGMENT = /* glsl */ `
  #include <fog_pars_fragment>
  uniform sampler2D uOverview;
  uniform sampler2D uTile;
  uniform sampler2D uBrush;
  uniform float uSea;
  uniform float uTileMix;
  uniform vec3 uHazeColor;
  uniform float uHazeNear;
  uniform float uHazeFar;
  varying vec3 vPos;
  varying vec2 vUv;
  varying vec2 vTileUv;

  void main() {
    vec3 col = texture2D(uOverview, vUv).rgb;
    if (uTileMix > 0.0) {
      vec3 paint = texture2D(uTile, vTileUv).rgb;
      vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
      vec2 uv = vPos.xz + vPos.y * vec2(0.31, -0.24);
      float a = texture2D(uBrush, vec2(uv.x, vPos.y) * 5.2).r;
      float b = texture2D(uBrush, vec2(uv.y, vPos.y) * 6.7).r;
      float stone = (1.0 - n.y * n.y) * smoothstep(0.01, 0.045, vPos.y - uSea);
      paint *= 1.0 + stone * (mix(a, b, n.x * n.x) - 0.5) * 0.51;
      col = mix(col, paint, uTileMix);
    }

    float haze = smoothstep(uHazeNear, uHazeFar, distance(cameraPosition, vPos));
    col = mix(col, uHazeColor, haze * 0.55);

    float fade = 1.0 - smoothstep(0.42, 0.5, length(vUv - 0.5));
    gl_FragColor = vec4(col, fade);
    #include <fog_fragment>
  }
`;

const CLOUD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vWorld;
  void main() {
    vUv = uv;
    vWorld = position.xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// The comparison view and main camera sample the same moving cloud field.
const CLOUD_PATTERN = /* glsl */ `
  uniform float uTime;
  uniform float uAmount;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = p * 2.03 + 17.1;
      a *= 0.5;
    }
    return v;
  }

  float cloudCover(vec2 point) {
    vec2 p = point * 0.5 + uTime * vec2(0.012, 0.004);
    float broad = fbm(p);
    float wisps = fbm(p * 2.6 + broad * 1.5 - uTime * 0.008);
    return smoothstep(0.5, 0.8, broad * 0.65 + wisps * 0.35);
  }
`;

const clouds = {
  uniforms: { uTime: { value: 0 }, uAmount: { value: 0 } },
  fragment: /* glsl */ `
    ${CLOUD_PATTERN}
    // Project the original cloud plane onto the camera ray, then blend
    // above the finished volume so fog cannot attenuate the cloud layer.
    vec3 overClouds(vec3 below, vec2 uv) {
      if (uAmount <= 0.) return below;
      vec3 eye = fogView[3].xyz;
      vec3 ray = mat3(fogView) * (fogProjection * vec4(uv * 2. - 1., 0., 1.)).xyz;
      vec2 point = eye.xz + ray.xz * ((.8 - eye.y) / ray.y);
      float fade = 1. - smoothstep(.44, .82, length(point) * fogScale * .1);
      if (fade <= 0.) return below;
      return mix(below, vec3(.45, .55, .68), cloudCover(point) * uAmount * fade * .29);
    }
  `,
};

function buildTerrain({ grid, overview, tileUrl, tiles, tileSize = 1024, border = 0 }) {
  const segments = TERRAIN_SEGMENTS / grid;
  const { worldSize } = heightmap;
  scene.add(painted);
  shared.uOverview.value = overview;
  shared.uBrush.value = brushTexture();
  const n = segments + 1;
  const size = worldSize / grid;

  // every chunk has the same triangles and the same tile coordinates
  const index = [];
  for (let z = 0; z < segments; z++) {
    for (let x = 0; x < segments; x++) {
      const a = z * n + x;
      index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  }
  const indexAttribute = new THREE.BufferAttribute(new Uint16Array(index), 1);
  // The gutter holds neighbouring pixels for bilinear and mip filtering.
  const tileSide = tileSize + 2 * border;
  const tileUv = new Float32Array(n * n * 2);
  for (let i = 0; i < n * n; i++) {
    tileUv[i * 2] = (((i % n) / segments) * tileSize + border) / tileSide;
    tileUv[i * 2 + 1] = ((Math.floor(i / n) / segments) * tileSize + border) / tileSide;
  }
  const tileUvAttribute = new THREE.BufferAttribute(tileUv, 2);
  const detailed = new Set(tiles.map(([row, column]) => row * grid + column));

  for (let row = 0; row < grid; row++) {
    for (let column = 0; column < grid; column++) {
      const position = new Float32Array(n * n * 3);
      const uv = new Float32Array(n * n * 2);
      for (let i = 0; i < n * n; i++) {
        const fx = (column + (i % n) / segments) / grid;
        const fz = (row + Math.floor(i / n) / segments) / grid;
        const wx = (fx - 0.5) * worldSize;
        const wz = (fz - 0.5) * worldSize;
        position.set([wx, heightAt(wx, wz), wz], i * 3);
        uv.set([fx, fz], i * 2);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setIndex(indexAttribute);
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geometry.setAttribute('tileUv', tileUvAttribute);
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();

      const uniforms = {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        ...shared,
        uTile: { value: null },
        uTileMix: { value: 0 },
      };
      const material = new THREE.ShaderMaterial({
        vertexShader: TERRAIN_VERTEX,
        fragmentShader: TERRAIN_FRAGMENT,
        uniforms,
        transparent: true,
        fog: true,
      });
      painted.add(new THREE.Mesh(geometry, material));
      chunks.push({
        geometry,
        cx: (column + 0.5) * size - worldSize / 2,
        cz: (row + 0.5) * size - worldSize / 2,
        half: size / 2,
        url: detailed.has(row * grid + column) ? tileUrl(row, column) : null,
        uniforms,
        texture: null,
        loading: false,
        mix: 0,
      });
    }
  }

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(worldSize, worldSize).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: WATER_COLOR,
      alphaMap: radialFade(),
      transparent: true,
      // the sea is painted into the map, the water only adds sheen
      opacity: 0.2,
      roughness: 0.4,
      metalness: 0.15,
      depthWrite: false,
    }),
  );
  water.position.y = MAP_CONFIG.seaLevel * MAP_CONFIG.heightScale + 0.001;
  water.renderOrder = 1;
  scene.add(water);
}

function buildPreviewClouds(worldSize) {
  previewClouds = new THREE.Mesh(
    new THREE.PlaneGeometry(worldSize * 1.2, worldSize * 1.2).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERTEX,
      fragmentShader: /* glsl */ `
        ${CLOUD_PATTERN}
        varying vec2 vUv;
        varying vec2 vWorld;
        void main() {
          float fade = 1.0 - smoothstep(0.38, 0.5, length(vUv - 0.5));
          gl_FragColor = vec4(vec3(0.78, 0.85, 0.90), cloudCover(vWorld) * uAmount * fade);
        }
      `,
      uniforms: clouds.uniforms,
      transparent: true,
      depthWrite: false,
    }),
  );
  previewClouds.position.y = 0.8;
  previewClouds.renderOrder = 2;
  scene.add(previewClouds);
}

function loadTile(chunk) {
  chunk.loading = true;
  const texture = new THREE.TextureLoader().load(
    chunk.url,
    () => {
      chunk.loading = false;
      chunk.texture = texture;
      chunk.uniforms.uTile.value = texture;
    },
    undefined,
    () => { chunk.loading = false; chunk.url = null; }, // a missing tile just stays on the overview
  );
  paintedTexture(texture);
}

// The camera is tilted. A circle around the target loads many tiles behind
// the camera while missing visible slopes. Cull against the actual view,
// then prioritise the centre and the near side of the terrain.
const tileFrustum = new THREE.Frustum();
const viewProjection = new THREE.Matrix4();
const visibleTiles = [];
function updateTiles(dt) {
  const dist = cameraDistance();
  const { target } = controls.view;
  const close = painted.visible && dist < TILE_SHOW_DIST;
  const limit = mobileQuery.matches ? 12 : 24;
  let loading = 0;
  visibleTiles.length = 0;
  if (close) {
    tileFrustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }
  for (const chunk of chunks) {
    if (!chunk.url) continue;
    if (chunk.loading) loading++;
    chunk.wanted = false;
    if (!close || !tileFrustum.intersectsBox(chunk.geometry.boundingBox)) continue;
    const dx = chunk.cx - target.x;
    const dz = chunk.cz - target.z;
    // Keep a small margin for resident tiles to prevent churn on slow pans.
    chunk.priority = Math.hypot(dx, dz - dist * 0.13) - (chunk.texture || chunk.loading ? 0.12 : 0);
    visibleTiles.push(chunk);
  }
  visibleTiles.sort((a, b) => a.priority - b.priority);
  for (let i = 0; i < Math.min(limit, visibleTiles.length); i++) {
    const chunk = visibleTiles[i];
    chunk.wanted = true;
    if (!chunk.texture && !chunk.loading && loading < 4) {
      loadTile(chunk);
      loading++;
    }
  }
  for (const chunk of chunks) {
    if (!chunk.texture) continue;
    chunk.mix = THREE.MathUtils.clamp(chunk.mix + (chunk.wanted ? 1 : -1) * dt / TILE_FADE_TIME, 0, 1);
    chunk.uniforms.uTileMix.value = chunk.mix;
    if (!chunk.wanted && chunk.mix === 0) {
      chunk.texture.dispose();
      chunk.texture = null;
      chunk.uniforms.uTile.value = null;
    }
  }
}

// haze sits beyond the point the camera looks at; clouds thin out as the camera comes down
function updateAir(now) {
  const dist = cameraDistance();
  shared.uHazeNear.value = dist * 1.05;
  shared.uHazeFar.value = dist * 2.1;
  scene.fog.near = dist * 1.7;
  scene.fog.far = dist * 3.3;
  clouds.uniforms.uTime.value = now / 1000;
  clouds.uniforms.uAmount.value = 0.42 * THREE.MathUtils.smoothstep(dist, MIN_DIST * 1.3, maxDist * 0.75);
  if (previewClouds) previewClouds.visible = clouds.uniforms.uAmount.value > 0;
}

function tiltFor(dist) {
  const t = THREE.MathUtils.clamp((maxDist - dist) / (maxDist - MIN_DIST), 0, 1);
  return THREE.MathUtils.lerp(TILT_FAR, TILT_NEAR, t * t * (3 - 2 * t));
}

// Constrain the focus, not the eye (which moves south as the view tilts).
// Reserve more room to pan when zoomed into the outer coasts.
function clampMapTarget(target, dist) {
  const { clamp, degToRad } = THREE.MathUtils;
  const half = (continents?.worldSize ?? heightmap?.worldSize ?? 10) / 2;
  if (preview) {
    target.x = clamp(target.x, -half, half);
    target.z = clamp(target.z, -half, half);
    return;
  }
  const halfHeight = dist * Math.tan(degToRad(camera.fov / 2));
  const halfWidth = halfHeight * camera.aspect;
  // Keep the overview close to centre even on tall phone screens.
  const pan = 1 - .8 * THREE.MathUtils.smoothstep(dist / maxDist, .58, 1);
  const limitX = pan * Math.max(0, .836 * half - .50 * halfWidth);
  const limitZ = pan * Math.max(0, .784 * half - .28 * halfHeight);
  target.x = clamp(target.x, -limitX, limitX);
  target.z = clamp(target.z, -limitZ, limitZ);

  // Cut off the empty corners beyond Solatorin and Arklav.
  target.x = Math.max(target.x, -.88 * half + .48 * Math.abs(target.z));
  target.z = clamp(target.z, -.90 * half + .59 * target.x, 1.17 * half - .66 * target.x);
  target.x = Math.min(target.x, .85 * half + .45 * target.z, .90 * half - .33 * target.z);
}

function initScene() {
  const container = document.getElementById('map');
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(FOG_COLOR, 10, 30);

  camera = new THREE.PerspectiveCamera(40, container.clientWidth / container.clientHeight, 0.05, 100);

  if (preview) {
    scene.add(new THREE.AmbientLight('#fff8ec', 1.05));
    sun = new THREE.DirectionalLight('#fff4e0', 0.6);
    sun.position.set(-0.55, 0.7, -0.45); // same direction as tools/bake-map.mjs
    scene.add(sun);
  }

  controls = createMapControls({
    camera,
    dom: renderer.domElement,
    surfaces: [renderer.domElement, document.getElementById('markers')],
    place: placeCamera,
    minDist: MIN_DIST,
    maxDist: () => maxDist,
    clampTarget: clampMapTarget,
    onStart: () => { tween = null; },
    onMapTap: (event) => {
      const entry = pickLandmark(event)?.entry;
      if (entry) showPopup(entry);
      else closePopup();
    },
  });

  const startDist = fitDistance();
  maxDist = startDist * 1.15;
  controls.jump(new THREE.Vector3(0, 0, 0), startDist);
  controls.update(0);

  window.addEventListener('resize', () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
    maxDist = fitDistance() * 1.15;
    measureLabels();
    hoverDirty = true;
    if (openPopup?.loc.viewer) focusMarker(openPopup);
  });

  const canvas = renderer.domElement;
  for (const type of ['pointerenter', 'pointermove', 'pointerup']) {
    canvas.addEventListener(type, (event) => {
      if (event.pointerType !== 'mouse' || event.buttons) return clearHover();
      hoverPosition = { clientX: event.clientX, clientY: event.clientY };
      hoverDirty = true;
    });
  }
  for (const type of ['pointerleave', 'pointerdown', 'pointercancel']) {
    canvas.addEventListener(type, clearHover);
  }
  window.addEventListener('blur', clearHover);
}

const landmarkRay = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const hoverCamera = new THREE.Matrix4();
let hoverPosition = null;
let hoverDirty = false;
let hovered = null;

function clearHover() {
  hoverPosition = null;
  hovered = null;
  renderer.domElement.style.cursor = '';
}

function updateHover(dt) {
  // Recheck a stationary cursor when the camera glides or zooms beneath it.
  if (hoverPosition && (hoverDirty || !hoverCamera.equals(camera.matrixWorld))) {
    const picked = pickLandmark(hoverPosition);
    hovered = picked?.entry;
    hovered?.field?.aim(landmarkRay.ray, picked.hit);
    renderer.domElement.style.cursor = hovered ? 'pointer' : '';
    hoverCamera.copy(camera.matrixWorld);
    hoverDirty = false;
  }
  for (const entry of markers) entry.field?.update(entry === hovered, dt);
}

function pickLandmark(event) {
  if (lowPoly?.clay.value) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(
    (event.clientX - rect.left) / rect.width * 2 - 1,
    1 - (event.clientY - rect.top) / rect.height * 2,
  );
  landmarkRay.setFromCamera(pointer, camera);
  let nearest = null;
  let distance = Infinity;
  for (const entry of markers) {
    const target = entry.landmark;
    // Static world bounds reject misses before testing individual triangles.
    if (!target?.model.visible || !landmarkRay.ray.intersectsBox(target.pickBounds)) continue;
    const hit = landmarkRay.intersectObject(target.model, true)[0];
    if (hit && hit.distance < distance) {
      nearest = { entry, hit };
      distance = hit.distance;
    }
  }
  return nearest;
}

// distance at which the land (roughly 8.2 × 8.4 world units, plus room for the icon rail
// on the left; on phones the rail is a pill at the bottom) fits the viewport
function fitDistance() {
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const halfWidth = mobileQuery.matches ? 4.3 : 4.8;
  return Math.max(4.2 / tanHalf, halfWidth / (tanHalf * camera.aspect));
}

function cameraDistance() {
  return controls.view.dist;
}

// the camera sits at the zoom-dependent tilt, looking north at the target
function placeCamera(cam, target, dist) {
  const tilt = tiltFor(dist);
  cam.position.set(target.x, Math.cos(tilt) * dist, target.z + Math.sin(tilt) * dist);
  cam.lookAt(target);
  cam.updateMatrixWorld();
}

function flyTo(wx, wz, dist, duration = 700) {
  tween = {
    fromTarget: controls.view.target.clone(),
    toTarget: new THREE.Vector3(wx, 0, wz),
    fromDist: cameraDistance(),
    toDist: THREE.MathUtils.clamp(dist, MIN_DIST, maxDist),
    start: performance.now(),
    duration,
  };
}

function stepTween(now) {
  if (!tween) return;
  const k = Math.min((now - tween.start) / tween.duration, 1);
  const e = 1 - Math.pow(1 - k, 3);
  controls.jump(
    new THREE.Vector3().lerpVectors(tween.fromTarget, tween.toTarget, e),
    THREE.MathUtils.lerp(tween.fromDist, tween.toDist, e),
  );
  if (k === 1) tween = null;
}

// ---------- markers & popup ----------

function popupHtml(loc) {
  const type = typeOf(loc.type);
  const { viewer } = loc;
  const thumbnail = viewer ? `
    <button class="loc-viewer" aria-haspopup="dialog" aria-controls="model-window"
            aria-label="Открыть 3D-модель — ${viewer.title}">
      <img src="${viewer.preview}" alt="" width="640" height="640" draggable="false">
    </button>` : '';
  const meta = [];
  // the region is worth a line only when it isn't the place itself
  if (loc.region && loc.region !== loc.name) meta.push(`<div><dt>Регион</dt><dd>${loc.region}</dd></div>`);
  if (loc.era) meta.push(`<div><dt>Эпоха</dt><dd>${loc.era}</dd></div>`);
  return `
    <span class="badge">${type ? iconSvg(type.icon, 16) : ''}${type ? type.one : loc.type}</span>
    <h3 id="loc-name">${loc.name}</h3>
    <div class="loc-scroll">
      ${thumbnail}
      ${(loc.description || '').split(/\n\n+/).map(text => `<p>${text}</p>`).join('')}
      ${meta.length ? `<dl class="loc-meta">${meta.join('')}</dl>` : ''}
    </div>
  `;
}

function markerHtml(loc, typeIcon) {
  return `
    <div class="marker-wrap">
      <div class="marker-badge">${iconSvg(typeIcon || '', 20)}</div>
      <div class="marker-label">${loc.name}</div>
    </div>
  `;
}

function isOpen(id) {
  return document.getElementById(id).classList.contains('open');
}

// on phones the card is a sheet above the bottom pill: bring the place into the free upper part
function focusMarker(entry, dist = cameraDistance()) {
  if (entry.hasModel) dist = Math.min(dist, 2.4);
  let x = entry.world.x;
  let z = entry.world.z;
  const { clientWidth: w, clientHeight: h } = renderer.domElement;
  const span = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  if (entry.loc.viewer) {
    const card = document.getElementById('loc-popup').getBoundingClientRect();
    if (card.width > w * .75) {
      // Project the base just above the sheet, allowing for the camera's tilt.
      const tilt = tiltFor(dist);
      const offset = (.5 - card.top / h + .06) * span;
      z += dist * offset / (Math.cos(tilt) - offset * Math.sin(tilt));
    } else {
      const left = mobileQuery.matches ? 0 : document.querySelector('.rail').getBoundingClientRect().right;
      x += (w - card.left - left) / 2 * dist * span / h;
    }
  } else if (mobileQuery.matches) {
    // If the pan limit leaves the place under the sheet, use search zoom.
    const target = entry.world.clone();
    target.z += .22 * dist * span;
    clampMapTarget(target, dist);
    if (!preview && target.z < z + .16 * dist * span) dist = Math.min(dist, 4);
    z += .22 * dist * span;
  } else if (entry.hasModel && w < 960) {
    // Leave room to the right of the city for the card on narrow desktops.
    x += (480 - w / 2) * dist * span / h;
  }
  flyTo(x, z, dist);
}

function showPopup(entry, searchDistance) {
  const compact = mobileQuery.matches || entry.loc.viewer || (entry.hasModel && renderer.domElement.clientWidth < 960);
  if (isOpen('search-overlay') || (compact && isOpen('layers-panel'))) setPanel(null);
  openPopup = entry;
  const popup = document.getElementById('loc-popup');
  popup.classList.toggle('has-viewer', !!entry.loc.viewer);
  popup.style.transform = '';
  popup.querySelector('.loc-popup-body').innerHTML = popupHtml(entry.loc);
  popup.hidden = false;
  if (searchDistance || mobileQuery.matches || entry.hasModel || entry.loc.viewer) {
    focusMarker(entry, searchDistance);
  }
}

function closePopup() {
  openPopup = null;
  document.getElementById('loc-popup').hidden = true;
}

function renderLocations(locations) {
  locationsIndex = locations;
  const container = document.getElementById('markers');
  locations.forEach((loc) => {
    const type = LAYER_TYPES.find((t) => t.key === loc.type);
    const el = document.createElement('div');
    el.className = 'marker';
    el.innerHTML = markerHtml(loc, type && type.icon);
    const [wx, wz] = toWorldXZ(loc.x, loc.y);
    const entry = {
      loc,
      hasModel: !!(loc.terrainModel || loc.model),
      el,
      badge: el.querySelector('.marker-badge'),
      label: el.querySelector('.marker-label'),
      world: new THREE.Vector3(wx, continents ? heightAt(wx, wz) : Math.max((lowPoly?.heightAt ?? heightAt)(wx, wz), 0), wz),
      badgeFade: 0,
      labelFade: 0,
      labelFreeFor: 0,
    };
    // a drag or pinch that starts on the marker moves the map, it doesn't open the card
    el.addEventListener('pointerdown', (e) => { entry.down = [e.clientX, e.clientY]; });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (entry.down && Math.hypot(e.clientX - entry.down[0], e.clientY - entry.down[1]) > 6) return;
      showPopup(entry);
    });
    container.appendChild(el);
    markers.push(entry);
    if (loc.terrainModel) {
      // The landmark lives in the terrain scene independently of the marker layer.
      const { src, diameter, forceField } = loc.terrainModel;
      const width = diameter * (continents ?? heightmap).worldSize / MAP_CONFIG.width;
      import('./terrain-model.js?v=20261229e')
        .then(({ addTerrainModel }) => addTerrainModel({
          src, forceField, width, x: wx, z: wz, ground: heightAt(wx, wz),
          scene, renderer, sun, chunks, shared, painted, lowPoly, legacy: preview,
        }))
        .then((landmark) => {
          entry.landmark = landmark;
          if (continents) landmark.bounds.getBoundingSphere(continents.landmarkFocus);
          if (forceField) entry.field = createForceField(scene, camera, landmark);
          hoverDirty = true;
        })
        .catch((err) => console.warn(`Cannot load terrain model for ${loc.name}`, err));
    } else if (loc.model) {
      // The usual badge remains usable while the model loads or if it fails.
      import('./model-marker.js?v=20261226a')
        .then(({ loadModelMarker }) => loadModelMarker(loc.model, entry.badge))
        .then((layout) => { entry.layoutModel = layout; })
        .catch((err) => console.warn(`Cannot load marker for ${loc.name}`, err));
    }
  });
  measureLabels();
  document.fonts.ready.then(measureLabels);
}

function measureLabels() {
  markers.forEach((m) => {
    const w = m.el.querySelector('.marker-label').offsetWidth;
    if (w) m.labelWidth = w;
  });
}

function overlaps(a, b, pad) {
  return a.l < b.r + pad && b.l < a.r + pad && a.t < b.b + pad && b.t < a.b + pad;
}

const projected = new THREE.Vector3();

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

// step a marker's fades towards whether its badge and label should be visible
function stepFades(m, badgeOn, labelOn, dt) {
  const step = dt / FADE_TIME;
  m.labelFreeFor = labelOn ? m.labelFreeFor + dt : 0;
  const labelWanted = badgeOn && labelOn && m.labelFreeFor >= LABEL_DELAY;
  m.badgeFade = THREE.MathUtils.clamp(m.badgeFade + (badgeOn ? step : -step), 0, 1);
  m.labelFade = THREE.MathUtils.clamp(m.labelFade + (labelWanted ? step : -step), 0, 1);

  const b = smoothstep(m.badgeFade);
  const l = smoothstep(m.labelFade);
  m.badge.style.opacity = b.toFixed(3);
  m.badge.style.setProperty('--fade-scale', (0.5 + 0.5 * b).toFixed(3));
  m.label.style.opacity = l.toFixed(3);
  m.label.style.transform = `scale(${(0.85 + 0.15 * l).toFixed(3)})`;
  m.el.classList.toggle('is-hidden', !badgeOn);
}

function updateOverlays(dt) {
  const w = renderer.domElement.clientWidth;
  const h = renderer.domElement.clientHeight;
  const size = markerSize();
  const dist = cameraDistance();
  const tilt = tiltFor(dist);

  function placeAt({ m, x, z }) {
    m.el.style.transform = `translate(${x - 65}px, ${m.box.t}px)`;
    m.el.style.zIndex = String(Math.round((1 - z) * 1e6));
  }

  const shown = [];
  markers.forEach((m) => {
    projected.copy(m.landmark?.peak || m.world).project(camera);
    // hidden markers stay in the DOM and fade out in place
    const hidden = hiddenTypes.has(m.loc.type);
    // A visible terrain model can still anchor its card with its icon layer off.
    if ((hidden && !(m === openPopup && m.landmark)) || projected.z >= 1) {
      m.box = null;
      stepFades(m, false, false, dt);
      return;
    }
    const x = (projected.x + 1) / 2 * w;
    // Leave room between the label and the spire.
    const lift = m.field ? m.field.labelLift * h / dist : 0;
    const gap = m.landmark ? size / 2 + LABEL_GAP + LABEL_HEIGHT + 7 + lift : 0;
    const y = (1 - projected.y) / 2 * h - gap;
    const width = m.layoutModel ? THREE.MathUtils.clamp(0.43 * h / dist, size * 1.6, 240) : size;
    const { top, bottom } = m.layoutModel
      ? m.layoutModel(width, tilt)
      : { top: size / 2, bottom: size / 2 };
    m.box = { l: x - width / 2, r: x + width / 2, t: y - top, b: y + bottom };
    if (hidden) stepFades(m, false, false, dt);
    else shown.push({ m, x, z: projected.z });
  });

  // the open card's marker first, then the more important places; a marker that would
  // sit on one already placed waits until the map is zoomed in far enough
  shown.sort((a, b) => (b.m === openPopup) - (a.m === openPopup)
    || PRIORITY[a.m.loc.type] - PRIORITY[b.m.loc.type]);
  const badges = [];
  const placed = shown.filter((s) => {
    const box = s.m.box;
    const free = s.m === openPopup || !badges.some((o) => overlaps(box, o, 2));
    if (free) badges.push(box);
    else {
      stepFades(s.m, false, false, dt);
      placeAt(s);
    }
    return free;
  });

  // labels go in the same order and never cover a badge or another label
  const taken = [...badges];
  placed.forEach(({ m, x, z }) => {
    const lw = m.labelWidth || 0;
    const top = m.box.b + LABEL_GAP;
    const box = { l: x - lw / 2, r: x + lw / 2, t: top, b: top + LABEL_HEIGHT };
    const inside = box.l >= 4 && box.r <= w - 4;
    const free = inside && !taken.some((o) => overlaps(box, o, 4));
    stepFades(m, true, free, dt);
    if (free) taken.push(box);
    placeAt({ m, x, z });
  });

  if (openPopup) {
    const popup = document.getElementById('loc-popup');
    if (hiddenTypes.has(openPopup.loc.type) && !openPopup.landmark) {
      closePopup();
      return;
    }
    popup.hidden = !mobileQuery.matches && !openPopup.box;
    if (popup.hidden) return;
    // Viewer cards and mobile bottom sheets have a stable position set by CSS.
    if (mobileQuery.matches || openPopup.loc.viewer) {
      popup.style.transform = '';
      return;
    }
    projected.copy(openPopup.world).project(camera);
    const x = (projected.x + 1) / 2 * w;
    const y = (1 - projected.y) / 2 * h;
    const pw = popup.offsetWidth;
    const ph = popup.offsetHeight;
    const railRight = document.querySelector('.rail').getBoundingClientRect().right;

    // above the marker, else under its label, else wherever covers it least
    const above = openPopup.box.t - 10 - ph;
    const below = openPopup.box.b + LABEL_GAP + LABEL_HEIGHT + 10;
    let top;
    if (above >= 8) top = above;
    else if (below + ph <= h - 8) top = below;
    else top = y - 8 > h - y ? Math.max(8, above) : Math.min(below, h - 8 - ph);

    let left = THREE.MathUtils.clamp(x - pw / 2, railRight + 8, Math.max(railRight + 8, w - pw - 8));
    let cardLeft = openPopup.box.r + 16;
    if (openPopup.landmark) {
      projected.copy(openPopup.landmark.right).project(camera);
      cardLeft = Math.max(cardLeft, (projected.x + 1) / 2 * w + 20);
    }
    if ((openPopup.landmark || openPopup.layoutModel) && cardLeft + pw <= w - 8) {
      left = cardLeft;
      top = THREE.MathUtils.clamp(y - ph / 2, 8, h - ph - 8);
    }
    // step past the layers panel rather than sit on it
    if (isOpen('layers-panel')) {
      const pr = document.getElementById('layers-panel').getBoundingClientRect();
      const panel = { l: pr.left, r: pr.right, t: pr.top, b: pr.bottom };
      if (overlaps({ l: left, r: left + pw, t: top, b: top + ph }, panel, 8)) left = panel.r + 12;
    }
    popup.style.transform = `translate(${left}px, ${top}px)`;
  }
}

const modelWindow = document.getElementById('model-window');
let lastFrame = 0;
let mapFrame;

function openModelWindow(viewer) {
  if (modelWindow.open) return;
  clearHover();
  // Only the active viewer owns a 3D scene. Removing the frame also drops
  // its model modules, event listeners and animation state.
  const frame = document.createElement('iframe');
  frame.title = viewer.title;
  frame.src = viewer.href;
  modelWindow.append(frame);
  modelWindow.showModal();
  cancelAnimationFrame(mapFrame);
  modelWindow.addEventListener('close', () => {
    frame.remove();
    lastFrame = 0;
    mapFrame = requestAnimationFrame(animate);
  }, { once: true });
}

function animate(now) {
  const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.1) : 0;
  lastFrame = now;
  stepTween(now);
  controls.update(dt);
  updateHover(dt);
  if (preview) updateTiles(dt);
  updateAir(now);
  if (continents) continents.draw(cameraDistance(), openPopup, dt);
  else renderer.render(scene, camera);
  updateOverlays(dt);
  mapFrame = requestAnimationFrame(animate);
}

// ---------- UI ----------

function buildLayerRows() {
  const rows = document.getElementById('layer-rows');
  LAYER_TYPES.forEach((t) => {
    const row = document.createElement('div');
    row.className = 'layer-row active';
    row.dataset.key = t.key;
    row.innerHTML = `
      <div class="swatch">${iconSvg(t.icon, 18)}</div>
      <span class="label">${t.label}</span>
      <span class="switch" aria-hidden="true"></span>
    `;
    row.addEventListener('click', () => {
      const active = row.classList.toggle('active');
      if (active) hiddenTypes.delete(t.key);
      else hiddenTypes.add(t.key);
    });
    rows.appendChild(row);
  });
}

function setPanel(panel) {
  // search lands on the card's spot, and on phones every panel shares the bottom with it
  if (panel === 'search' || (panel && (mobileQuery.matches || openPopup?.loc.viewer))) closePopup();
  document.getElementById('search-overlay').classList.toggle('open', panel === 'search');
  document.getElementById('layers-panel').classList.toggle('open', panel === 'layers');
  document.getElementById('btn-search').classList.toggle('active', panel === 'search');
  document.getElementById('btn-layers').classList.toggle('active', panel === 'layers');
  if (panel === 'search') document.getElementById('search-input').focus();
}

function initSearch() {
  const input = document.getElementById('search-input');
  const results = document.getElementById('search-results');

  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    results.innerHTML = '';
    if (!q) return;
    const matches = locationsIndex.filter((l) => l.name.toLowerCase().includes(q)).slice(0, 8);
    matches.forEach((loc) => {
      const typeLabel = (typeOf(loc.type) || {}).one || loc.type;
      const item = document.createElement('div');
      item.className = 'search-result-item';
      item.innerHTML = `${loc.name}<span class="type">${typeLabel}</span>`;
      item.addEventListener('click', () => {
        if (hiddenTypes.has(loc.type)) {
          hiddenTypes.delete(loc.type);
          const row = document.querySelector(`.layer-row[data-key="${loc.type}"]`);
          if (row) row.classList.add('active');
        }
        const entry = markers.find((m) => m.loc.id === loc.id);
        results.innerHTML = '';
        input.value = '';
        setPanel(null);
        showPopup(entry, Math.min(cameraDistance(), 4));
      });
      results.appendChild(item);
    });
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-overlay') && !e.target.closest('#btn-search')) {
      results.innerHTML = '';
    }
  });
}

function initControls() {
  const zoomBy = (factor) => flyTo(controls.view.target.x, controls.view.target.z, cameraDistance() * factor, 300);
  document.getElementById('zoom-in').addEventListener('click', () => zoomBy(0.6));
  document.getElementById('zoom-out').addEventListener('click', () => zoomBy(1 / 0.6));

  document.getElementById('btn-search').addEventListener('click', () => {
    const isOpen = document.getElementById('search-overlay').classList.contains('open');
    setPanel(isOpen ? null : 'search');
  });
  document.getElementById('btn-layers').addEventListener('click', () => {
    const isOpen = document.getElementById('layers-panel').classList.contains('open');
    setPanel(isOpen ? null : 'layers');
  });
  document.getElementById('btn-fullscreen').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  });
  document.querySelector('.loc-popup-close').addEventListener('click', closePopup);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && openPopup && !modelWindow.open) closePopup();
  });
  document.querySelector('.loc-popup-body').addEventListener('click', (event) => {
    if (event.target.closest('.loc-viewer') && openPopup?.loc.viewer) {
      openModelWindow(openPopup.loc.viewer);
    }
  });
  modelWindow.querySelector('.viewer-close').addEventListener('click', () => modelWindow.close());
  modelWindow.addEventListener('click', (event) => {
    if (event.target === modelWindow) modelWindow.close();
  });

  setPanel(null);
}

// Comparison tools exist only at ?terrain=lowpoly. Reuse the camera,
// landmarks, water and atmosphere when switching between surfaces.
async function initTerrainPreview() {
  const { createLowPoly } = await import('./low-poly.js?v=2');
  lowPoly = await createLowPoly(shared, heightmap.worldSize);
  scene.add(lowPoly.mesh);
  const panel = document.getElementById('terrain-preview');
  function select(mode) {
    painted.visible = mode === 'painted';
    lowPoly.mesh.visible = !painted.visible;
    lowPoly.clay.value = mode === 'clay';
    document.getElementById('markers').hidden = lowPoly.clay.value;
    if (lowPoly.clay.value) closePopup();
    for (const m of markers) {
      const { x, z } = m.world;
      m.world.y = Math.max(0, painted.visible ? heightAt(x, z) : lowPoly.heightAt(x, z));
    }
    for (const button of panel.querySelectorAll('[data-mode]')) {
      button.setAttribute('aria-pressed', button.dataset.mode === mode);
    }
  }
  panel.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.mode) select(button.dataset.mode);
    else {
      closePopup();
      flyTo(0, 0, fitDistance());
    }
  });
  setPanel(null);
  select('low');
  controls.jump(new THREE.Vector3(0, 0, -2.72), mobileQuery.matches ? 5.2 : 3.65);
  panel.hidden = false;
  document.getElementById('splash').classList.add('hidden');
}

async function main() {
  buildLayerRows();
  initControls();
  initSearch();
  const locations = fetch('data/locations.json', { cache: 'no-cache' })
    .then(res => res.json())
    .catch(err => { console.warn('Cannot load map locations', err); return []; });

  try {
    initScene();
    if (preview) {
      const [img, tiles] = await Promise.all([loadMapImage(), loadTiles()]);
      await loadHeightmap(img);
      buildTerrain(tiles);
      await initTerrainPreview();
      buildPreviewClouds(heightmap.worldSize);
    } else {
      const { loadContinents } = await import('./continents.js?v=20261229g');
      continents = await loadContinents(scene, renderer, camera, clouds);
    }
    renderLocations(await locations);
    requestAnimationFrame(now => {
      animate(now);
      document.getElementById('splash').classList.add('ready');
    });
  } catch (err) {
    console.error(err);
    document.getElementById('splash').classList.add('hidden');
    document.getElementById('map-placeholder').hidden = false;
  }
}

main();
