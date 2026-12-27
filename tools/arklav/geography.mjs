import fs from 'node:fs/promises';
import path from 'node:path';
import {ROOT} from '../map-source.mjs';
import {noise,sstep as smooth} from '../../js/sculpt.mjs';
import {coastline,mix,spot,n} from '../solatorin/coast.mjs';
export {config,scale,sea,mix,spot,n} from '../solatorin/coast.mjs';

export const locations=JSON.parse(await fs.readFile(path.join(ROOT,'data/locations.json')))
  .filter(p=>p.region==='Арклав');
export const capital=locations.find(p=>p.id==='arklav');
export const canyon=locations.find(p=>p.id==='canyon');
export const x0=752,z0=288,width=448,depth=816;
// Separate Corpes in open water. Include the two western islets, the
// broken peninsula and the long southern island in the same terrain.
export const shore=await coastline({x0,z0,width,depth,exclude:(x,z)=>z<470&&x<900});

export function beach(x,z){
  const cove=Math.min(spot(x,z,849,630,23,22),spot(x,z,893,595,31,16),
    spot(x,z,928,705,31,13),spot(x,z,971,850,17,28),spot(x,z,1052,878,15,32),
    spot(x,z,996,411,22,18),spot(x,z,935,550,31,14),spot(x,z,1065,927,13,16));
  return Math.max(1-smooth(.62,1.14,cove),smooth(.59,.87,noise(x/31,z/32)+.23*n(x,z,11)));
}

export function land(x,z,d=shore(x,z),sand=beach(x,z)){
  if(d<0)return Math.max(-3,d*2.15);
  const a=x-z*.27,b=z+x*.27;
  const wind=n(a,b*2.9,36)+.36*n(a,b*3,14);
  const grain=1.57*n(z,x,39)+1.55*wind+.32*n(x,z,7)+.16*n(x,z,3);
  const step=smooth(.04,.31,wind+.21*n(x,z,6));
  const plateau=1-smooth(.68,1.06,spot(x+6*wind,z+6*n(x,z,15),1015,835,83,82));
  const top=5.6+grain+step*.91+1.93*n(x,z,67)+plateau*7.7;
  // Retain the high headlands. A worn foot and a small broken bevel
  // spread the abrupt edge over a few samples without moving the shore.
  const wear=smooth(-.32,.37,n(x,z,19)+.34*n(z,x,7));
  const wall=4.46+2.25*n(x,z,24)+1.35*n(z,x,9)-.38*wear;
  const lip=1.88+1.07*n(x,z,7)+.31*n(z,x,3)+.58*wear;
  const bevel=mix(smooth(0,lip,d),smooth(0,lip+1.85,d),.24+.17*wear);
  const cliff=wall*bevel+(top-wall)*smooth(lip,13,d)
    +.51*step*smooth(.25,2,d)*(1-smooth(2,6,d));
  const shoreface=mix(.16*d+1.07*smooth(4,8,d),top,smooth(6,18,d));
  return Math.max(.002,mix(cliff,shoreface,sand));
}

// The shared mesher samples this callback only on the shoreline.
export function preserveCity(x,z,d,y){return y;}
