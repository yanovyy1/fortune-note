import * as THREE from 'three';

// Pick a new heading only while the previous turn has fully unwound.
const TURN_START = .08;

// Exact critically damped response. Keep velocity when the mouse reverses
// direction, including when it leaves halfway through the opening.
function spring() {
  let value = 0, velocity = 0;
  return (target, rate, dt, instant) => {
    if (value === target && velocity === 0) return value;
    const delta = value - target;
    const decay = Math.exp(-rate * dt);
    const step = (velocity + rate * delta) * dt;
    value = target + (delta + step) * decay;
    velocity = (velocity - rate * step) * decay;
    if (instant || (Math.abs(value - target) < .0001 && Math.abs(velocity) < .001)) {
      value = target;
      velocity = 0;
    }
    return value;
  };
}

// Ramp up buoyancy before the tower follows it. Sampling the middle of
// the frame keeps the timing consistent as the frame rate changes.
function advanceFlight(tower, rising, dt, reduced) {
  const rate = rising ? 1 / 1.6 : -1 / .86;
  const target = THREE.MathUtils.smoothstep(tower.progress + rate * dt / 2, 0, 1);
  tower.progress = reduced ? 0 : THREE.MathUtils.clamp(tower.progress + rate * dt, 0, 1);
  return tower.flight(reduced ? 0 : target, 10, dt, reduced);
}

// Lighting from the field reaches the roofs more strongly than the bases.
// Add a little emission so the selected facade stays legible in shadow.
export function lightTowers(shader) {
  const varying = 'varying vec3 vTowerLight;\n';
  shader.vertexShader = varying + shader.vertexShader.replace('#include <color_vertex>', `
    #include <color_vertex>
    vTowerLight = (batchingColor - 1.) * mix(.06, .30, smoothstep(0., 3.5, position.y));
  `);
  shader.fragmentShader = varying + shader.fragmentShader.replace('#include <emissivemap_fragment>', `
    #include <emissivemap_fragment>
    totalEmissiveRadiance += vTowerLight * (.55 + .45 * diffuseColor.rgb);
  `);
}

