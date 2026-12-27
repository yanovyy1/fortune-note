import { contact } from './contact.js?v=2';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// The first child is the shared base. Each following child can be viewed in isolation.
export function inspect(city, names, details) {
  const $ = (s) => document.querySelector(s),
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
  $('main').append(renderer.domElement);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 140);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = true;
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.minZoom = 0.51;
  controls.maxZoom = 14;
  controls.autoRotateSpeed = 1.18;
  controls.maxPolarAngle = PI(0.533);
  function PI(x) {
    return x * Math.PI;
  }
  const room = new RoomEnvironment(),
    pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room, 0.025).texture;
  scene.environmentIntensity = 0.49;
  room.dispose();
  pmrem.dispose();
  const sun = new T.DirectionalLight(0xffeed9, 2.12);
  sun.position.set(-9, 11, 7);
  sun.castShadow = true;
  const shadowSize = innerWidth < 720 ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 9, bottom: -8, near: 0.1, far: 38 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.009;
  sun.shadow.bias = -0.00015;
  sun.shadow.radius = 2;
  const rim = new T.DirectionalLight(0xffe6bc, 1.25);
  rim.position.set(3, 6, -6);
  scene.add(sun, rim, new T.HemisphereLight(0xe4f0ff, 0xe6b588, 0.61));
  const placement = city.children.map(group => ({
    position: group.position.clone(),
    rotation: group.rotation.clone(),
  }));
  scene.add(city);
  const materials = new Set();
  city.traverse((o) => {
    if (o.isMesh) materials.add(o.material);
  });
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = shadowCanvas.height = 256;
  const context = shadowCanvas.getContext('2d'),
    grad = context.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(0,0,0,.8)');
  grad.addColorStop(0.64, 'rgba(0,0,0,.56)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = grad;
  context.fillRect(0, 0, 256, 256);
  const shadow = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({
      transparent: true,
      map: new T.CanvasTexture(shadowCanvas),
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -PI(0.5);
  shadow.position.y = -0.018;
  scene.add(shadow);
  const paint = contact(renderer, scene, camera, materials);
  let refresh = true;
  let selected = 0;
  let detail = false;
  let width, span;
  const buttons = names.map((name, i) => {
    const button = document.createElement('button');
    const number = document.createElement('span');
    number.textContent = i ? String(i).padStart(2, '0') : '◇';
    number.setAttribute('aria-hidden', 'true');
    button.append(number, name);
    button.onclick = () => select(i);
    $('#list').append(button);
    $('select').add(new Option(name, i));
    return button;
  });
  $('select').onchange = (event) => select(+event.target.value);

  function select(index) {
    selected = index;
    city.children.forEach((group, i) => {
      group.visible = !selected || selected === i;
      if (selected && selected === i) {
        group.position.set(0, 0, 0);
        group.rotation.set(0, 0, 0);
      } else {
        group.position.copy(placement[i].position);
        group.rotation.copy(placement[i].rotation);
      }
      buttons[i].setAttribute('aria-pressed', selected === i);
    });
    $('select').value = selected;
    refresh = true;
    view(detail);
  }

  function view(showDetail) {
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    detail = showDetail;
    $('#overview').setAttribute('aria-pressed', !detail);
    $('#detail').setAttribute('aria-pressed', detail);
    const box = new T.Box3().setFromObject(selected ? city.children[selected] : city);
    const size = box.getSize(new T.Vector3());
    width = Math.max(size.x, size.z);
    shadow.scale.setScalar(width * 1.265);
    const [x, y, z, zoomSpan, elevation, heading] = details[selected];
    const angle = PI(detail ? elevation : selected ? 0.058 : 0.116);
    const yaw = PI(detail ? heading : selected ? 0.076 : 0.018);
    const center = Math.max(size.y * 0.5 - width * (selected ? 0.06 : 0.236) * Math.tan(angle), size.y * 0.11);
    if (detail) controls.target.set(x, y, z);
    else controls.target.set(0, center, 0);
    camera.position
      .set(Math.sin(yaw) * Math.cos(angle), Math.sin(angle), Math.cos(yaw) * Math.cos(angle))
      .multiplyScalar(32)
      .add(controls.target);
    span = detail ? zoomSpan : Math.max(
      width * 1.09,
      size.y * Math.cos(angle) + width * (selected ? 1.12 : 0.574) * Math.sin(angle),
    );
    camera.zoom = 1;
    controls.update();
    resize();
  }

  function resize() {
    const w = innerWidth, h = innerHeight;
    if (!w || !h) return;
    const compact = !$('#list').offsetWidth;
    const top = compact ? $('.picker').getBoundingClientRect().bottom + 8 : 20;
    const bottom = h - $('footer').getBoundingClientRect().top + 8;
    const reserve = compact ? 0 : w - $('#list').getBoundingClientRect().left;
    const visibleHeight = Math.max(h * 0.4, h - top - bottom);
    const availableWidth = w - reserve;
    const s = detail
      ? span * Math.max(1, (0.76 * h) / availableWidth)
      : Math.max(span * h / (visibleHeight * 0.95), width * (selected ? 1.37 : 1.13) * h / availableWidth);
    camera.left = -s * w / h / 2;
    camera.right = -camera.left;
    camera.top = s / 2;
    camera.bottom = -s / 2;
    camera.setViewOffset(w, h, reserve / 2, (bottom - top) / 2, w, h);
    camera.updateProjectionMatrix();
    // Bound the depth and colour buffers on Retina and large displays.
    const ratio = Math.min(2, devicePixelRatio, Math.sqrt(1800000 / (w * h)));
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    if (renderer.domElement.clientWidth !== w || renderer.domElement.clientHeight !== h) renderer.setSize(w, h);
    schedule();
  }

  // OrbitControls emits changes until damping settles. A static view needs no loop.
  let frame = 0;
  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(draw);
  }
  function draw() {
    frame = 0;
    controls.update();
    paint(refresh);
    refresh = false;
    if (controls.autoRotate) schedule();
  }
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    cancelAnimationFrame(frame);
    controls.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  });
  $('#overview').onclick = () => view(false);
  $('#detail').onclick = () => view(true);
  $('#spin').onclick = () => {
    controls.autoRotate = !controls.autoRotate;
    $('#spin').setAttribute('aria-pressed', controls.autoRotate);
    schedule();
  };
  controls.addEventListener('change', schedule);
  renderer.shadowMap.autoUpdate = false;
  select(0);
}
