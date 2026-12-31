import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createDepthOfField } from './depth-of-field.js?v=20261229i';
import { createOuterFog } from './outer-fog.js?v=20261227m';
import { ocean } from './ocean.js?v=20261231a';

// Match the painted atlas in the pigment layer, before AO, metal and light.
// Soft colour ranges keep the brushwork and transitions in each GLB intact.
function gradeClay(shader, darkGrade) {
  shader.uniforms.darkGrade = darkGrade;
  shader.fragmentShader = 'uniform bool darkGrade;\n' + shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
    #include <map_fragment>
    vec3 paint = sqrt(max(diffuseColor.rgb, vec3(0.)));
    float warmth = (paint.r - paint.g) / (paint.g + .04);
    float grass = smoothstep(.03, .23, (paint.g - paint.b) / (paint.g + .04))
                * (1. - smoothstep(.0, .14, warmth));
    float ochre = smoothstep(.13, .32, (paint.r - paint.b) / (paint.r + .04));
    float snow = smoothstep(.69, .90, min(paint.b, paint.g));
    vec3 sand = mix(vec3(.93, .97, .87), vec3(.80, 1., .77), smoothstep(.14, .30, warmth));
    vec3 tint = mix(vec3(.79, .94, 1.09), sand, ochre);
    tint = mix(tint, vec3(.84, .96, .91), grass);
    #ifdef ARKLAV
      // Lift the darker steppe and scrub without bleaching the beach.
      float lowland = max(grass, ochre) * (1. - smoothstep(.49, .81, paint.r));
      tint *= 1. + lowland * vec3(.46, .52, .16);
    #endif
    tint = mix(tint, vec3(.87, .96, 1.06), snow);
    diffuseColor.rgb *= tint;

    if (darkGrade) {
      // Linear RGB multipliers relative to the painted luminance. Keep the
      // fine changes in value and a little of the original pigment in each band.
      float value = luminance(diffuseColor.rgb);
      // Fortune Note slate (#21303f) through to pale mint (#d3eeed).
      vec3 slate = mix(vec3(.24, .45, .70), vec3(.56, .78, .96), smoothstep(.08, .42, value));
      vec3 patina = vec3(.12, .46, .54);
      vec3 clay = mix(vec3(.36, .34, .35), vec3(.48, .32, .29), smoothstep(.12, .32, warmth));
      vec3 pigment = mix(slate, clay, ochre);
      pigment = mix(pigment, patina, grass * (1. - smoothstep(.30, .54, value)));
      // Pale beach sand can share the hue of dry grass.
      pigment = mix(pigment, vec3(.55, .54, .52), ochre * smoothstep(.41, .70, value));
      pigment = mix(pigment, vec3(.65, .95, 1.08), snow);
      diffuseColor.rgb = mix(diffuseColor.rgb, value * pigment, .90);
    }
  `);
}

export async function loadContinents(scene, renderer, camera, clouds) {
  const base = MAP_CONFIG.continents;
  const response = await fetch(base + 'manifest.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Cannot load continent manifest: ' + response.status);
  const { worldSize, sea, continents } = await response.json();
  if (continents.length !== 3 || sea !== MAP_CONFIG.seaLevel * MAP_CONFIG.heightScale) {
    throw new Error('Continent manifest does not match the map');
  }
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const images = new THREE.ImageLoader();
  const darkGrade = { value: true };
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const parts = await Promise.all(continents.map(async ({id, glb, jpg, bounds}) => {
    const [{ scene: model }, coast] = await Promise.all([
      loader.loadAsync(base + id + '.glb?v=' + glb),
      images.loadAsync(base + id + '.jpg?v=' + jpg),
    ]);
    model.name = id;
    model.traverse(child => {
      if (!child.isMesh) return;
      child.castShadow = child.receiveShadow = true;
      child.material.map.anisotropy = anisotropy;
      child.material.normalMap.anisotropy = anisotropy;
      if (child.material.name === 'Arklav') child.material.defines.ARKLAV = 1;
      if (child.material.name !== 'Iisai') child.material.onBeforeCompile = shader => gradeClay(shader, darkGrade);
      child.material.side = child.material.shadowSide = THREE.DoubleSide;
    });
    model.updateMatrixWorld(true);
    return { model, coast, bounds };
  }));
  const land = parts.map(p => p.model);
  scene.add(...land);
  const water = ocean({worldSize, sea, parts, scene, renderer, camera});

  // Warm direct light and cool skylight share one static shadow pass.
  const sun = new THREE.DirectionalLight(0xfff4e3, 3.15);
  sun.position.set(-7, 8.5, -3.2);
  sun.castShadow = true;
  const size = Math.min(renderer.capabilities.maxTextureSize, innerWidth < 721 ? 2048 : 4096);
  sun.shadow.mapSize.set(size, size);
  const r = worldSize * .59;
  Object.assign(sun.shadow.camera, { left: -r, right: r, bottom: -r, top: r, near: 2, far: 22 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 1.05 * worldSize / size;
  sun.shadow.bias = -.00012;
  scene.add(new THREE.HemisphereLight(0xb2c2f0, 0x6878a5, .92), sun, sun.target);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  // Sample once per marker, before the separate city model is added.
  // This includes Iisai's water and the upper faces of Arklav's overhangs.
  const ray = new THREE.Raycaster();
  ray.ray.direction.set(0, -1, 0);
  function heightAt(x, z) {
    ray.ray.origin.set(x, worldSize, z);
    return Math.max(sea, ray.intersectObjects(land, true)[0]?.point.y ?? sea);
  }
  const fog = createOuterFog(camera, worldSize, sea);
  const render = createDepthOfField(renderer, camera, fog, clouds);
  const landmarkFocus = new THREE.Sphere();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  function draw(distance, selection, dt) {
    water.capture();
    if (!reducedMotion.matches) {
      water.advance(dt);
      fog.advance(dt);
    }
    render(scene, distance, selection, dt, landmarkFocus);
  }
  function setDarkGrade(enabled) {
    darkGrade.value = enabled;
    water.setDarkGrade(enabled);
  }
  setDarkGrade(true);
  return { worldSize, heightAt, draw, landmarkFocus, setDarkGrade };
}
