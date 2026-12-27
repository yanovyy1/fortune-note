import {inlet} from './inlet.mjs';
import {southHeight} from './south.mjs';
import {hash,sstep as smooth,clamp} from '../../js/sculpt.mjs';
import {x0,z0,width,depth,land,beach,shore,n,mix,preserveCity} from './geography.mjs';

// Each entry cuts a tilted summit from a stack of rock. Long and short
// radii, heading, elevation and the preferred downhill direction are in
// map units. The last number controls the reach of the shoulders.
const peaks=[
  [324,248,18,6,-.91,13,-5,9,1],[310,282,20,9,-.75,18,-8,9,1],
  [299,305,16,5,-.84,14,-10,8,1],[309,351,26,10,-.74,21,-10,9,1],
  [297,380,19,8,-.81,24,-10,6,1],[282,418,23,11,-.84,30,-12,9,1],
  [267,444,20,14,-.83,37,-12,10,1],[248,458,22,10,-.61,26,-9,12,.9],
  [272,463,14,9,.78,23,11,10,.88],
  // Broken saddle, the two halves of the main summit and its terraces.
  [246,492,22,16,-.35,42,-10,10,.84],[232,520,32,21,-.51,51,-19,18,.91],
  [251,523,16,16,-.21,48,-1,7,.82],[209,543,19,9,-.91,36,-13,15,.93],
  [222,554,16,12,-.38,39,-12,8,.95],[254,553,12,10,-.2,31,8,10,.8],
  [263,561,12,9,.21,21,6,7,.88],[265,574,12,8,.28,17,8,10,.81],
  [226,584,28,14,-.54,34,-18,14,1],[202,609,17,8,-.85,23,-11,11,.94],
  [235,604,10,7,-.7,20,-5,7,.86],[313,545,7,5,-.4,14,-3,3,.8],
  // Shallow tilted benches fold into the western side of the plain.
  [210,666,23,14,-.47,20,-12,12,1.1],[224,643,13,11,-.68,23,-9,12,1],
  [205,679,15,8,-.45,16,-13,7,1.15],[217,717,19,14,-.32,22,-14,12,1.08],
  [227,739,12,8,-.95,19,-6,9,1.17],[223,771,17,10,-.41,18,-10,9,1.2],
  [212,788,11,6,-1.1,14,-6,8,1.18],[244,835,21,12,-.69,20,-14,14,1.18],
  [235,856,15,7,-.84,16,-9,8,1.2],[246,894,12,7,-1.24,13,-9,12,1.24],
  [240,926,9,5,-.91,10,-4,5,1.16],[272,971,9,4,.38,7,-5,4,1.08],
  [284,1004,14,6,.69,8,-5,6,1.1],[303,1020,9,5,.81,7,-3,4,1.25],
  [270,750,9,7,-.59,13,-7,7,.83],[275,792,11,5,1.07,11,3,7,.89],
  [278,817,10,4,.99,12,3,4,.87],[272,855,14,6,-1.21,12,-2,6,.9],
  // High table above the inlet. Lower eastward, open at the capital.
  [306,704,24,15,-.18,23,-12,7,.91],[330,710,17,12,.16,20,-3,8,.94],
  [346,696,9,7,-.68,15,-5,5,.8],[370,719,15,8,-.64,16,-10,9,.95],
  [401,732,20,7,.28,14,-13,15,1.21],[432,749,20,11,-.14,18,-12,10,1.02],
  [457,756,18,11,-.56,20,-7,14,.93],[478,747,13,8,-1,17,-8,9,.93],
  [483,777,13,6,-.31,14,-10,7,1.06],[439,716,12,4,.46,10,-4,1,1],
  [471,722,18,5,.09,11,-2,4,1],[492,728,12,4,.24,10,-1,6,1],
  [545,767,9,4,.67,8,-4,5,1.1],[538,799,12,5,.24,9,-3,5,1.05]
];