// The GLB groups each tower's stone, gold, roof and windows under one ID.
// Keep five material batches, with a pickable instance for each part.
export function createTowers(root, diameter) {
  const model = new THREE.Group();
  const towers = new Map(), groups = new Map();
  const tint = new THREE.Color();
  root.updateMatrixWorld(true);
  root.traverse(part => {
    if (!part.isMesh) return;
    const id = part.parent.userData.id; // 0 is the fixed plinth
    if (id && !towers.has(id)) {
      const bounds = new THREE.Box3().setFromObject(part.parent);
      const height = bounds.max.y - bounds.min.y;
      const pivot = new THREE.Vector3().setFromMatrixPosition(part.parent.matrixWorld);
      pivot.y = bounds.min.y + height * .25;
      towers.set(id, {
        pivot, radial: pivot.clone().setY(0).normalize(), parts: [],
        // Limit roof travel under the dome, giving shorter towers more tilt.
        maxTilt: Math.min(.19, .07 * diameter / height), heading: 0, sway: 0,
        focus: spring(), weight: 0, lastFocus: 0,
        flight: spring(), progress: 0, lift: 0, delay: 0, turn: 0,
        phase: Math.random() * Math.PI * 2, speed: 1.3 + Math.random() * .8,
      });
    }
    if (!groups.has(part.material)) groups.set(part.material, []);
    groups.get(part.material).push(part);
  });
  for (const [material, parts] of groups) {
    const vertices = parts.reduce((n, p) => n + p.geometry.attributes.position.count, 0);
    const indices = parts.reduce((n, p) => n + (p.geometry.index?.count ?? 0), 0);
    const batch = new THREE.BatchedMesh(parts.length, vertices, indices, material);
    batch.sortObjects = batch.perObjectFrustumCulled = false;
    batch.userData.towerIds = [];
    for (const part of parts) {
      const id = part.parent.userData.id;
      const slot = batch.addInstance(batch.addGeometry(part.geometry));
      batch.setMatrixAt(slot, part.matrixWorld);
      batch.setColorAt(slot, tint);
      batch.userData.towerIds[slot] = id;
      const tower = towers.get(id);
      if (tower) {
        // Rotate the whole tower about a point low in its body.
        const local = new THREE.Matrix4().makeTranslation(tower.pivot.clone().negate());
        tower.parts.push({ batch, slot, local: local.multiply(part.matrixWorld) });
      }
    }
    model.add(batch);
  }

  const axis = new THREE.Vector3(), lean = new THREE.Matrix4();
  const shift = new THREE.Vector3(), pose = new THREE.Matrix4(), matrix = new THREE.Matrix4();
  let time = 0, flying = false, active = false;

  function launch() {
    // Sample without replacement. A quick re-entry catches towers still
    // in the air immediately, without restarting their oscillation.
    const waiting = [...towers.values()].filter(tower => tower.lift < TURN_START);
    let delay = 0;
    while (waiting.length) {
      const index = Math.floor(Math.random() * waiting.length);
      const [tower] = waiting.splice(index, 1);
      tower.delay = delay;
      const direction = Math.random() < .5 ? -1 : 1;
      tower.turn = direction * THREE.MathUtils.degToRad(20 + Math.random() * 12);
      tower.heading = Math.random() * Math.PI * 2;
      tower.sway = (Math.random() < .5 ? -1 : 1) * (.34 + Math.random() * .25);
      delay += .11 + Math.random() * .07;
    }
  }

  function aim(hit) {
    const selected = towers.get(hit.object.userData.towerIds[hit.batchId]);
    for (const tower of towers.values()) {
      // A longer falloff along Z carries the light into the next row.
      if (!selected || tower === selected) {
        tower.weight = selected ? 1 : 0;
        continue;
      }
      const dx = (tower.pivot.x - selected.pivot.x) / (.30 * diameter);
      const dz = (tower.pivot.z - selected.pivot.z) / (.44 * diameter);
      tower.weight = .58 * Math.exp(-dx * dx - dz * dz);
    }
  }

  function update(hover, dt, reduced) {
    if (!hover && !active) return;
    if (hover && !reduced && !flying) launch();
    flying = hover && !reduced;
    time += dt;
    active = hover;
    for (const tower of towers.values()) {
      const focus = tower.focus(hover ? tower.weight : 0, hover ? 15 : 11, dt, reduced);
      // Finish the last few pixels of a landing during the wait, then
      // integrate only the part of this frame after the scheduled takeoff.
      const wait = flying ? Math.min(dt, tower.delay) : 0;
      tower.delay -= wait;
      if (wait > 0) advanceFlight(tower, false, wait, reduced);
      const lift = advanceFlight(tower, flying, dt - wait, reduced);
      active ||= focus !== 0 || lift !== 0 || tower.progress !== 0;
      if (!lift && !tower.lift && focus === tower.lastFocus) continue;
      tower.lift = lift;
      // Introduce the floating motion as the ascent levels off.
      const phase = time * tower.speed + tower.phase;
      const bob = Math.sin(phase) * THREE.MathUtils.smoothstep(lift, .45, 1);
      // Leave room for the corners of the wider bases as they turn.
      shift.copy(tower.radial).multiplyScalar(.052);
      shift.y = .098 + .014 * bob;
      shift.multiplyScalar(diameter * lift).add(tower.pivot);
      const angle = tower.turn * THREE.MathUtils.smoothstep(lift, TURN_START, 1);
      // Let the tilt direction drift independently from the tower's yaw.
      const heading = tower.heading + time * tower.sway;
      axis.set(Math.cos(heading), 0, Math.sin(heading));
      const tilt = tower.maxTilt * (.8 + .2 * Math.cos(phase)) * THREE.MathUtils.smoothstep(lift, .25, 1);
      lean.makeRotationAxis(axis, tilt);
      pose.makeRotationY(angle).premultiply(lean).setPosition(shift);
      tint.setRGB(1 + .24 * focus, 1 + .54 * focus, 1 + .58 * focus);
      for (const { batch, slot, local } of tower.parts) {
        matrix.multiplyMatrices(pose, local);
        batch.setMatrixAt(slot, matrix);
        if (focus !== tower.lastFocus) batch.setColorAt(slot, tint);
      }
      tower.lastFocus = focus;
    }
  }

  return { model, aim, update };
}
