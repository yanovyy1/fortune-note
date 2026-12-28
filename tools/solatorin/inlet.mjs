import {sstep as smooth} from '../../js/sculpt.mjs';
import {n,spot} from './coast.mjs';

// Round off the head of the inlet before measuring distances to the sea.
// The open half of the circle follows the southeast axis of the channel.
export function fillInlet(x,z){
  if(x<523||x>544||z<769||z>783)return false;
  const dx=x-540,dz=z-776.75;
  return dx+.48*dz<0 && dx*dx+dz*dz>3*3;
}

// The inlet runs southeast from the capital. Keep the narrow end clear
// of large skerries without changing the placement of other rock groups.
export function stoneScale(x,z){
  return .24+.76*smooth(.72,1,spot(x,z-.48*(x-542),542,776,16,9));
}

// Leave the vertices straddling sea level intact. Short overlapping
// ridges shelter a strip of sand on the inside of each point.
export function inlet(x,z,d){
  if(x<536||x>606||z<761||z>826||d<=1.6)return;
  const north=z<789+.49*(x-566);
  const u=x+2*n(z,x,6);
  const v=z-.45*(x-568)+2.2*n(x,z,6)+.55*n(z,x,2.4);
  const r=north
    ? Math.min(spot(u,v,561,775,21,8),spot(u,v,579,776,13,5.6),spot(u,v,591,778,13,6.6))
    : Math.min(spot(u,v,580,807,12,6),spot(u,v,590,805,11,5.5));
  if(r>=1)return;
  const ridge=(1-smooth(.24,1,r))*smooth(1.6,5.6,d);
  const ledge=north?5.4-1.6*smooth(565,583,u):3.6;
  return {ridge,height:ridge*(ledge+1.6*n(x,z,8)+.5*n(z,x,3))};
}
