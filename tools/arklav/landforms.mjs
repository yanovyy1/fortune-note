import {clamp,sstep as smooth} from '../../js/sculpt.mjs';
import {mix,n,capital,canyon} from './geography.mjs';
import {summit,north,east,peninsula,strait,cape,steppe,plateau} from './regions.mjs';

// x, z, elevation, bearing, run/rise, flank width, width of broken crown.
// Use different skyline profiles but the same stone on all six ranges.
const ranges=[
  // Broad, stepped ridge at the city with a lower shelf towards the plain.
  [summit,[
    [capital.x,capital.y,47,-21,.89,.83,2.1],[1066,637,40,-25,1.05,.87,2.8],
    [1046,659,30,132,1.23,.56,1.65],[1034,652,22,157,1.37,.68],
    [1062,658,30,134,1.47,.54,1.8],[1024,660,18,161,1.24,.63]
  ]],
  // Tall northern prow and a second, offset summit across the saddle.
  [north,[
    [1082,518,53,0,1.1,.71,.65],[1100,514,40,9,1.24,.74,2],
    [1098,538,41,23,1.12,.61,1.7],[1081,549,30,144,1.58,.51],
    [1075,532,31,149,1.53,.56,1.3],[1111,525,32,14,1.3,.73],
    [1112,547,30,27,1.17,.71],[1070,513,25,156,1.31,.73]
  ]],
  // Long low blade in the east, with two receding outcrops.
  [east,[
    [1080,708,40,-16,1.81,.69,.65],[1099,693,30,-15,1.53,.71,1.6],
    [1115,716,28,144,1.5,.58,2.1],[1126,700,25,-21,1.38,.69],
    [1089,723,24,143,1.51,.59],[1061,715,18,152,1.37,.68]
  ]],
  [cape,[[1101,792,23,37,1.39,.8],[1099,801,17,29,1.26,.55]]],
  [strait,[[1032,498,23,56,1.63,.65],[1033,507,19,44,1.42,.61]]],
  [peninsula,[[1033,390,23,26,1.91,.73],[1039,400,20,29,1.7,.6],[1051,394,16,24,1.59,.66]]]
].map(([mask,peaks])=>[mask,peaks.map(([x,z,h,angle,run,w,cap=1])=>{
  const a=angle*Math.PI/180;
  return {x,z,h,run,w,cap,c:Math.cos(a),s:Math.sin(a)};
})]);

// Broken bedding and shallow joints, shared by the low ridges and peaks.
// Use map coordinates so grooves do not repeat for every local slope.
export function fracture(x,z,drop,relief){
  const grain=x+.61*z+.14*drop;
  const joint=n(grain,.39*z,10.4)+.27*n(grain,.7*z,5.1);
  const crack=1-smooth(.015,.16,Math.abs(joint-.06));
  const chip=n(.7*x-.46*z,.52*x+.85*z,8.4);
  const strength=Math.min(5.2,Math.max(0,relief*.27))*smooth(-2,6,drop);
  const fault=(grain+3*n(z,x,16))/13;
  const ledge=.5-2*Math.abs(fault-Math.round(fault));
  return strength*(.78*joint-.4*crack+.76*chip+.42*ledge)*(1-smooth(.46,1.07,drop/Math.max(1,relief)));
}

function fold(x,z,h,peaks){
  const wx=3.6*n(x,z,17)+.83*n(z,x,6),wz=3.7*n(z,x,18)+.78*n(x,z,5);
  for(const p of peaks){
    const dx=x-p.x,dz=z-p.z;
    const wear=smooth(0,16,Math.abs(dx)+Math.abs(dz));
    const a=dx+wx*wear,b=dz+wz*wear;
    const u=p.c*a+p.s*b,v=p.c*b-p.s*a;
    const end=Math.max(u/p.run,-u*1.95);
    const side=Math.max(v*1.21,-v*.92)/p.w;
    const rim=Math.max(end+.22*side,side+.12*end,.69*end+.74*side);
    const drop=Math.max(.31*rim,rim-p.cap);
    const relief=p.h-6;
    if(drop>relief*1.8)continue;
    const fall=drop-.48*Math.max(0,drop-.56*relief);
    const surface=p.h-fall+fracture(x,z,fall,relief)
      +wear*(4.1*n(x,z,16)+.81*n(z,x,5));
    const joint=Math.max(0,4-Math.abs(h-surface));
    h=Math.max(h,surface)+joint*joint/16;
  }
  return h;
}

