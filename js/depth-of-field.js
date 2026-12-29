import * as THREE from 'three';

// Read the depth of the visible terrain and sea from the same render as the
// colour. The HTML markers and cards are composited by the browser afterwards.
export function createDepthOfField(renderer, camera, fog = null, clouds = null) {
  const size = new THREE.Vector2();
  const point = new THREE.Vector3();
  const buffer = new THREE.WebGLRenderTarget(1, 1, {
    colorSpace: THREE.SRGBColorSpace,
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    samples: renderer.getPixelRatio() > 1 ? 0 : 4,
  });
  const uniforms = {
    ...fog?.uniforms,
    ...clouds?.uniforms,
    image: { value: buffer.texture },
    depth: { value: buffer.depthTexture },
    pixel: { value: new THREE.Vector2() },
    clip: { value: new THREE.Vector2(camera.near, camera.far) },
    viewSlope: { value: new THREE.Vector2() },
    sharpSphere: { value: new THREE.Vector4(0, 0, 0, 0) },
    focus: { value: 0 },
    aperture: { value: 0 },
  };
  const screen = new THREE.Scene();
  const lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  screen.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms,
    defines: fog ? { OUTER_FOG: 1 } : {},
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D image, depth;
      uniform vec2 pixel, clip, viewSlope;
      uniform vec4 sharpSphere;
      uniform float focus, aperture;
      ${fog?.fragment ?? ''}
      ${clouds?.fragment ?? ''}

      // Signed diameter on a perspective camera is linear in inverse distance.
      vec2 defocus(vec2 uv) {
        float invDist = mix(1. / clip.x, 1. / clip.y, texture2D(depth, uv).r);
        float blur = 1. - focus * invDist;
        float mask = 1.;
        // Keep the entire landmark sharp wherever it projects. Work in
        // view space scaled by inverse depth so distant scenery behind it
        // still blurs. The same test rejects sharp samples in the blur disk.
        float r = sharpSphere.w * invDist;
        float dz = -1. - sharpSphere.z * invDist;
        if (abs(dz) < 2. * r) {
          vec2 delta = (uv * 2. - 1.) * viewSlope - sharpSphere.xy * invDist;
          mask = smoothstep(r * r, 4. * r * r, dot(delta, delta) + dz * dz);
        }
        return vec2(blur * mask, mask);
      }
      vec4 photograph() {
        vec4 color = texture2D(image, vUv);
        vec2 edge = smoothstep(.28, .47, abs(vUv - .5));
        if (aperture == 0. || max(edge.x, edge.y) == 0.) return color;
        vec2 center = defocus(vUv);
        // A horizontal row can lie entirely in focus. Match the near-view
        // blur at the sides without adding the two radii in the corners.
        float side = edge.x * min(9., aperture * .36) * center.y;
        float vertical = edge.y * min(9., aperture * (abs(center.x) - .055));
        float radius = max(side, vertical);
        if (radius < .45) return color;
        float sideWeight = side / radius;

        // A golden-angle disk. Reject sharp silhouettes when gathering
        // background light so towers and mountain crests don't grow halos.
        // Vary the disk orientation across pixels, never between frames.
        float angle = 6.283 * fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
        vec2 dir = vec2(cos(angle), sin(angle));
        float weight = 1.;
        for (int i = 0; i < 16; ++i) {
          float r = sqrt((float(i) + .5) / 16.);
          vec2 uv = vUv + pixel * dir * (r * radius);
          vec2 tap = defocus(uv);
          float sameSide = sign(center.x) * tap.x;
          float depthWeight = smoothstep(.025, max(.055, abs(center.x)) * .85, sameSide);
          float w = mix(depthWeight, tap.y, sideWeight) * (1. - .45 * r * r);
          color += w * texture2D(image, uv);
          weight += w;
          dir = mat2(-.737369, .67549, -.67549, -.737369) * dir;
        }
        return color / weight;
      }
      void main() {
        gl_FragColor = photograph();
        #ifdef OUTER_FOG
          vec3 atmosphere = outerFog(gl_FragColor, vUv, texture2D(depth, vUv).r);
          ${clouds ? 'atmosphere = overClouds(atmosphere, vUv);' : ''}
          gl_FragColor = vec4(atmosphere, 1.);
        #endif
        // Keep the translucent ocean edge premultiplied on the HTML canvas.
        gl_FragColor.rgb /= max(gl_FragColor.a, .001);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= gl_FragColor.a;
      }
    `,
  })));

  let offset = 0;
  return function render(scene, distance, selection, dt, landmark) {
    renderer.getDrawingBufferSize(size);
    buffer.setSize(size.x, size.y);
    uniforms.pixel.value.set(1 / size.x, 1 / size.y);
    const sphere = uniforms.sharpSphere.value;
    if (landmark && !landmark.isEmpty()) {
      const projection = camera.projectionMatrixInverse.elements;
      uniforms.viewSlope.value.set(projection[0], projection[5]);
      point.copy(landmark.center).applyMatrix4(camera.matrixWorldInverse);
      sphere.set(point.x, point.y, point.z, landmark.radius);
    } else {
      sphere.w = 0;
    }

    // Follow the selected location even when its card shifts it off centre.
    // Damp only the offset so the focus tracks the camera throughout a zoom.
    let target = 0;
    if (selection) {
      point.copy(selection.world);
      if (selection.landmark) point.lerp(selection.landmark.peak, .5);
      point.applyMatrix4(camera.matrixWorldInverse);
      const depth = -point.z;
      point.applyMatrix4(camera.projectionMatrix);
      if (depth > 0 && Math.max(Math.abs(point.x), Math.abs(point.y)) < 1) {
        target = depth - distance;
      }
    }
    offset = THREE.MathUtils.damp(offset, target, 9, dt);
    uniforms.focus.value = distance + offset;
    const close = 1 - THREE.MathUtils.smoothstep(distance, 4, 10);
    uniforms.aperture.value = close * Math.min(size.y * .022, 30);

    renderer.setRenderTarget(buffer);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(screen, lens);
  };
}
