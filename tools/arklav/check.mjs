import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../map-source.mjs';
import { shore, locations, capital, canyon, sea, scale } from './geography.mjs';
import { terrain, stone } from './sculpt.mjs';

// Measure the ground/water intersections before quantization, excluding
// detached rocks. The shoreline is sampled from the SVG at 4x resolution.
const errors=[];
const edges=new Map(),vertices=new Map();
function id(v){
  if(!vertices.has(v))vertices.set(v,vertices.size);
  return vertices.get(v);
}
for(const tri of terrain){
  // Projecting an overhang onto xz reverses its underside. Check the
  // original surface orientation and the shared edges of the folded mesh.
  const [a,b,c]=tri.map(p=>p.paintPosition??p);
  assert((b.x-a.x)*(c.z-a.z)<=(b.z-a.z)*(c.x-a.x),'Ground winding');
  for(let i=0;i<3;i++){
    const u=tri[i],v=tri[(i+1)%3];
    assert(Number.isFinite(u.y));
    // Count undirected edges. Only underwater borders may be open.
    const key=Math.min(id(u),id(v))*1e6+Math.max(id(u),id(v));
    if(u.y>0||v.y>0)edges.set(key,(edges.get(key)??0)+1);
    if(u.y<0 && v.y>=0){
      const p=u.clone().lerp(v,-u.y/(v.y-u.y));
      errors.push(Math.abs(shore(p.x,p.z)));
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
// Keep both the rocky rim and the flat coves. The top of the cliff
// should still lie inland from the waterline after softening its edge.
const rim=[...vertices.keys()].filter(p=>p.d>1.3&&p.d<1.6);
const rock=rim.filter(p=>p.sand<.05).map(p=>p.y).sort((a,b)=>a-b);
assert(rock.length>100&&rock[rock.length>>1]>1.8&&rock[rock.length>>1]<3.5);
assert(rim.some(p=>p.sand>.95&&p.y<.3),'Missing beach');
assert(terrain.length+stone.length<155000);
function ground(x,z){
  let top=-Infinity;
  for(const [a,b,c] of terrain){
    const dx=b.x-a.x,dz=b.z-a.z,ex=c.x-a.x,ez=c.z-a.z;
    const det=dx*ez-ex*dz;
    if(Math.abs(det)<1e-8)continue;
    const u=((x-a.x)*ez-(z-a.z)*ex)/det;
    const v=(dx*(z-a.z)-dz*(x-a.x))/det;
    if(u>=0&&v>=0&&u+v<=1)top=Math.max(top,a.y+u*(b.y-a.y)+v*(c.y-a.y));
  }
  return top;
}
assert.equal(locations.length,4);
for(const p of locations){
  const h=ground(p.x,p.y);
  console.log(p.name,h.toFixed(2));
  assert(h>0,p.name+' missing on the mesh');
  if(p===capital)assert(h>24,'City marker must remain on the high ridge');
  if(p===canyon)assert(h<5.5,'Canyon marker must be on the floor');
}
for(const [x,z] of [[803,561],[875,529],[897,797],[925,917],[1083,1044]])assert(ground(x,z)>0);
// All three crests project forward over an attached, downward-facing
// surface. The location marker stays on the back of the central ridge.
for(const [x,z,height,reach] of [[1082,518,50,30],[capital.x,capital.y,42,27],[1080,708,36,29]]){
  const summit=[...vertices.keys()].find(p=>p.paintPosition&&
    Math.hypot(p.paintPosition.x-x,p.paintPosition.z-z)<1&&p.y>height);
  assert(summit&&summit.x<x-reach,'Missing forward point at '+[x,z]);
  if(z===518)assert(Math.abs(summit.z-summit.paintPosition.z)<.01,'Northern point must face straight ahead');
  const under=terrain.some(([a,b,c])=>a.x<x-6&&a.x>summit.x&&Math.abs(a.z-z)<23&&
    a.y>22&&(b.x-a.x)*(c.z-a.z)>(b.z-a.z)*(c.x-a.x));
  assert(under,'Missing undercut at '+[x,z]);
}
// The high edges and their sloping shoulders must be part of the ground
// itself. A rock prop over a low hill cannot satisfy these profiles.
for(const [x,z,min,dx,dz] of [[1082,518,30,20,10],[1080,708,23,23,-7],
  [1101,792,20,9,7],[1032,498,20,6,9],[1033,390,20,12,6]]){
  assert(ground(x,z)>min,'Missing crest '+[x,z]);
  for(const t of [.33,.67,1])
    assert(ground(x+t*dx,z+t*dz)>min*(.84-.38*t),'Disconnected slope '+[x,z]);
}
// Sample floor and opposing banks on both sides of the old narrow cut.
for(const [x,z,dx,dz] of [[1033,793,0,1],[1044,811,1,0],[1021,840,0,1],
  [1000,849,.51,.86],[1006,867,1,0],[1001,876,1,0]]){
  const h=ground(x,z);
  assert(h<6,'Blocked channel '+[x,z]);
  for(const side of [-1,1]){
    let wall=h;
    for(let r=8;r<=24;r+=2)wall=Math.max(wall,ground(x+side*dx*r,z+side*dz*r));
    assert(wall>h+8,'Missing wall '+[x,z]);
  }
}
const plain=[];
for(let x=910;x<=975;x+=5){
  const z=633-.32*(x-943);
  const h=ground(x,z);
  assert(h>3&&h<11);
  if(plain.length)assert(Math.abs(plain.at(-1)-h)<3,'Cliff in grassland');
  plain.push(h);
}
assert(Math.max(...plain)-Math.min(...plain)>1,'Flat grassland');
const dir=path.join(ROOT,'preview/arklav');
const glb=await fs.readFile(path.join(dir,'arklav.glb'));
assert.equal(glb.readUInt32LE(0),0x46546C67);
assert.equal(glb.readUInt32LE(8),glb.length);
const json=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
assert(json.extensionsRequired.includes('EXT_meshopt_compression'));
assert.equal(json.images.length,3);
assert.equal(json.meshes[0].primitives.length,2);
assert(glb.length<4_000_000);
const html=await fs.readFile(path.join(dir,'index.html'),'utf8');
const data=JSON.parse(html.match(/^const data=(.*);$/m)[1]);
assert.equal(data.slug,"arklav");
assert.deepEqual(data.locations,locations.map(({id,x,y,name})=>({id,x,y,name})));
assert.equal(data.sea,sea);
assert.equal(data.scale,scale);
assert(Buffer.from(data.glb,'base64').equals(glb));
console.log('Verified embedded model and',locations.length,'location anchors.');
