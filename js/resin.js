import * as T from 'three';

// Shared by the open ocean and the air directly above it, in linear RGB.
export const openWater = /* glsl */ `
  float atlasView(float height) { return smoothstep(2.5,10.,height); }
  vec3 deepWater(float overview) {
    return mix(vec3(.003,.011,.029),vec3(.0036,.0044,.008),overview);
  }
  float skyStrength(float overview) { return mix(.53,.07,overview); }
`;

// Each patch contributes a short train of swells. Blend both height and
// its derivatives so no seams appear when a crest crosses a patch boundary.
const waves = /* glsl */ `
  uniform float time;
  vec3 packet(vec2 cell, vec2 local, float direction, float rate) {
    vec3 seed=fract(cell.xyx*vec3(.1031,.1030,.0973));
    seed+=dot(seed,seed.yzx+33.33);
    vec3 random=fract((seed.xxy+seed.yzz)*seed.zyx);
    float angle=direction+(random.x-.5)*1.48;
    float pitch=mix(.76,1.29,random.y);
    vec2 k=vec2(cos(angle),sin(angle))*(7.2*pitch);
    float a=dot(local,k)+6.283*random.z-time*rate*sqrt(pitch);
    return vec3(sin(a),cos(a)*k);
  }
  vec3 swell(vec2 p, float extent, float direction, float rate) {
    vec2 q=p/extent, cell=floor(q), f=fract(q);
    vec2 w=f*f*(3.-2.*f), dw=6.*f*(1.-f);
    vec2 x=vec2(1.,0.), y=x.yx;
    vec3 a=packet(cell, f, direction, rate);
    vec3 b=packet(cell+x, f-x, direction, rate);
    vec3 c=packet(cell+y, f-y, direction, rate);
    vec3 d=packet(cell+1., f-1., direction, rate);
    vec3 lo=mix(a,b,w.x), hi=mix(c,d,w.x);
    vec3 wave=mix(lo,hi,w.y);
    wave.yz+=dw*vec2(mix(b.x-a.x,d.x-c.x,w.y),hi.x-lo.x);
    wave.yz/=extent;
    return wave;
  }
  vec3 longWaves(vec2 p) {
    return .116*swell(p+vec2(37.,113.),34.7,1.32,.46)
          +.059*swell(p+vec2(-73.,45.),18.2,2.1,.64);
  }
`;

const vertexShader = waves + /* glsl */ `
  uniform sampler2D distanceMap;
  uniform float span;
  varying vec3 surface;
  varying vec3 world;
  #ifdef WORLD_MAP
    attribute float shelf;
    varying float vShelf;
  #else
    varying vec2 lip;
    varying float shore;
  #endif
  float border(vec2 uv) { return texture2D(distanceMap, uv).r * 21.25; }
  void main() {
    vec2 p=position.xz;
    vec2 st=p/span+.5;
    float d=border(st);
    // The outer skirt is sparse. Keep physical displacement on the dense
    // mesh and evaluate optical slopes in world space at every distance.
    #ifdef WORLD_MAP
      vShelf=shelf;
      float dense=1.-smoothstep(.49,.54,max(abs(p.x),abs(p.y))/span);
    #else
      float dense=1.-smoothstep(68.,80.,max(abs(p.x),abs(p.y)));
    #endif
    float height=longWaves(p).x*dense*(.16+.84*smoothstep(.15,8.,d));
    // A very small upturned meniscus follows the contact line.
    float meniscus=.088*exp(-d*1.65);
    #ifndef WORLD_MAP
      vec2 h=vec2(.41/span,0.);
      vec2 dd=vec2(border(st+h.xy)-border(st-h.xy),border(st+h.yx)-border(st-h.yx))/.82;
      lip=-1.65*meniscus*dd;
      shore=d;
    #endif
    surface=position+vec3(0.,height+meniscus,0.);
    world=(modelMatrix*vec4(surface,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`;

