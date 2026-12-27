import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Keep the detailed miniature in the marker layer so hills never obscure the
// pedestal. Panning only moves the canvas. Redraw it when the viewing angle changes.
export async function loadModelMarker(url, badge) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene: model } = await loader.loadAsync(url);
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const diameter = Math.max(size.x, size.z);
  const center = bounds.getCenter(new THREE.Vector3());
  model.scale.setScalar(1 / diameter);
  model.position.set(-center.x, -bounds.min.y, -center.z).divideScalar(diameter);

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(480, 560, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.85;
  const scene = new THREE.Scene();
  const room = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room).texture;
  scene.environmentIntensity = 0.32;
  room.dispose();
  pmrem.dispose();
  const sun = new THREE.DirectionalLight('#fff1d9', 2.2);
  sun.position.set(-5, 6, 2);
  // The buildings and light are fixed. Bake the shadows once for all zoom levels.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -0.6, right: 0.6, bottom: -0.6, top: 1.1, near: 6, far: 10 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.001;
  model.traverse((child) => {
    if (child.isMesh) child.castShadow = child.receiveShadow = true;
  });
  scene.add(model, sun);

  const camera = new THREE.OrthographicCamera(-0.54, 0.54, 1, -0.5, 0.1, 10);
  let lastAngle;
  function layout(width, tilt) {
    // Keep the spire visible even at the almost top-down world overview.
    const angle = Math.round((1 + tilt) * 50) / 100;
    if (angle !== lastAngle) {
      camera.position.set(0, 3 * Math.cos(angle), 3 * Math.sin(angle));
      camera.lookAt(0, 0, 0);
      camera.top = Math.sin(angle) * size.y / diameter + 0.04;
      camera.bottom = -Math.cos(angle) * 0.5 - 0.03;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      lastAngle = angle;
    }
    const scale = width / (camera.right - camera.left);
    const top = camera.top * scale;
    const bottom = -camera.bottom * scale;
    badge.style.width = `${width}px`;
    badge.style.height = `${top + bottom}px`;
    return { top, bottom };
  }

  badge.replaceChildren(renderer.domElement);
  badge.classList.add('marker-model');
  return layout;
}