// Variable half-widths measured at the outer sandstone ledges. The smaller
// draws taper uphill, leaving high interlocking headlands between branches.
const channels=[
  [[1050,771,8],[1050,782,14],[1033,793,18],[1031,801,16],[1044,811,17],
   [1042,822,19],[1021,829,18],[canyon.x,canyon.y,20],[1000,849,17],
   [994,856,15],[1006,867,17],[1001,876,16],[981,886,15],[968,881,13],[952,884,12]],
  [[1032,795,12],[1013,799,12],[1009,791,7],[1000,783,2]],
  [[1044,813,12],[1058,806,11],[1059,795,6],[1069,790,2]],
  [[1021,831,14],[1006,822,12],[1012,813,7],[998,805,2]],
  [[1000,850,12],[1003,839,8],[988,830,2]],
  [[1021,840,13],[1032,846,10],[1046,837,7],[1058,838,2]],
  [[1007,867,13],[1020,862,10],[1021,874,6],[1013,883,2]],
  [[995,857,9],[981,873,9],[969,876,3]]
];
const cuts=channels.flatMap(path=>path.slice(1).map(([bx,bz,bw],i)=>{
  const [x,z,w]=path[i],dx=bx-x,dz=bz-z;
  return {x,z,w,dx,dz,dw:bw-w,inv:1/(dx*dx+dz*dz)};
}));
// Cut down to a gently sloping fan at the western outlet. Use the same
// coastal bevel as the rest of the map in the last strip before the water.
export function outlet(x,z,h,d){
  if(x>985||x<951||z<868||z>898)return h;
  const cross=z-882-2.6*Math.sin((x-971)/5)-1.9*n(x,z,6);
  const reach=(1-smooth(970,985,x))*smooth(1.6,6,d);
  const t=(1-smooth(2,7,Math.abs(cross)))*reach;
  return mix(h,Math.min(h,.75+.082*d+.12*Math.abs(cross)),t);
}

function erode(x,z,h){
  const warp=6.7*n(x,z,12)+2.4*n(z,x,5)+.87*n(x,z,2.4);
  const twist=6.3*n(z,x,10)+2.3*n(x,z,4.7)+.74*n(z,x,2.7);
  const weight=plateau(x+warp,z+twist,11,8);
  if(!weight)return h;
  const bedding=1.6*n(x,z,14)+.73*n(z,x,6);
  let section=0;
  for(const c of cuts){
    const a=x+warp-c.x,b=z+twist-c.z;
    const t=clamp((a*c.dx+b*c.dz)*c.inv,0,1);
    const w=c.w+t*c.dw;
    const r=Math.hypot(a-t*c.dx,b-t*c.dz)/(w*(1+.16*n(z,x,7)));
    const toe=.28+.057*bedding,lip=.69-.082*bedding;
    // Two bands of resistant stone separated by sloping rubble.
    const depth=1-.18*smooth(.13,.96,r)-.37*smooth(toe-.074,toe+.094,r)
      -.1*smooth(.36,.65,r)-.29*smooth(lip-.089,lip+.067,r)-.06*smooth(.78,1.12,r);
    section=Math.max(section,depth*smooth(1,14,w));
  }
  const rim=20+4.4*n(x,z,20)+1.8*n(z,x,8)+.8*n(x,z,3)+.21*(h-14);
  const bed=2.8+.018*(885-z)+.72*n(x,z,5)+.52*smooth(.954,.996,section)*n(x,z,3);
  return mix(h,mix(rim,bed,section),weight);
}

export function sculpt(x,z,h){
  for(const [mask,peaks] of ranges){
    const weight=mask(x,z,14,4);
    if(weight)h=mix(h,fold(x,z,h,peaks),weight);
  }
  const grass=steppe(x,z,14,5);
  if(grass){
    const reach=z+.36*x+11*n(x,z,35)+3*n(z,x,10);
    const swale=n(x,reach*2.5,31);
    const plain=6.65+3.1*n(x,z,52)+4.2*swale+1.6*n(x,reach*2.3,15)
      +.47*n(z,x,6)-1.05*(1-smooth(.02,.2,Math.abs(swale+.19)));
    h=mix(h,plain,grass);
  }
  return x>945&&x<1095&&z>750&&z<917?erode(x,z,h):h;
}
