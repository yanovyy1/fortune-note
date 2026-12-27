import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../map-source.mjs';
import { noise, sstep as smooth } from '../../js/sculpt.mjs';
import { coastline, mix, spot, n } from '../solatorin/coast.mjs';
export { config, scale, sea, mix, spot, n } from '../solatorin/coast.mjs';

export const locations=JSON.parse(await fs.readFile(path.join(ROOT,'data/locations.json')))
  .filter(p=>p.region==='Корпес');
export const capital=locations.find(p=>p.id==='corpes');
export const x0=384,z0=100,width=528,depth=384;
// Cut through the water gap south of the tip of the mainland.
export const originalShore=await coastline({x0,z0,width,depth,exclude:(x,z)=>z>454});
export const pass={x:718.03,z:352.99},harbor={x:731.13,z:367.52};

// Extend the head of the existing inlet while retaining its outer spit.
// Each lobe is a distance in map units, negative on the water side.
function join(a,b,r){
  return Math.min(a,b)-Math.max(0,r-Math.abs(a-b))**2/(4*r);
}
export function shore(x,z){
  const d=originalShore(x,z);
  if(x<694||x>782||z<338||z>394)return d;
  const u=x-harbor.x+1.76*n(x,z,5)+.77*n(z,x,2.1);
  const v=z-harbor.z+2.2*n(z,x,7)+.75*n(x,z,2.8);
  const bowl=(Math.hypot((u-2)/16.5,(v-3.85-.13*u)/10.25)-1)*11;
  const east=(Math.hypot((u-13)/9.6,(v-1.6+.19*(u-13))/8.1)-1)*8;
  const channel=(Math.hypot((u-20)/18,(v-6.1+.13*(u-20))/7.6)-1)*8;
  const inner=join(join(bowl,east,2.2),channel,2.1);
  const inside=join(d,inner,1.9);
  const fade=smooth(0,14,Math.min(x-694,782-x,z-338,394-z));
  return mix(d,inside,fade);
}

// Axis from the city across the breach to the head of the bay.
export function approach(x,z){
  if(x<657||x>750||z<293||z>371)return 0;
  const u=x-pass.x,v=z-pass.z;
  const along=.8*u+.6*v;
  const bend=2.3*Math.sin(along/10)+1.55*n(x,z,9);
  const across=Math.abs(.8*v-.6*u-bend);
  const half=7.6+4.8*smooth(0,23,Math.abs(along))+2.6*n(z,x,10);
  return (1-smooth(half,half+10,across))*smooth(-58,-30,along)*
    (1-smooth(8,21,along))*(1-smooth(361,371,z));
}
export function beach(x,z){
  const inner=1-smooth(.79,1.15,spot(x,z,734,371,24,17));
  const ledges=Math.min(spot(x,z,726,380,14,7),spot(x,z,754,366,8,7));
  const coves=1-smooth(.53,1.08,Math.min(spot(x,z,751,374,34,13),
    spot(x,z,743,183,36,14),spot(x,z,489,358,16,21),spot(x,z,813,335,27,17),
    spot(x,z,577,424,30,15),spot(x,z,435,230,18,14)));
  return Math.max(inner,coves,smooth(.55,.89,noise(x/28,z/34)+.24*n(z,x,9)))*
    (.44+.56*smooth(.42,1.05,ledges));
}
export function basin(x,z){
  const u=x-627,v=z-277-.26*u;
  return Math.sqrt((u/(u<0?122:137))**2+(v/(v<0?61:70))**2);
}
export function land(x,z,d=shore(x,z),sand=beach(x,z)){
  if(d<0)return Math.max(-3,d*2.2);
  const a=x+.55*z,b=z-.31*x;
  const r=basin(x+6*n(x,z,24),z+8*n(z,x,36));
  const wash=n(a,b*2.4,32)+.37*n(a,b*2,9);
  const clay=1.73*n(x,z,26)+.99*wash+.44*n(a,b,6)+.14*n(x,z,2.1);
  const meadow=smooth(.41,1.21,r);
  const top=5.1+clay*(.38+meadow)+2.18*meadow+3.45*n(x,z,63)*meadow
    +1.11*smooth(.06,.3,wash)*meadow;
  const ledge=3.36+2.35*n(x,z,24)+1.2*n(z,x,8);
  const lip=1.92+1.55*n(x,z,8)+.53*n(x,z,3);
  const cliff=ledge*smooth(0,lip,d)+(top-ledge)*smooth(lip,11,d)
    +smooth(.1,.37,wash)*.98*smooth(0,2,d)*(1-smooth(2,6,d));
  const shoal=mix(.16*d+1.14*smooth(5,9,d),top,smooth(7,19,d));
  return Math.max(.002,mix(cliff,shoal,sand));
}
export function preserveCity(x,z,d,y){
  return mix(5.1,y,smooth(19,35,Math.hypot(x-capital.x,z-capital.y)));
}
