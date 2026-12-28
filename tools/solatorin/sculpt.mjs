import {chasm,sunken,footpath,temple,trail} from './south.mjs';
import {sampleSpring,sculptSpring,fillPool} from './iisai.mjs';
import {Vector3} from 'three';
import {mesh} from './mesh.mjs';
import * as geography from './geography.mjs';
import * as relief from './relief.mjs';

const {shore}=geography;
const {heights,sample}=relief;
const point=(x,y,z)=>new Vector3(x,y,z);
export const {terrain,stone}=mesh(geography,relief,pts=>{
  // Keep triangles from bridging the flat plinth and the surrounding slope.
  const {capital}=geography;
  const radius=capital.terrainModel.diameter/2+.5;
  for(let i=0;i<64;i++){
    const a=i*Math.PI/32,x=capital.x+radius*Math.cos(a),z=capital.y+radius*Math.sin(a);
    const p=point(x,sample(heights,x,z),z);
    p.d=shore(x,z);
    pts.push(p);
  }
  // Preserve the steps of the sinkhole and the shallow worn tread.
  for(const site of [temple,trail]){
    for(let x=site.x-37;x<=site.x+18;x+=.5)for(let z=site.y-64;z<=site.y+18;z+=.5){
      const edge=chasm(x,z)?.d;
      if(!(edge>=-5&&edge<=2.1)&&footpath(x,z)>1.11)continue;
      const p=point(x,sample(heights,x,z),z);
      p.d=shore(x,z);
      pts.push(p);
    }
  }
  // Sample the rolled rim by distance to the fracture. This avoids
  // regular stair steps where the steep wall crosses the map grid.
  for(const offset of [-2.4,-.45,.14]){
    for(let i=0;i<132;i++){
      const a=i*Math.PI/66,dx=Math.cos(a),dz=Math.sin(a);
      let lo=2,hi=18;
      for(let j=0;j<12;j++){
        const r=(lo+hi)/2;
        if(chasm(temple.x+dx*r,temple.y+dz*r).d<offset)lo=r;
        else hi=r;
      }
      const x=temple.x+dx*lo,z=temple.y+dz*lo;
      const p=point(x,sunken(x,z,6),z);
      p.d=shore(x,z);
      pts.push(p);
    }
  }
  sampleSpring(pts);
  for(const p of pts)sculptSpring(p);
});
for(const tri of terrain)if(tri.some(p=>p.pool))fillPool(tri);
