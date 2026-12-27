import * as THREE from 'three';
import { hash } from './sculpt.mjs?v=20261226b';

// Paint the actual planes of the new mesh. Only the sea uses the existing
// overview. Barycentric coordinates anchor short pencil strokes to real edges.
const vertexShader = /* glsl */ `
  #include <fog_pars_vertex>
  attribute vec3 climate;
  attribute vec3 bary;
  attribute float pencil;
  varying vec3 vPos, vClimate, vBary;
  varying float vPencil;
  void main() {
    vPos = position;
    vClimate = climate;
    vBary = bary;
    vPencil = pencil;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const fragmentShader = /* glsl */ `
  #include <fog_pars_fragment>
  uniform sampler2D uOverview, uBrush;
  uniform float uSea, uSize, uHazeNear, uHazeFar;
  uniform vec3 uHazeColor;
  uniform bool uClay;
  varying vec3 vPos, vClimate, vBary;
  varying float vPencil;

  void main() {
    vec2 uv = vPos.xz / uSize + 0.5;
    float h = vPos.y - uSea;
    vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
    float light = dot(n, normalize(vec3(-0.55,0.7,-0.45)));
    float slope = 1. - n.y;
    float dry = smoothstep(0.08,0.88,vClimate.x);
    float cavity = vClimate.y;
    float shadow = vClimate.z;
    vec3 grass = mix(vec3(0.245,0.338,0.237), vec3(0.447,0.496,0.302), smoothstep(-0.04,0.09,vPos.y));
    vec3 gold = mix(vec3(0.545,0.439,0.297), vec3(0.679,0.586,0.409), smoothstep(0.74,0.99,n.y));
    vec3 ground = mix(grass,gold,dry);
    vec3 stone = mix(vec3(0.434,0.464,0.514), vec3(0.56,0.49,0.426), dry);
    float rock = smoothstep(0.06,0.20,slope + smoothstep(0.1,0.2,vPos.y)*0.18);
    vec3 col = mix(ground,stone,rock);
    col = mix(vec3(0.675,0.59,0.458),col,smoothstep(0.002,0.012,h));
    float snow = smoothstep(0.165,0.19,vPos.y - slope*0.136);
    col = mix(col,vec3(0.866,0.904,0.931),snow);
    if (uClay) col = vec3(0.74,0.716,0.67);

    float lit = smoothstep(-0.51,1.05,light) * (1.-0.68*shadow);
    col *= mix(vec3(0.365,0.422,0.583),vec3(1.172,1.092,0.954),lit);
    col *= 1. - 0.34*cavity;
    col += vec3(0.042,0.049,0.069) * slope * (1.-lit);

    vec2 p = vec2(vPos.x+vPos.z*0.46,vPos.z-vPos.x*0.42+vPos.y);
    float brush = texture2D(uBrush, p*1.6).r - 0.5;
    float grain = texture2D(uBrush, p.yx*5.2).r - 0.5;
    vec3 dp = max(fwidth(vBary),vec3(0.00001));
    if (!uClay) {
      float wash = texture2D(uBrush, p*0.17).r - 0.5;
      col *= 1. + 0.14*wash + 0.15*brush + 0.078*grain;
      vec3 edge = vBary/dp;
      float bevel = 1.-smoothstep(0.,1.35,min(edge.x,min(edge.y,edge.z)));
      col += vec3(0.10,0.092,0.075)*bevel*rock*lit;
      float t = vBary.y;
      float dist = edge.x;
      float drift = 0.63+0.29*sin(14.*t+vPencil*17.)+0.32*brush;
      float line = 1.-smoothstep(0.12,1.12,abs(dist-drift));
      float taper = smoothstep(0.04,0.26,t)*(1.-smoothstep(0.65,0.92,t));
      vec3 ink = vPencil < 0.35 ? vec3(0.298,0.882,0.765) :
                 vPencil < 0.69 ? vec3(0.769,0.329,0.482) : vec3(0.11,0.105,0.134);
      if (vPencil > 0.) col = mix(col,ink,0.81*line*taper*smoothstep(0.02,0.17,slope));
    }

    vec3 sea = texture2D(uOverview,uv).rgb;
    col = mix(sea,col,smoothstep(0.001,0.004,h));
    float haze = smoothstep(uHazeNear,uHazeFar,distance(cameraPosition,vPos));
    col = mix(col,uHazeColor,haze*0.55);
    gl_FragColor = vec4(col,1.-smoothstep(0.42,0.5,length(uv-0.5)));
    #include <fog_fragment>
  }
`;

export async function createLowPoly(shared, worldSize) {
  const response = await fetch('assets/map/low-poly.bin?v=2');
  if (!response.ok) throw Error('Cannot load low-poly mesh');
  const buf = await response.arrayBuffer();
  const [count, length] = new Uint32Array(buf, 0, 2);
  const data = new Float32Array(buf, 8, count * 6);
  const indices = new Uint32Array(buf, 8 + count * 24, length);
  const position = new Float32Array(length * 3);
  const climate = new Float32Array(length * 3);
  const bary = new Uint8Array(length * 3);
  const pencil = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const k = indices[i] * 6;
    position.set(data.subarray(k, k + 3), 3 * i);
    climate.set(data.subarray(k + 3, k + 6), 3 * i);
    bary[i * 3 + i % 3] = 1;
    const face = i - i % 3;
    if (hash(face, 37) < 0.105) pencil[i] = hash(face, 11);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('climate', new THREE.BufferAttribute(climate, 3));
  geometry.setAttribute('bary', new THREE.BufferAttribute(bary, 3));
  geometry.setAttribute('pencil', new THREE.BufferAttribute(pencil, 1));
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...shared,
    uSize: { value: worldSize }, uClay: { value: false },
  };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true, fog: true,
  }));
  const ray = new THREE.Raycaster();
  ray.ray.direction.set(0, -1, 0);
  function heightAt(x, z) {
    ray.ray.origin.set(x, worldSize, z);
    return ray.intersectObject(mesh, false)[0]?.point.y ?? shared.uSea.value;
  }
  return { mesh, heightAt, clay: uniforms.uClay };
}
