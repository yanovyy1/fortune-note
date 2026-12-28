import * as THREE from 'three';

// A separate upper ellipsoid keeps the shield out of landmark picking,
// shadow maps and the ocean's cached reflection and seabed passes.
export function createForceField(scene, camera, { bounds, towers }) {
  const size = bounds.getSize(new THREE.Vector3());
  const radius = Math.max(size.x, size.z) * .66;
  const height = size.y * 1.14;
  const palette = getComputedStyle(document.documentElement);
  const color = key => new THREE.Color(palette.getPropertyValue(key).trim());
  const uniforms = {
    aqua: { value: color('--rarity-mythic') },
    blue: { value: color('--rarity-legendary') },
    light: { value: color('--ink') },
    strength: { value: 0 },
    focusPoint: { value: new THREE.Vector3() },
    trail: { value: new THREE.Vector3() },
    origin: { value: new THREE.Vector3() },
    reveal: { value: 0 },
    lastContact: { value: new THREE.Vector3() },
    retreat: { value: 0 },
    aspect: { value: height / radius },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    // Screen: add light in proportion to the headroom in each color channel.
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcColorFactor,
    vertexShader: `
      varying vec3 localPoint, eye, surfaceNormal;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        localPoint = position;
        eye = -mv.xyz;
        surfaceNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 localPoint, eye, surfaceNormal;
      uniform vec3 aqua, blue, light, focusPoint, trail, origin, lastContact;
      uniform float strength, aspect, reveal, retreat;

      // Smooth overlapping waves on the surface, driven by displacement
      // rather than a clock so they settle when the pointer rests.
      float waves(vec3 q) {
        vec3 bend = sin(q.yzx + .7 * sin(q.zxy));
        return dot(sin(q + bend), vec3(.46, .32, .22));
      }

      float veil(vec3 p, vec3 center, vec3 scale, float progress) {
        float spread = length((p - center) * scale);
        float front = mix(-.30, 2.85, progress);
        float ripple = waves(p * scale * 6. - front * vec3(.9, 1.1, .6));
        return smoothstep(-.30, .30, front - spread + .34 * ripple * min(spread * 1.6, 1.));
      }

      // Project the diamond pattern from the opposite pole, without a seam.
      float lattice(vec3 p) {
        vec2 uv = vec2(p.x + p.z, p.x - p.z) * 7. / (1. + p.y);
        vec2 width = max(fwidth(uv), vec2(.001));
        vec2 edge = abs(fract(uv + .5) - .5) / width;
        float line = 1. - smoothstep(.08, .85, min(edge.x, edge.y));
        return line * (1. - smoothstep(.32, .8, max(width.x, width.y)));
      }

      void main() {
        vec3 p = normalize(localPoint);
        float grazing = 1. - clamp(dot(normalize(surfaceNormal), normalize(eye)), 0., 1.);
        float rim = pow(grazing, 3.);
        float base = exp(-p.y * 42.) + .42 * exp(-abs(p.y - .032) * 195.);
        vec3 scale = vec3(1., aspect, 1.);
        vec3 delta = (p - focusPoint) * scale;
        vec3 lag = (trail - focusPoint) * scale;
        float speed = smoothstep(0., .65, length(lag));
        // Stretch the gradient behind the cursor, retaining its peak at the tip.
        float along = clamp(dot(delta, lag) / (.18 + dot(lag, lag)), 0., 1.);
        float d = length(delta - .78 * along * lag);
        float flow = waves(p * scale * 6. + lag * 1.5 - trail * 2.5);
        float width = .91 + .12 * speed + (.17 + .24 * speed) * flow;
        float glow = (1. - smoothstep(0., width, d)) * exp(-.65 * dot(delta, delta));

        // The veil spreads once, from the initial contact. Let the moving
        // highlight lead the advancing edge during a fast sweep.
        float coverage = 1.;
        if (reveal < 1.) {
          float travel = length((focusPoint - origin) * scale);
          coverage = mix(veil(p, origin, scale, reveal), 1., glow * smoothstep(.08, .55, travel));
        }
        // A separate closing front can only remove already revealed areas.
        if (retreat > 0.) coverage *= veil(p, lastContact, scale, 1. - retreat);
        float grid = lattice(p);
        float edge = min(1., rim + base);
        // Keep the lattice visible through the soft cursor highlight.
        float ambient = min(.10, .015 + .14 * edge + .055 * grid);
        float alpha = ambient + .085 * glow;
        vec3 tint = mix(blue, aqua, min(1., .22 + glow + edge));
        tint = mix(tint, light, min(1., edge * .72 + grid * (.2 + .55 * glow)));
        gl_FragColor = vec4(tint, alpha * strength * coverage);
        #include <colorspace_fragment>
        #include <premultiplied_alpha_fragment>
      }
    `,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), material);
  dome.name = 'Force field';
  bounds.getCenter(dome.position);
  dome.position.y = bounds.min.y + size.y * .025;
  dome.scale.set(radius, height, radius);
  dome.layers.set(1);
  camera.layers.enable(1);
  dome.renderOrder = 2;
  dome.visible = false;
  scene.add(dome);
  dome.updateMatrixWorld();

  // Intersect in unit-sphere space so the highlight stays under the cursor
  // even when the camera tilts and the towers have different heights.
  const inverse = dome.matrixWorld.clone().invert();
  const ray = new THREE.Ray();
  const sphere = new THREE.Sphere(new THREE.Vector3(), 1);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let linger = 0;

  function aim(worldRay, hit) {
    towers.aim(hit);
    ray.copy(worldRay).applyMatrix4(inverse).intersectSphere(sphere, uniforms.focusPoint.value);
  }

  function update(hover, dt) {
    // Cross narrow gaps between roofs without starting a closing wave.
    if (reduced.matches) linger = 0;
    else if (hover) linger = .10;
    else if (linger > 0) {
      linger -= dt;
      if (linger > 0) hover = true;
      else dt = -linger;
    }
    towers.update(hover, dt, reduced.matches);
    if (!hover && !dome.visible) return;
    const { strength, focusPoint, trail, origin, reveal, lastContact, retreat } = uniforms;
    if (!dome.visible) {
      origin.value.copy(focusPoint.value);
      trail.value.copy(focusPoint.value);
      reveal.value = 0;
      retreat.value = 0;
      strength.value = 0;
    }
    if (reduced.matches) {
      trail.value.copy(focusPoint.value);
      reveal.value = 1;
      retreat.value = 0;
      strength.value = Number(hover);
    } else {
      trail.value.lerp(focusPoint.value, 1 - Math.exp(-4.5 * dt)).normalize();
      if (hover) {
        reveal.value = Math.min(1, reveal.value + dt / 1.15);
        retreat.value = Math.max(0, retreat.value - dt / .45);
        strength.value = THREE.MathUtils.damp(strength.value, 1, 6, dt);
      } else {
        if (retreat.value === 0) lastContact.value.copy(focusPoint.value);
        retreat.value = Math.min(1, retreat.value + dt / .9);
        strength.value = Math.min(strength.value, 1 - retreat.value * retreat.value);
      }
    }
    dome.visible = hover || strength.value > 0;
  }

  return {
    aim, update,
    // Reserve room above the spire as the field appears.
    get labelLift() { return dome.visible ? size.y * .24 * uniforms.strength.value : 0; },
  };
}
