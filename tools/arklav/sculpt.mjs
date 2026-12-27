import {mesh} from '../solatorin/mesh.mjs';
import * as geography from './geography.mjs';
import * as relief from './relief.mjs';

export const {terrain,stone}=mesh(geography,relief,null,.335,[
  [949,414,5,.3,5.4],[864,519,4,-.54,4.6],[856,688,5,.53,5.3],
  [925,800,4,.86,4.8],[1138,753,6,-.87,6.3],[1086,1059,4,-.56,4.6]
]);

// Settle just the taller stones into the bank, keeping the original clusters.
for(const p of new Set(stone.flat()))p.y-=.17*Math.max(0,p.y-2.2);

// Shear the upper beds forward after triangulation. Shared vertices keep
// the overhang, undercut and talus connected, including on the shaded side.
// x, z, centre of bend, horizontal displacement per unit of rise, vertical scale
const crests=[
  [1082,518,19,-1.06,0,1],
  [1051,646,21,-1.06,.08,.92],
  [1080,708,18,-1.52,.38,.9]
];
for(const p of new Set(terrain.flat())){
  // Match the underwater face to the worn cliff foot, leaving sand alone.
  if(p.y<0)p.y*=.4+.6*p.sand;
  if(p.y<=15)continue;
  for(const [x,z,base,dx,dz,dy] of crests){
    const r=Math.hypot((p.x-x)/50,(p.z-z)/30);
    if(r>=1.15||p.y<=base-3)continue;
    // Ramp strain continuously from zero to the full lean across six
    // height units so a triangle spanning the bend cannot kink sharply.
    const above=p.y-base;
    const bend=above<3?(above+3)**2/12:above;
    const t=Math.min(1,(1.15-r)/.55);
    const rise=bend*t*t*(3-2*t);
    p.paintPosition={x:p.x,z:p.z};
    p.x+=dx*rise;
    p.z+=dz*rise;
    p.y+=(dy-1)*rise;
    break;
  }
}