const fragmentShader = waves + /* glsl */ `
  varying vec3 surface;
  varying vec3 world;
  #ifdef WORLD_MAP
    ${openWater}
    uniform sampler2D distanceMap;
    varying float vShelf;
  #else
    varying vec2 lip;
    varying float shore;
  #endif
  uniform sampler2D reflected, transmitted, zBuffer;
  uniform mat4 mirrorVP;
  uniform float viewScale;
  uniform float span;
  vec2 bedUv(vec2 point) {
    return point*vec2(1.,-1.)/span+.5;
  }
  float bedDepth(vec2 point) {
    vec2 uv=bedUv(point);
    #ifdef WORLD_MAP
      // Depth textures use nearest sampling. Interpolate the four submerged
      // heights, clamping the dry side first to avoid a halo around cliffs.
      vec2 size=vec2(textureSize(zBuffer,0));
      vec2 q=uv*size-.5;
      vec2 f=fract(q), base=(floor(q)+.5)/size;
      vec4 z=vec4(texture2D(zBuffer,base).r,
                  texture2D(zBuffer,base+vec2(1.,0.)/size).r,
                  texture2D(zBuffer,base+vec2(0.,1.)/size).r,
                  texture2D(zBuffer,base+1./size).r);
      z=clamp(z*64.-16.,0.,42.);
      return mix(mix(z.x,z.y,f.x),mix(z.z,z.w,f.x),f.y);
    #else
      return clamp(texture2D(zBuffer,uv).r*64.-16.,0.,42.);
    #endif
  }
  // Diffuse studio sky and two long softboxes over the cast resin.
  vec3 studio(vec3 r) {
    vec3 env=mix(vec3(.34,.48,.62),vec3(.042,.091,.16),smoothstep(.0,.62,r.y));
    vec2 a=vec2(dot(r,normalize(vec3(.99,0.,.065))),r.y);
    float panel=exp(-pow(abs((a.y-.665+.14*a.x)/.067),3.)-pow(abs((a.x+.085)/.26),4.));
    float glow=exp(-10.*dot(a-vec2(-.20,.61),a-vec2(-.20,.61)));
    float strip=exp(-pow(abs((a.y-.77+.14*a.x)/.016),2.)-pow(abs((a.x+.095)/.27),4.));
    float gold=pow(max(0.,dot(r,normalize(vec3(-.41,.84,-.35)))),75.);
    return env + vec3(.82,.93,1.)*(panel*.42+glow*.23+strip*.99)
      + vec3(1.,.79,.52)*gold*1.7;
  }
  void main() {
    vec2 p=surface.xz;
    #ifdef WORLD_MAP
      float overview=atlasView(cameraPosition.y);
      // The world mesh is coarser than the study. Resolve the resin lip at
      // the actual waterline rather than interpolating across whole triangles.
      vec2 st=p/span+.5;
      float shore=texture2D(distanceMap,st).r*21.25;
      vec2 lip=vec2(0.);
      if(shore<4.) {
        vec2 h=vec2(.52/span,0.);
        vec2 grad=vec2(texture2D(distanceMap,st+h.xy).r-texture2D(distanceMap,st-h.xy).r,
                       texture2D(distanceMap,st+h.yx).r-texture2D(distanceMap,st-h.yx).r);
        lip=-.145*exp(-shore*1.65)*grad*(21.25/1.04);
      }
    #endif
    float footprint=max(length(dFdx(p)),length(dFdy(p)));
    float fine=1.-smoothstep(.48,2.3,footprint);
    float broad=1.-smoothstep(.85,7.,footprint);
    // At grazing angles a small tilt produces a large change in sky colour.
    // Soften the distant reflection without flattening the near shoreline.
    float contrast=1.-.44*smoothstep(3.,8.,length(cameraPosition-world)*viewScale);
    vec3 swellField=longWaves(p);
    vec3 small=swell(p+vec2(125.,-76.),8.7,1.64,.92);
    vec2 tilt=lip*1.14+contrast*(
      swellField.yz*(.16+.84*smoothstep(.15,8.,shore))*broad
      +small.yz*.018*(.28+.72*smoothstep(0.,4.,shore))*fine);
    vec3 N=normalize(vec3(-tilt.x,1.,-tilt.y));
    vec3 V=normalize(cameraPosition-world);
    vec3 R=reflect(-V,N);
    // Follow the refracted ray through a top-down height/depth capture.
    // Even the shelf hidden behind the island remains available at low angles.
    vec3 ray=refract(-V,N,1./1.48);
    vec2 stepXZ=ray.xz/(-ray.y);
    float h=42.;
    vec3 under=vec3(0.);
    if(texture2D(zBuffer,bedUv(p)).r<1.) {
      h=bedDepth(p);
      for(int i=0;i<4;i++) {
        h=mix(h,bedDepth(p+stepXZ*h),.7);
      }
      under=texture2D(transmitted,bedUv(p+stepXZ*h)).rgb;
    }
    float thickness=max(0.,h+surface.y)/(-ray.y);
    float lens=.62*small.x+3.1*swellField.x;
    under*=1.+.17*smoothstep(-.25,.84,lens)*smoothstep(.05,1.,thickness);

    // Selective absorption: honey-coloured sand through clear edges,
    // a petrol-blue shelf, then the dark blue body of the casting.
    vec3 transmission=exp(-thickness*vec3(1.02,.46,.335));
    #ifdef WORLD_MAP
      // Midnight blue in open water, slate in the straits. Keep the clear
      // resin at eye level and soften the saturated rim in the atlas view.
      vec3 sea=deepWater(overview)+vShelf*vec3(.010,.023,.037);
      vec3 shallows=mix(vec3(.010,.076,.106),vec3(.017,.041,.055),overview);
      vec3 body=mix(shallows,sea,smoothstep(1.,22.,thickness));
    #else
      vec3 body=mix(vec3(.004,.121,.156),vec3(.003,.023,.067),smoothstep(1.,18.,thickness));
    #endif
    vec3 color=transmission*under+(1.-transmission)*body;
    vec4 mirror=mirrorVP*vec4(world,1.);
    vec2 coord=mirror.xy/mirror.w*.5+.5;
    vec2 ripple=(viewMatrix*vec4(tilt.x,0.,tilt.y,0.)).xy;
    coord-=ripple*vec2(.36,.95)*smoothstep(.02,2.,thickness);
    vec4 land=textureLod(reflected,clamp(coord,.001,.999),1.44);
    vec3 sky=studio(R);
    #ifdef WORLD_MAP
      // At map scale let the coast read through the softbox reflection.
      sky*=skyStrength(overview);
      color=mix(color,sea,.61*overview);
    #endif
    vec3 reflection=sky*(1.-land.a)+land.rgb;
    float fresnel=.038+.962*pow(1.-clamp(dot(N,V),0.,1.),5.);
    color=mix(color,reflection,clamp(fresnel*.89+.15*land.a,0.,.9));
    // Thin grazing highlight along the curved lip of the resin.
    color+=vec3(.11,.144,.158)*exp(-shore*2.7)*smoothstep(.012,.10,abs(tilt.x+.5*tilt.y));
    color*=.78+.22*smoothstep(.0,.87,shore);
    float glint=pow(max(dot(R,normalize(vec3(-.16,.65,-.75))),0.),1080.);
    color+=vec3(1.,.93,.79)*glint*.066*(1.-land.a);
    #ifdef WORLD_MAP
      // End the mesh inside the dense part of the outer mist.
      gl_FragColor=vec4(color,1.-smoothstep(.67,.79,length(p)/span));
    #else
      gl_FragColor=vec4(color,1.);
    #endif
  }
`;

