import * as THREE from 'three';
import { OrbitControls } from 'orbit';
import { GLTFLoader } from 'gltf';
import { MeshoptDecoder } from 'meshopt';

async function start(){
  const $=s=>document.querySelector(s);
  const scene=new THREE.Scene();
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,6000);
  const renderer=new THREE.WebGLRenderer({canvas:$('canvas'),antialias:true});
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  renderer.shadowMap.needsUpdate=true;
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const bytes=Uint8Array.from(atob(data.glb),c=>c.charCodeAt(0));
  const {scene:model}=await loader.parseAsync(bytes.buffer,'');
  model.scale.setScalar(1/data.scale);
  model.position.set(data.origin,-data.sea/data.scale,data.origin);
  const samples=[];
  model.traverse(o=>{
    if(!o.isMesh)return;
    o.castShadow=o.receiveShadow=true;
    const quality=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    o.material.map.anisotropy=quality;
    o.material.normalMap.anisotropy=quality;
    o.material.side=THREE.DoubleSide;
    o.material.shadowSide=THREE.DoubleSide;
  });
  scene.add(model);
  model.updateMatrixWorld(true);
  model.traverse(o=>{
    if(!o.isMesh)return;
    const pos=o.geometry.attributes.position;
    for(let i=0;i<pos.count;i+=4)samples.push(new THREE.Vector3().fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld));
  });
  const hemi=new THREE.HemisphereLight(0xf3f4ff,0x8c95b4,1.12);
  const key=new THREE.DirectionalLight(0xfff1dc,3.03);
  const [w,h]=data.light.span;
  key.target.position.set(...data.light.target);
  key.position.set(...data.light.position);
  key.castShadow=true;
  const sm=Math.min(4096,renderer.capabilities.maxTextureSize);
  key.shadow.mapSize.set(sm,sm);
  Object.assign(key.shadow.camera,{left:-w,right:w,top:h,bottom:-h,near:780,far:1700});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias=.31;
  key.shadow.bias=-.00015;
  scene.add(hemi,key,key.target);

  const coast=await new THREE.TextureLoader().loadAsync('data:image/jpeg;base64,'+data.coast);
  const sea={value:0};
  const base=new THREE.Mesh(new THREE.PlaneGeometry(20000,20000),new THREE.ShaderMaterial({
    uniforms:{coast:{value:coast},sea,bounds:{value:new THREE.Vector4(data.x0,data.z0,data.width,data.depth)}},
    vertexShader:`
    varying vec2 coord;
    void main(){coord=(modelMatrix*vec4(position,1.)).xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
    varying vec2 coord;
    uniform sampler2D coast;
    uniform float sea;
    uniform vec4 bounds;
    void main(){
      vec2 uv=(coord-bounds.xy)/bounds.zw;
      vec3 c=texture2D(coast,vec2(uv.x,1.-uv.y)).rgb;
      c*=smoothstep(0.,.01,min(uv.x,1.-uv.x));
      float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
      float wave=sin(coord.x*.56+coord.y*1.8+sin(coord.y+coord.x*.42));
      vec3 paper=vec3(.923,.917,.909)-vec3(.54,.54,.51)*c.r;
      vec3 water=mix(vec3(.026,.075,.102),vec3(.087,.269,.273),c.g*c.g);
      water+=.003*wave*c.g+vec3(.32,.33,.31)*smoothstep(.26,.9,c.b+.07*wave);
      gl_FragColor=vec4(mix(paper,water,sea)+.008*grain,1.);
      #include <colorspace_fragment>
    }`
  }));
  base.rotation.x=-Math.PI*.5;
  scene.add(base);
  const shadow=new THREE.Mesh(base.geometry,new THREE.ShadowMaterial({opacity:.17,color:0x171625,depthWrite:false}));
  shadow.rotation.x=-Math.PI*.5;
  shadow.position.y=.015;
  shadow.receiveShadow=true;
  scene.add(shadow);

  const ray=new THREE.Raycaster();
  const labels=data.locations.map(({x,y,name,id})=>{
    ray.set(new THREE.Vector3(x,100,y),new THREE.Vector3(0,-1,0));
    const hit=ray.intersectObject(model,true)[0];
    const el=document.createElement('div');
    el.textContent=name;$('#places').append(el);
    // Keep the caption above the exposed crown, with the point on the ruin.
    return {el,id,p:new THREE.Vector3(x,Math.max(0,hit?.point.y||0),y)};
  });
  const controls=new OrbitControls(camera,renderer.domElement);
  controls.maxPolarAngle=1.46;
  controls.minPolarAngle=.0001;
  controls.screenSpacePanning=false;
  controls.zoomToCursor=true;
  controls.zoomSpeed=1.35;
  controls.rotateSpeed=.64;
  let active='main',marks=false,raf=0;
  function draw(){
    raf=0;
    review.update();
    renderer.render(scene,camera);
    review.draw();
    const rects=marks?[$('aside'),$('footer')].map(el=>el.getBoundingClientRect()):[];
    for(const {el,p,id} of labels){
      el.hidden=!marks;
      if(!marks)continue;
      const v=p.clone().project(camera);
      const x=(v.x+1)*innerWidth/2,y=(1-v.y)*innerHeight/2;
      if(x<0||x>innerWidth||y<0||y>innerHeight){el.hidden=true;continue}
      const gap=el.offsetWidth/2+5;
      const center=THREE.MathUtils.clamp(x,gap,innerWidth-gap);
      el.style.setProperty('--pin-x',(x-center)+'px');
      let lift=id==='sunken-temple'?Math.min(96,camera.zoom*3.1):0;
      el.style.left=center+'px';el.style.top=(y-lift)+'px';
      let box=el.getBoundingClientRect();
      while(rects.some(b=>box.left<b.right+2&&box.right>b.left-2&&box.top<b.bottom+5&&box.bottom>b.top-5)){
        lift+=8;
        el.style.top=(y-lift)+'px';
        box=el.getBoundingClientRect();
      }
      el.style.setProperty('--lift',lift+'px');
      rects.push(box);
    }
  }
  function schedule(){if(!raf)raf=requestAnimationFrame(draw)}
  controls.addEventListener('change',schedule);
  const {views}=data;
  function choose(name){
    active=name;
    for(const b of document.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(name===b.dataset.view));
  }
  function pose(name){
    choose(name);
    const [,az,elev,x=data.light.target[0],z=data.light.target[2],h=0,w,d]=views[name];
    const angle=Math.PI/180;
    const tilt=name==='main'&&innerHeight>innerWidth*1.35 ? 55 : elev;
    const dir=new THREE.Vector3().setFromSphericalCoords(2000,(90-tilt)*angle,az*angle);
    const target=new THREE.Vector3(x,h,z);
    camera.position.copy(target).add(dir);camera.lookAt(target);
    const inv=camera.quaternion.clone().invert();
    const box=new THREE.Box3();
    if(w)box.setFromCenterAndSize(new THREE.Vector3(),new THREE.Vector3(w,d,1));
    else for(const p of samples)box.expandByPoint(p.clone().sub(target).applyQuaternion(inv));
    const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());
    const narrow=innerWidth<680;
    const top=narrow?88:52,bottom=narrow?89:91;
    camera.zoom=Math.min(Math.max(100,innerWidth-(narrow?32:112))/size.x,Math.max(100,innerHeight-top-bottom)/size.y)*.95;
    controls.minZoom=camera.zoom*.27;controls.maxZoom=Math.max(camera.zoom*4,innerWidth/38);
    center.y+=(top-bottom)/2/camera.zoom;
    center.z=0;
    controls.target.copy(target).add(center.applyQuaternion(camera.quaternion));
    camera.position.copy(controls.target).add(dir);
    camera.updateProjectionMatrix();
    controls.update();schedule();
  }
  function resize(){
    renderer.setSize(innerWidth,innerHeight,false);
    Object.assign(camera,{left:-innerWidth/2,right:innerWidth/2,top:innerHeight/2,bottom:-innerHeight/2});
    camera.updateProjectionMatrix();
    if(active)pose(active);else schedule();
  }
  function zoom(k){
    choose('');
    camera.zoom=THREE.MathUtils.clamp(camera.zoom*k,controls.minZoom,controls.maxZoom);
    camera.updateProjectionMatrix();controls.update();schedule();
  }
  for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>pose(b.dataset.view);
  controls.addEventListener('start',()=>choose(''));
  $('#plus').onclick=()=>zoom(1.35);
  $('#minus').onclick=()=>zoom(1/1.35);
  $('#reset').onclick=()=>pose('main');
  $('#water').onclick=e=>{
    sea.value=1-sea.value;
    document.body.classList.toggle('sea',!!sea.value);
    e.target.setAttribute('aria-pressed',String(!!sea.value));schedule();
  };
  $('#markers').onclick=e=>{
    marks=!marks;e.target.setAttribute('aria-pressed',String(marks));schedule();
  };
  const review=setupReview({$,camera,controls,model,base,choose,schedule,scene,renderer,sea});
  addEventListener('resize',resize);
  addEventListener('keydown',e=>{
    if(e.target.matches('textarea,input')||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='Home')pose('main');
    if(e.key==='+'||e.key==='=')zoom(1.35);
    if(e.key==='-')zoom(1/1.35);
  });
  resize();draw();$('#status').remove();
  if(location.hash==='#review')$('#review').click();
}
start().catch(e=>{document.querySelector('#status').textContent='Ошибка 3D-превью. '+e.message;console.error(e)});
