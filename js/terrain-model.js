import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The city is a static landmark. Its eight tiers share the same five
// materials, so batch their parts once in model space before placement.
function batchCity(root) {
  const groups = new Map();
  root.updateMatrixWorld(true);
  root.traverse(part => {
    if (!part.isMesh) return;
    if (!groups.has(part.material)) groups.set(part.material, []);
    groups.get(part.material).push(part.geometry.clone().applyMatrix4(part.matrixWorld));
  });
  const result = new THREE.Group();
  for (const [material, geometries] of groups) {
    const merged = mergeGeometries(geometries);
    if (!merged) return root;
    result.add(new THREE.Mesh(merged, material));
  }
  return result;
}

// Match the cool shadows and warm, muted highlights of tools/bake-map.mjs.
// Grade only the GLB, leaving the water and the painted terrain untouched.
function gradeCity(shader, shared) {
  const { uHazeNear, uHazeFar, uHazeColor } = shared;
  Object.assign(shader.uniforms, { uHazeNear, uHazeFar, uHazeColor });
  shader.fragmentShader = `
    uniform float uHazeNear, uHazeFar;
    uniform vec3 uHazeColor;
  ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
    outgoingLight = reflectedLight.indirectDiffuse * vec3(0.36, 0.56, 1.24)
                  + reflectedLight.directDiffuse * vec3(4.5, 4.25, 4.0)
                  + totalSpecular + totalEmissiveRadiance;
    outgoingLight = mix(outgoingLight, vec3(luminance(outgoingLight)), 0.22);
    #include <opaque_fragment>
  `).replace('#include <fog_fragment>', `
    float haze = smoothstep(uHazeNear, uHazeFar, length(vViewPosition));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uHazeColor, haze * 0.55);
    #include <fog_fragment>
  `);
}

// Receive shadows on the original terrain without changing its heights.
function addGroundShadows(scene, chunks, x, z, radius) {
  const shadow = new THREE.ShadowMaterial({
    color: '#131b2b', opacity: 0.54, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  // Soften the contact between the circular plinth and the painted ground.
  shadow.onBeforeCompile = (shader) => {
    shader.uniforms.uFootprint = { value: new THREE.Vector3(x, z, radius) };
    shader.vertexShader = `
      uniform vec3 uFootprint;
      varying float vRadius;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vRadius = distance(position.xz, uFootprint.xy) / uFootprint.z;
    `);
    shader.fragmentShader = `
      varying float vRadius;
    ` + shader.fragmentShader.replace('#include <fog_fragment>', `
      float contact = 1.0 - smoothstep(0.94, 1.25, vRadius);
      float falloff = 1.0 - smoothstep(0.95, 2.45, vRadius);
      gl_FragColor.a = max(gl_FragColor.a * 0.6 * falloff, contact * opacity);
      #include <fog_fragment>
    `);
  };
  for (const { cx, cz, half, geometry } of chunks) {
    if (Math.abs(cx - x) > half + 3 * radius || Math.abs(cz - z) > half + 3 * radius) continue;
    geometry.computeVertexNormals();
    const receiver = new THREE.Mesh(geometry, shadow);
    receiver.receiveShadow = true;
    receiver.renderOrder = 1;
    scene.add(receiver);
  }
}

export async function addTerrainModel({ src, width, x, z, ground, scene, renderer, sun, chunks, shared, painted, lowPoly, legacy }) {
  const { scene: model } = await new GLTFLoader().loadAsync(src);
  const city = legacy ? model : batchCity(model);
  const bounds = new THREE.Box3().setFromObject(city, true);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = width / Math.max(size.x, size.z);
  city.scale.setScalar(scale);
  city.position.set(x - center.x * scale, ground - bounds.min.y * scale, z - center.z * scale);
  city.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = child.receiveShadow = true;
    if (legacy) child.material.onBeforeCompile = (shader) => gradeCity(shader, shared);
  });
  scene.add(city);
  city.updateMatrixWorld(true);
  const landmark = {
    model: city,
    bounds: bounds.clone().applyMatrix4(city.matrixWorld),
    peak: new THREE.Vector3(x, city.position.y + bounds.max.y * scale, z),
    right: new THREE.Vector3(x + width / 2, ground + width * 0.1, z),
  };
  if (!legacy) {
    // The southeast edge of Solatorin's plinth projects beyond the cliff.
    // Extend its underside into the water without changing the coast mesh.
    const bottom = shared.uSea.value - width * .02;
    const support = new THREE.Mesh(
      new THREE.CylinderGeometry(width * .485, width * .5, ground - bottom, 64, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x504840, roughness: .95 }),
    );
    support.position.set(x, (ground + bottom) / 2, z);
    support.castShadow = support.receiveShadow = true;
    scene.add(support);
    renderer.shadowMap.needsUpdate = true;
    return landmark;
  }
  addGroundShadows(painted, chunks, x, z, width / 2);
  if (lowPoly) {
    addGroundShadows(lowPoly.mesh, [{ cx: x, cz: z, half: 0, geometry: lowPoly.mesh.geometry }], x, z, width / 2);
  }

  // The landmark and sun never move, so render the depth map just once.
  sun.position.sub(sun.target.position);
  sun.target.position.set(x, ground, z);
  sun.position.add(sun.target.position);
  scene.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -width, right: width, top: width * 1.25, bottom: -width, near: 0.1, far: 2,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = width * 0.002;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  return landmark;
}