// Cache the fixed seafloor once. The reflected coast only needs a new pass
// when the camera moves. The surface distorts both images every frame.
export function createResin({renderer,scene,camera,root,shore,scale,plane,
    map=false,sea=0,resolution=1536}) {
  const size=new T.Vector2(), mirror=new T.PerspectiveCamera();
  const half=shore.width*scale*.5;
  const overhead=new T.OrthographicCamera(-half,half,half,-half,0,64*scale);
  overhead.position.set(0,sea+16*scale,0);
  overhead.up.set(0,0,-1);
  overhead.lookAt(0,sea,0);
  const below=new T.WebGLRenderTarget(resolution,resolution,{
    colorSpace:T.SRGBColorSpace, depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType),
  });
  const above=new T.WebGLRenderTarget(1,1,{
    colorSpace:T.SRGBColorSpace, generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter,
  });
  const uniforms={
    time:{value:0},
    viewScale:{value:1/(64*scale)},
    reflected:{value:above.texture},transmitted:{value:below.texture},zBuffer:{value:below.depthTexture},
    mirrorVP:{value:new T.Matrix4()},
    distanceMap:{value:shore.tex},span:{value:shore.width},
  };
  const water=new T.Mesh(plane,new T.ShaderMaterial({
    uniforms,vertexShader,fragmentShader,transparent:map,
    defines:map ? {WORLD_MAP:1} : {},
  }));
  water.name='ocean';
  water.renderOrder=1;
  root.add(water);
  const clip=[new T.Plane(new T.Vector3(0,1,0),-sea)];
  const target=new T.Vector3();
  const lastView=new T.Matrix4(), lastProjection=new T.Matrix4();
  const drawingSize=new T.Vector2();
  let baked=false;
  renderer.domElement.addEventListener('webglcontextrestored',()=>{
    baked=false;
    renderer.shadowMap.needsUpdate=true;
  });

  function capture() {
    renderer.getDrawingBufferSize(drawingSize);
    // The city loads asynchronously and invalidates the static shadows.
    const bake=!baked || renderer.shadowMap.needsUpdate;
    if(!bake && size.equals(drawingSize) && lastView.equals(camera.matrixWorld)
      && lastProjection.equals(camera.projectionMatrix)) return;

    size.copy(drawingSize);
    lastView.copy(camera.matrixWorld);
    lastProjection.copy(camera.projectionMatrix);
    const ratio=map ? Math.min(.7,1280/Math.max(size.x,size.y)) : .7;
    above.setSize(Math.ceil(size.x*ratio),Math.ceil(size.y*ratio));
    const previous=renderer.getRenderTarget(), planes=renderer.clippingPlanes;
    water.visible=false;
    try {
      if(bake) {
        shore.bed.visible=true;
        renderer.setRenderTarget(below);
        renderer.render(scene,overhead);
        shore.bed.visible=false;
        baked=true;
      }
      mirror.copy(camera);
      mirror.layers.set(0);
      mirror.position.y=2*sea-camera.position.y;
      camera.getWorldDirection(target);
      target.y*=-1;
      mirror.lookAt(target.add(mirror.position));
      mirror.updateMatrixWorld();
      uniforms.mirrorVP.value.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
      renderer.clippingPlanes=clip;
      renderer.setRenderTarget(above);
      renderer.render(scene,mirror);
    } finally {
      shore.bed.visible=false;
      renderer.clippingPlanes=planes;
      renderer.setRenderTarget(previous);
      water.visible=true;
    }
  }
  return {capture,advance(dt){uniforms.time.value+=dt}};
}
