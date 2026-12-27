export {stoneScale} from './inlet.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../map-source.mjs';
import { noise, sstep as smooth } from '../../js/sculpt.mjs';
import { coastline, mix, spot, n } from './coast.mjs';
export { config, scale, sea, mix, spot, n } from './coast.mjs';

export const locations = JSON.parse(await fs.readFile(path.join(ROOT,'data/locations.json')))
  .filter(p => p.region === 'Солаторин');
export const capital = locations.find(p => p.terrainModel);
export const x0 = 112, z0 = 144, width = 512, depth = 1024;
// Keep the original drawn shoreline, including both fingers in the east.
// The cut between the continents passes only through open water.
export const shore=await coastline({x0,z0,width,depth,
  exclude:(x,z)=>(z<486 && x>385) || (z<643 && x>454)});
export function beach(x,z){
  const bay=1-smooth(.68,1.04,spot(x,z,388,778,60,37));
  const coves=1-smooth(.48,1,Math.min(spot(x,z,159,598,26,12),
    spot(x,z,295,832,26,30),spot(x,z,343,548,30,23),spot(x,z,212,413,37,42)));
  return Math.max(coves,bay,smooth(.53,.83,noise(x/39,z/42)+.18*n(x,z,11)));
}

// The valley floor and the two benches either side of the main pass.
// Terraces have their own drainage and escarpments, independent of the peaks.
function plains(x,z){
  const u=x+6*n(x,z,24)+1.2*n(x,z,5),v=z+8*n(z,x,22)+1.5*n(z,x,5);
  const a=u*.86-v*.51,b=v*.86+u*.51;
  const clay=1.4*n(u,v,37)+.81*n(a,b*1.6,17)+.34*n(a,b*2,9)+.13*n(x,z,3);
  const delta=v-604-.23*(u-280)+4*n(u,v,8)+5*n(u,v,22);
  const lip=1-smooth(-2,3.8,delta);
  const fan=1-smooth(-2,16,delta+4*n(u,v,4));
  const shelf=(.59*lip+.41*fan)*(1-smooth(34,66,Math.abs(u-286+.15*(v-533))))
    *smooth(442,512,v);
  const ledge=1-smooth(.875,1.06,spot(u,v,286,539,36,49));
  const east=(1-smooth(.76,1.05,spot(u,v-.44*(u-396),396,683,94,24)))
    *(.24+.76*smooth(360,435,u));
  const south=1-smooth(.9,1.04,spot(u,v,249,797,35,102));
  const west=1-smooth(.77,1.17,spot(u,v+.55*(u-190),190,588,46,22));
  const wash=smooth(.03,.22,n(a,b*1.85,23)+.12*n(a,b,6));
  return 4.65+clay+1.65*n(v,u,86)+shelf*7.1+ledge*1.72+east*4.1+
    south*2.35+west*1.8+wash*.68;
}
export function land(x,z,d=shore(x,z),sand=beach(x,z)){
  if(d<0)return Math.max(-3,d*2.2);
  const top=plains(x,z);
  const edge=3.95+2.6*n(x,z,24)+1.1*n(z,x,9);
  const lip=1.9+1.42*n(x,z,8)+.64*n(x,z,3);
  const step=smooth(.04,.31,n(x+z*.44,z,12)+.32*n(x,z,4));
  const cliff=edge*smooth(-.04,lip,d)+(top-edge)*smooth(lip,10,d)
    +step*.85*smooth(.4,2,d)*(1-smooth(2,5,d));
  const sandbar=.13*d+1.92*smooth(6.7,9.5,d);
  const h=mix(cliff,mix(sandbar,top,smooth(8,19,d)),sand);
  return Math.max(.002,h);
}
export function preserveCity(x,z,d,y){
  const radius=capital.terrainModel.diameter/2;
  const amount=smooth(radius+1,radius+11,Math.hypot(x-capital.x,z-capital.y));
  return mix(5.1,y,Math.max(amount,1-smooth(0,3,d)));
}
