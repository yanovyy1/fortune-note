import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../map-source.mjs';
import { shore, originalShore, locations, capital, sea, scale, pass, harbor } from './geography.mjs';
import { terrain, stone } from './sculpt.mjs';

// Measure the ground/water intersections before quantization, excluding
// detached rocks. Only the inner bay differs from the original SVG.
const errors=[];
const edges=new Map(),vertices=new Map();
function id(v){
  if(!vertices.has(v))vertices.set(v,vertices.size);
  return vertices.get(v);
}
for(const tri of terrain){
  const [a,b,c]=tri;
  assert((b.x-a.x)*(c.z-a.z)<=(b.z-a.z)*(c.x-a.x),'Ground winding');
  for(let i=0;i<3;i++){
    const u=tri[i],v=tri[(i+1)%3];
    assert(Number.isFinite(u.y));
    if(u.d>3 && Math.hypot(u.x-capital.x,u.z-capital.y)<19)
      assert(Math.abs(u.y-5.1)<.01,'Uneven capital shelf');
    // Count undirected edges. Only underwater borders may be open.
    const key=Math.min(id(u),id(v))*1e6+Math.max(id(u),id(v));
    if(u.y>0||v.y>0)edges.set(key,(edges.get(key)??0)+1);
    if(u.y<0 && v.y>=0){
      const p=u.clone().lerp(v,-u.y/(v.y-u.y));
      errors.push(Math.abs(shore(p.x,p.z)));
      if(p.x<715||p.x>771||p.z<359||p.z>384)
        assert(Math.abs(originalShore(p.x,p.z))<.7,'Coast changed outside the harbor');
    }
  }
}
for(const count of edges.values())assert.equal(count,2,'Unshared edge above sea level');
assert(errors.length>0);
const mean=errors.reduce((a,b)=>a+b)/errors.length;
const max=Math.max(...errors);
console.log('Shoreline in map units',{samples:errors.length,mean,max});
assert(max<.7);

assert(mean<.1);
assert(terrain.length+stone.length<110000);

// Interpolate the actual triangles, including rocks in the fairway.
const south=[...terrain,...stone].filter(t=>t.some(p=>p.x>625&&p.z>280&&p.z<390));
function surface(x,z){
  let h=-Infinity;
  for(const [a,b,c] of south){
    const dx=b.x-a.x,dz=b.z-a.z,ex=c.x-a.x,ez=c.z-a.z;
    const det=dx*ez-ex*dz;
    if(Math.abs(det)<1e-8)continue;
    const u=((x-a.x)*ez-(z-a.z)*ex)/det;
    const v=(dx*(z-a.z)-dz*(x-a.x))/det;
    if(u>=0&&v>=0&&u+v<=1)h=Math.max(h,a.y+u*(b.y-a.y)+v*(c.y-a.y));
  }
  return h;
}
for(const offset of [-5,0,5]){
  for(let i=0;i<=105;i++){
    const x=pass.x+(capital.x-pass.x)*i/105-.6*offset;
    const z=pass.z+(capital.y-pass.z)*i/105+.8*offset;
    const y=surface(x,z);
    assert(y>0&&y<7,'Obstructed pass at '+[x,z,y]);
  }
}
const route=[[harbor.x,harbor.z],[748,374],[764,375],[779,368],[790,363],[805,352]];
for(let i=1;i<route.length;i++){
  const [x,z]=route[i-1],[u,v]=route[i];
  for(let j=0;j<=32;j++){
    const a=x+(u-x)*j/32,b=z+(v-z)*j/32;
    assert(shore(a,b)<-1.6&&surface(a,b)<0,'Harbor entrance blocked at '+[a,b]);
  }
}
console.log('Verified city approach and open water to the bay. Pass height',surface(pass.x,pass.z));
for(const p of locations){
  const tri=terrain.find(([a,b,c])=>[[a,b],[b,c],[c,a]].every(([u,v])=>
    (v.x-u.x)*(p.y-u.z)<=(v.z-u.z)*(p.x-u.x)));
  assert(tri,p.name+' missing on the mesh');
  console.log(p.name,tri.map(q=>q.y.toFixed(1)));
  if(p.id==='iron-mountains')assert(tri.every(q=>q.y>18));
  if(p.id==='corpes')assert(tri.every(q=>Math.abs(q.y-5.1)<.01));
}
const dir=path.join(ROOT,'preview/corpes');
const glb=await fs.readFile(path.join(dir,'corpes.glb'));
assert.equal(glb.readUInt32LE(0),0x46546C67);
assert.equal(glb.readUInt32LE(8),glb.length);
const json=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
assert(json.extensionsRequired.includes('EXT_meshopt_compression'));
assert.equal(json.images.length,4);
assert.equal(json.meshes[0].primitives.length,2);
assert(json.materials[0].pbrMetallicRoughness.metallicRoughnessTexture);
assert(glb.length<3_000_000);
const html=await fs.readFile(path.join(dir,'index.html'),'utf8');
const data=JSON.parse(html.match(/^const data=(.*);$/m)[1]);
assert.deepEqual(data.locations,locations.map(({id,x,y,name})=>({id,x,y,name})));
assert.equal(data.sea,sea);
assert.equal(data.scale,scale);
assert(Buffer.from(data.glb,'base64').equals(glb));
console.log('Verified embedded model and',locations.length,'location anchors.');
