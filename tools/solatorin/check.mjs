import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../map-source.mjs';
import { shore, locations, capital, sea, scale } from './geography.mjs';
import { lake, water } from './iisai.mjs';
import {temple,trail,footpath,line} from './south.mjs';
import {ruins} from './ruins.mjs';
import { Ray, Vector3 } from 'three';
import { terrain, stone } from './sculpt.mjs';

// Measure the ground/water intersections before quantization, excluding
// detached rocks. The shoreline is sampled from the SVG at 4x resolution.
const errors=[];
const radius=capital.terrainModel.diameter/2;
const fromCapital=p=>Math.hypot(p.x-capital.x,p.z-capital.y);
let clearance=Infinity;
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
    if(fromCapital(u)<radius)
      assert(Math.abs(u.y-5.1)<.01,'Uneven capital shelf');
    // Count undirected edges. Only underwater borders may be open.
    const key=Math.min(id(u),id(v))*1e6+Math.max(id(u),id(v));
    if(u.y>0||v.y>0)edges.set(key,(edges.get(key)??0)+1);
    if(u.y<0 && v.y>=0){
      const p=u.clone().lerp(v,-u.y/(v.y-u.y));
      clearance=Math.min(clearance,fromCapital(p)-radius);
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
console.log('Land between capital plinth and sea in map units',clearance);
assert(clearance>=6,'Shoreline too close to the capital plinth');
assert(shore(545,779)<0,'Capital inlet blocked');
for(const tri of stone)for(const p of tri){
  if(fromCapital(p)<radius)
    assert(p.y<=5.1,'Rock vertex protrudes above capital shelf');
}
// Check the water planes independently of the preview camera and labels.
const levels=new Set();
for(const [a,b,c] of water){
  assert(a.y===b.y && b.y===c.y && a.y>0,'Iisai water must be level');
  assert((b.x-a.x)*(c.z-a.z)<(b.z-a.z)*(c.x-a.x),'Iisai water winding');
  levels.add(a.y);
}
assert.equal(levels.size,12);
const ray=new Ray(new Vector3(lake.x,100,lake.y),new Vector3(0,-1,0));
const hit=new Vector3();
function highest(faces){
  let y=-Infinity;
  for(const [a,b,c] of faces){
    if(ray.intersectTriangle(a,b,c,false,hit))y=Math.max(y,hit.y);
  }
  return y;
}
assert(Math.abs(highest(water)-Math.max(...levels))<1e-8,'Iisai anchor misses the central pool');
assert(highest(terrain)<highest(water),'Terrain above the central spring');
console.log('Verified Iisai water levels and central anchor',lake.x,lake.y);
// The temple sits at the bottom of the shaft, below its rim. Sample
// the finished triangle mesh, including the point under the marker.
ray.origin.set(temple.x,100,temple.y);
const floor=highest(terrain),crown=highest(ruins);
const spire=Math.max(...ruins.flat().map(p=>p.y));
assert(floor>0 && floor<1.6 && crown>floor && crown<=spire);
for(const [dx,dz] of [[0,-11],[13,0],[-13,0],[0,9]]){
  ray.origin.set(temple.x+dx,100,temple.y+dz);
  assert(highest(terrain)>spire,'Spire above the collapse rim');
}
assert(footpath(trail.x,trail.y)<1e-6);
assert(line.every(p=>shore(p.x,p.z)>2),'Trail leaves the land');
ray.origin.set(trail.x,100,trail.y);
const top=highest(terrain);
ray.origin.z+=7;
assert(top-highest(terrain)>5,'Cliff missing at trail end');
console.log('Verified buried sanctuary and cliff at the end of the trail.');
const dir=path.join(ROOT,'preview/solatorin');
const glb=await fs.readFile(path.join(dir,'solatorin.glb'));
assert.equal(glb.readUInt32LE(0),0x46546C67);
assert.equal(glb.readUInt32LE(8),glb.length);
const json=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
assert(json.extensionsRequired.includes('EXT_meshopt_compression'));
assert.equal(json.images.length,4);
assert.equal(json.meshes[0].primitives.length,3);
const html=await fs.readFile(path.join(dir,'index.html'),'utf8');
const data=JSON.parse(html.match(/^const data=(.*);$/m)[1]);
assert.deepEqual(data.locations,locations.map(({id,x,y,name})=>({id,x,y,name})));
assert.equal(data.sea,sea);
assert.equal(data.scale,scale);
assert(Buffer.from(data.glb,'base64').equals(glb));
console.log('Verified embedded model and',locations.length,'location anchors.');
