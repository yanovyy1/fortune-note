import * as T from 'three';
import {OrbitControls} from 'orbit';
import {GLTFLoader} from 'gltf';
import {MeshoptDecoder} from 'meshopt';
import {makeShore} from 'shore';
import {makeResin} from 'resin';
import {createDepthOfField} from 'lens';

const scale=1/64;
const canvas=document.querySelector('canvas');
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:false});
const scene=new T.Scene(), camera=new T.PerspectiveCamera(34,1,.025,48);
const root=new T.Group();
root.scale.setScalar(scale);
scene.add(root);
const sun=new T.DirectionalLight(0xffedce,3.38);
sun.position.set(-6,8,2.4);
sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);
Object.assign(sun.shadow.camera,{left:-1.35,right:1.35,top:1.35,bottom:-1.35,near:.5,far:16});
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.normalBias=.0014;
sun.shadow.bias=-.00014;
scene.add(new T.HemisphereLight(0xf1f6ff,0xb9988d,1.29),sun,sun.target);
renderer.shadowMap.enabled=true;
renderer.shadowMap.autoUpdate=false;
renderer.shadowMap.type=T.PCFSoftShadowMap;
renderer.shadowMap.needsUpdate=true;
const controls=new OrbitControls(camera,canvas);
controls.enableDamping=true;
controls.dampingFactor=.105;
controls.minPolarAngle=.045;
controls.maxPolarAngle=1.22;
controls.minDistance=40*scale;
controls.maxDistance=365*scale;
controls.maxTargetRadius=34*scale;
controls.screenSpacePanning=false;
controls.zoomSpeed=.8;
controls.rotateSpeed=.55;
const presets=[
  [0,7,163,-.22,.866],
  [-8,25,76,-.22,1.076],
  [0,1,177,0,.098],
];
let dirty=true, transition, last=0;
const views=document.querySelectorAll('[data-view]');
function view(index,immediate=false) {
  views.forEach((v,i)=>v.setAttribute('aria-pressed',String(index===i)));
  const [x,z,r,theta,phi]=presets[index];
  const distance=scale*r*Math.min(2.07,Math.max(1,(index===1 ? .71 : .96)/camera.aspect));
  const to=new T.Vector3(x*scale,0,z*scale);
  const from=controls.target.clone();
  const polar=new T.Spherical().setFromVector3(camera.position.clone().sub(from));
  const delta=Math.atan2(Math.sin(theta-polar.theta),Math.cos(theta-polar.theta));
  transition=k=>{
    controls.target.lerpVectors(from,to,k);
    camera.position.setFromSphericalCoords(T.MathUtils.lerp(polar.radius,distance,k),
      T.MathUtils.lerp(polar.phi,phi,k),polar.theta+k*delta).add(controls.target);
    camera.lookAt(controls.target);
    dirty=true;
  };
  if(immediate||reduce.matches){transition(1);transition=null}
  else transition.start=performance.now();
}
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
let paused=reduce.matches;
const pause=document.querySelector('#pause');
function pauseState() {
  pause.setAttribute('aria-pressed',String(paused));
  pause.title=paused?'Возобновить движение воды':'Остановить движение воды';
  pause.setAttribute('aria-label',pause.title);
}
pauseState();
pause.onclick=()=>{paused=!paused;pauseState()};
const full=document.querySelector('#full');
full.onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
full.hidden=!document.fullscreenEnabled;
document.addEventListener('fullscreenchange',()=>full.setAttribute('aria-pressed',String(!!document.fullscreenElement)));
views.forEach((v,i)=>v.onclick=()=>view(i));
controls.addEventListener('start',()=>{transition=null});
controls.addEventListener('change',()=>{dirty=true});
function resize() {
  const w=document.documentElement.clientWidth,h=document.documentElement.clientHeight;
  camera.aspect=w/h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.8,Math.sqrt(3200000/(w*h))));
  renderer.setSize(w,h,false);
  dirty=true;
}
window.addEventListener('resize',resize);
resize();
view(0,true);
controls.update();
const render=createDepthOfField(renderer,camera);
async function start(){
  const binary=Uint8Array.from(atob('/*GLB*/'),c=>c.charCodeAt(0));
  const {scene:model}=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(binary.buffer,'');
  const shore=makeShore(model);
  root.add(...shore.coast,shore.bed);
  const resin=makeResin({scene,renderer,root,camera,shore,scale});
  function frame(now) {
    requestAnimationFrame(frame);
    const dt=Math.min(.06,(now-last)/1000);
    last=now;
    if(transition){
      const k=T.MathUtils.clamp((now-transition.start)/820,0,1);
      transition(k*k*(3-2*k));
      if(k===1)transition=null;
    }
    controls.update();
    if(!dirty&&paused)return;
    if(dirty) resin.capture();
    if(!paused) resin.advance(dt);
    render(scene,camera.position.distanceTo(controls.target),null,dt);
    dirty=false;
  }
  frame(performance.now());
  document.body.classList.add('ready');
}
start().catch(e=>{console.error(e);document.querySelector('#status').textContent='Ошибка загрузки 3D-сцены'});
