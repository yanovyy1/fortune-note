import {CatmullRomCurve3,Vector3} from 'three';
import {clamp,sstep as smooth} from '../../js/sculpt.mjs';
import {locations,mix,n} from './geography.mjs';

export const temple=locations.find(p=>p.id==='sunken-temple');
export const trail=locations.find(p=>p.id==='thousand-knots');

// Broken limestone rim above the buried sanctuary. Negative distances
// are inside the collapse. Its floor stays above the map's sea plane.
const faults=[
  [1,.23,11.3],[.66,.84,8.9],[.16,1,7.9],[-.65,.76,9.8],
  [-1,.16,11.9],[-.81,-.72,10.6],[-.29,-1,8.9],[.58,-.8,9.7],[.93,-.33,10.8]
];
export function chasm(x,z){
  const u=x-temple.x,v=z-temple.y;
  if(Math.abs(u)>30||Math.abs(v)>26)return null;
  const X=u+2*n(x,z,4.7)+.51*n(x,z,1.87)+.22*v;
  const Z=v+1.41*n(z,x,4.2)+.46*n(x+7,z,1.7);
  let edge=-20;
  for(const [a,b,r] of faults)edge=Math.max(edge,a*X+b*Z-r);
  const notch=1.98*(1-smooth(.2,2.7,Math.abs(u+.42*v-4)))*smooth(2,7,v);
  const d=edge-notch;
  const height=clamp(12.6-.266*v-.105*u+2.6*n(x,z,8)+1.15*n(z,x,3.8),8.65,16.9);
  return {d,height};
}
export function sunken(x,z,h){
  const f=chasm(x,z);
  if(!f)return h;
  const {d,height}=f;
  const debris=.44+.64*(n(x,z,1.8)+.5)+.4*n(z,x,.8);
  const drift=1.05*n(x+z*.15,z,2.75);
  const ledge=.3*smooth(-4.7,-2.52,d+drift)+.62*smooth(-2.19,-.46,d+.48*drift)+.08*smooth(-.46,.21,d);
  const flank=height-Math.max(0,d)*(.44+.39*n(x,z,4))-.9*smooth(1.7,3.9,d);
  const outer=Math.max(h,flank)+Math.max(0,3-Math.abs(h-flank))**2/12;
  const y=mix(debris,outer,ledge);
  return mix(y,h,smooth(2,12.7,d));
}

// Start on the northern saddle and climb the ridge in switchbacks.
// The last point is the original location anchor just shy of the drop.
const waypoints=[
  [-34,-62],[-31,-58],[-31.4,-51],[-27.3,-44],[-28,-39],
  [-21.4,-34],[-14,-32.8],[-11.3,-29.3],[-13,-25.5],[-10.6,-22.3],
  [-4,-20.4],[2.5,-17.5],[1,-14.5],[-7.6,-12.1],[-9,-9.6],
  [-5.9,-7.2],[-.6,-6.5],[2.2,-4.4],[0,0]
];
const route=new CatmullRomCurve3(waypoints.map(([u,v])=>new Vector3(trail.x+u,0,trail.y+v)));
export const line=route.getSpacedPoints(165);
export function footpath(x,z){
  const u=x-trail.x,v=z-trail.y;
  if(u < -38||u>7||v < -65||v>3)return 10;
  let d=10;
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i];
    if(Math.abs(a.x-x)>3||Math.abs(a.z-z)>3)continue;
    const dx=b.x-a.x,dz=b.z-a.z;
    const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1);
    d=Math.min(d,Math.hypot(x-a.x-t*dx,z-a.z-t*dz));
  }
  return d;
}
function headland(x,z,h){
  const u=x-trail.x,v=z-trail.y;
  if(Math.abs(u)>30 || v< -38 || v>23)return h;
  const X=u+1.63*n(x,z,7)+.42*n(x,z,2.1);
  const Z=v+1.1*n(z,x,5)+.42*n(z,x,1.8);
  const wall=Math.max(Z+.21*X-1.6,Z-.48*X-4.1,.94*X+.32*Z-7.5,-X+.12*Z-10);
  const top=15.3+.33*v+.046*u+.95*n(x,z,6)+.41*n(z,x,2.8);
  const apron=Math.max(0,wall);
  const rock=top-Math.min(2.81*apron,4.38+.77*apron)-.62*smooth(1,3,apron);
  const grooves=n(x+.34*z,z*.31,3)+.36*n(x-.23*z,z*.19,2);
  const foot=rock+3.45*grooves*smooth(.4,4,apron);
  const merge=Math.max(3.9-Math.abs(foot-h),0);
  return mix(h,Math.max(h,foot)+merge*merge/15.6,
    smooth(-34,-20,v)*(1-smooth(13,21,v))*(1-smooth(16,26,Math.abs(u))));
}
export function southHeight(x,z,h,d){
  if(d<3)return h;
  const y=headland(x,z,sunken(x,z,h));
  const tread=1-smooth(.2,1.05,footpath(x,z));
  return mix(h,y-.14*tread,smooth(3,8,d));
}
export function southPaint(color,x,z){
  const f=chasm(x,z);
  if(f && f.d<9){
    const light=smooth(-4.3,.52,f.d)+.13*n(x+z*.51,z*.8,1.8);
    const chip=n(x,z,1.11)*12+n(x,z,3)*17;
    const rock=[27+98*light,29+89*light,42+72*light];
    const over=1-smooth(.5,6.7,f.d+2*n(x,z,2.81));
    color=color.map((c,i)=>mix(c,rock[i]+chip,over));
  }
  const d=footpath(x,z);
  if(d>1.8)return color;
  const worn=.53+.3*n(x,z,3.2)+.17*n(x,z,.8);
  const fade=smooth(-62.5,-58,z-trail.y);
  const earth=1-smooth(worn-.21,worn+.16,d);
  const bank=1-smooth(worn+.06,worn+.56,d);
  const fleck=n(x,z,1.1)*12;
  return color.map((v,i)=>mix(v*.74,[212,183,133][i]+fleck,earth)*bank*fade+v*(1-bank*fade));
}