// A shared height field for the entire continent. The shape at the base
// of one mountain can continue into adjacent mountains or the valley.
export const res=2,W=width*res,H=depth*res;
const len=W*H;
export const floor=new Float32Array(len),heights=new Float32Array(len);
const dist=new Float32Array(len),bank=new Float32Array(len);
export const grid=(x,z)=>Math.round((z-z0)*res)*W+Math.round((x-x0)*res);
export function sample(field,x,z){
  const u=(x-x0)*res,v=(z-z0)*res,i=(u|0)+W*(v|0);
  return mix(mix(field[i],field[i+1],u%1),mix(field[i+W],field[i+W+1],u%1),v%1);
}
for(let j=0;j<H;j++)for(let i=0;i<W;i++){
  const x=x0+i/res,z=z0+j/res,k=i+j*W;
  const d=dist[k]=shore(x,z);
  const sand=bank[k]=d<24?beach(x,z):0;
  floor[k]=heights[k]=land(x,z,d,sand);
}
function union(a,b,k){
  const f=Math.max(k-Math.abs(a-b),0);
  return Math.max(a,b)+f*f/(4*k);
}
for(const [cx,cz,w,l,heading,level,driftX,driftZ,reach] of peaks){
  const cs=Math.cos(heading),sn=Math.sin(heading);
  const relief=Math.max(2,level-floor[grid(cx,cz)]);
  const radius=w+relief*1.8+23;
  const seed=cx*37+cz;
  // Half spaces produce broad cut faces. A steeper inner plane folds
  // into a long shallow apron, with a different slope on every side.
  const sides=Array.from({length:8},(_,j)=>{
    const a=(j+.37*(hash(seed,j)-.5))*Math.PI/4;
    const nx=Math.cos(a),nz=Math.sin(a);
    const tx=cs*nx-sn*nz,tz=sn*nx+cs*nz;
    const r=Math.hypot(w*nx,l*nz)*(.68+.39*hash(j,seed));
    const fall=(tx*driftX+tz*driftZ)/Math.max(9,relief);
    const run=Math.max(.225,reach*(.31+.25*hash(seed+3,j)+Math.max(-.155,fall)));
    return {tx,tz,r,run};
  });
  const tilt=.068+.148*hash(cx,cz);
  for(let j=Math.max(1,Math.floor((cz-radius-z0)*res));j<Math.min(H-1,(cz+radius-z0)*res);j++){
    for(let i=Math.max(1,Math.floor((cx-radius-x0)*res));i<Math.min(W-1,(cx+radius-x0)*res);i++){
      const k=i+j*W;
      if(dist[k]<1)continue;
      const x=x0+i/res,z=z0+j/res;
      const u=x-cx,v=z-cz;
      const X=u+1.48*n(x,z,10)+.44*n(z,x,3.8);
      const Z=v+1.21*n(z,x,9)+.42*n(x+7,z,3);
      let drop=-1e3;
      for(const {tx,tz,r,run} of sides){
        const edge=X*tx+Z*tz-r;
        const t=edge/run;
        // Eroded fans spread laterally as they descend.
        drop=Math.max(drop,Math.min(t,relief*.61+(edge-relief*.61*run)/(run+.76)));
      }
      if(drop>relief+19)continue;
      const crest=level+tilt*(u*cs+v*sn)+.045*(u*sn-v*cs)+.53*n(x,z,5);
      // Fissures follow each formation's original bedding. Vary their
      // depths between slopes and fade the cuts into the lower fans.
      const seam=X*sn-Z*cs+.27*drop+.6*n(x,z,5);
      const rib=n(seam+seed,drop*.16,6.8)+.39*n(seam,drop*.3,3.5);
      const joint=1-smooth(.015,.16,Math.abs(n(seam+seed,drop*.09,9.3)));
      const span=Math.max(1,Math.hypot(u,v));
      const cut=n(17*u/span+seed,17*v/span+.073*drop,5.2);
      const blade=Math.max(0,1-Math.abs(cut-.08)*6.8);
      const grooves=smooth(-1,relief*.28,drop)*Math.min(3.8,.22*relief)
        *(rib-.43*joint+.46*cut-.44*blade)*(.93+.54*n(z,x,17));
      const mass=crest-union(0,drop,.73)+grooves;
      const merge=clamp(.32*relief,3.45,8.35);
      const joined=union(heights[k],mass,merge);
      heights[k]=mix(heights[k],joined,smooth(2,16+bank[k]*7,dist[k]));
    }
  }
}
for(let k=0;k<len;k++)if(dist[k]>=0){
  const x=x0+k%W/res,z=z0+Math.floor(k/W)/res;
  const bay=inlet(x,z,dist[k]);
  if(bay)heights[k]=union(heights[k],bay.height,1.3);
  heights[k]=preserveCity(x,z,dist[k],southHeight(x,z,heights[k],dist[k]));
}
