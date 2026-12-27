import {mesh} from '../solatorin/mesh.mjs';
import {sstep as smooth} from '../../js/sculpt.mjs';
import * as geography from './geography.mjs';
import * as relief from './relief.mjs';

// Large broken slabs at the ends of the southern beds. Their bases
// overlap the cliffs so the irregular dry contour remains continuous.
const outcrops=[
  [793,382,11,-.74,21],[784,385,6,-.63,10],[802,378,7,-.65,13],
  [793,391,5,-.35,6],[786,393,3,.32,4],[805,386,5,-.76,8],
  [626,442,8,-.4,11],[618,438,5,.64,7],[635,441,5,.1,6],
  [563,423,7,-.66,11],[568,427,4,-.54,6],[552,417,4,-.34,6],
  [451,351,5,-1.34,11],[455,358,4,-1.31,7],[436,319,4,1.2,9],
  // Sheltered inner harbor. Keep the sandy landing and channel clear.
  [718,374,3.7,.88,4.2],[721.4,376,2.1,.81,2.5],[722.7,375,1.1,.92,1.2],
  [726,378.5,2,.37,2.4],[727.9,378.3,1,.43,1.1],[736,382,3.8,.34,4.3],
  [739.1,381.8,1.6,.6,1.4],[753,364.6,3.5,.87,3.7],[751,364.1,1.7,.6,1.8],
  [754,366.7,1.4,.51,1.5],[755.7,366.7,.8,.42,.9]
];
export const {terrain,stone}=mesh(geography,relief,null,.32,outcrops);

// Draw the northern skerries back against the bank at the narrow mouth.
// Shared vertices must move only once.
for(const p of new Set(stone.flat())){
  const bank=1-smooth(5,13,Math.abs(p.x-785));
  p.z-=4.2*bank*smooth(351,361,p.z)*(1-smooth(365.2,367,p.z));
}
