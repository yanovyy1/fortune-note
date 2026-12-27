import * as T from 'three';
// Orthographic depth in view space, sampled over two small neighbourhoods.
// Lighting only. The geometry and GLB remain unchanged.
export function contact(renderer, scene, camera, materials) {
  const target = new T.WebGLRenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1) });
  const depth = new T.MeshDepthMaterial({ colorWrite: false });
  const uniforms = {
    dMap: { value: target.depthTexture },
    resolution: { value: new T.Vector2() },
    worldPixel: { value: 0 },
    rangeZ: { value: camera.far - camera.near },
  };
  for (const m of materials)
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader =
        `
     uniform sampler2D dMap;
     uniform vec2 resolution;
     uniform float worldPixel, rangeZ;
     float contactAO(vec3 n){
       float occ=0.;
       vec2 pixel=floor(gl_FragCoord.xy)+.5;
       float a=6.2831853*fract(52.982*fract(dot(pixel,vec2(.06711056,.00583715))));
       vec2 dir=vec2(cos(a),sin(a));
       for(int i=0;i<32;i++){
         float u=(float(i)+1.)/32.;
         vec2 delta=round(dir*(1.+.33*u*u/worldPixel));
         float dz=(gl_FragCoord.z-texture2D(dMap,(pixel+delta)/resolution).x)*rangeZ;
         vec3 v=vec3(delta*worldPixel,dz);
         float dist=length(v);
         occ+=max(0.,dot(n,v)/max(dist,.0001)-.047)*(1.-smoothstep(.0,.48,dist));
         dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
       }
       return clamp(1.-occ*.088,.37,1.);
     }
   ` +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
    float occlusion=contactAO(normal);
    outgoingLight*=vec3(occlusion*.87+.13,occlusion*.97+.03,occlusion);
    #include <opaque_fragment>`,
        );
    };
  const size = uniforms.resolution.value;
  return (update) => {
    renderer.getDrawingBufferSize(size);
    uniforms.worldPixel.value = (camera.top - camera.bottom) / camera.zoom / size.y;
    target.setSize(size.x, size.y);
    scene.overrideMaterial = depth;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    scene.overrideMaterial = null;
    renderer.shadowMap.needsUpdate = update;
    renderer.render(scene, camera);
  };
}
