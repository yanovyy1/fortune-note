import {sculpt,outlet,fracture} from './landforms.mjs';
import {sstep as smooth,clamp} from '../../js/sculpt.mjs';
import {x0,z0,width,depth,land,beach,shore,n,mix} from './geography.mjs';

// Each seam runs from its low toe to a broken high edge. The exposed
// side is much steeper than the dip slope on the other side of the bed.
// Entries: start x/z, end x/z, height, breadth multiplier, facing.
const seams=[
  // Northern fingers and the strait
  [1005,369,1060,349,12,1,1],[1015,378,1062,397,17,.91,-1],
  [1026,392,1074,413,19,.78,-1],[1043,407,1081,427,13,.83,-1],
  [933,439,958,423,13,.87,1],[929,456,960,445,14,.86,1],
  [964,458,1008,472,14,.79,-1],[993,466,1044,523,19,.89,-1],
  [1021,483,1062,531,17,.91,-1],[1055,434,1098,460,13,.82,-1],
  [960,519,1033,497,17,.92,1],[954,530,1004,515,14,.75,1],
  [1002,536,1063,511,14,1,1],[1024,546,1056,543,12,.84,1],
  // Northern ridge, rake and fractured root
  [1000,582,1076,548,17,1.05,1],[1052,561,1119,518,33,.95,1],
  [1074,568,1129,527,28,.76,1],[1086,568,1135,541,23,.71,1],
  [1085,511,1118,534,26,1.22,-1],[1110,532,1140,518,17,.85,1],
  [1086,490,1112,507,21,.78,-1],[1067,528,1102,508,23,.69,1],
  [1058,527,1109,515,28,1.14,1],[1086,513,1123,541,28,1.24,-1],
  [1074,550,1105,514,31,.94,1],[1081,557,1110,532,28,.76,1],
  [1088,564,1123,542,25,.75,1],[1096,566,1128,550,17,.68,1],
  // Central fault system
  [975,637,1034,638,15,.97,1],[997,647,1044,637,21,.82,1],
  [1046,635,1103,607,25,.86,1],[1083,619,1144,586,26,.76,1],
  [1114,602,1147,578,22,.86,1],[1126,586,1150,600,16,.91,-1],
  [1063,653,1114,645,16,.77,1],[1091,651,1156,622,21,.8,1],
  [1130,644,1161,631,19,.72,1],[1142,644,1163,658,13,.71,-1],
  [1034,675,1085,671,17,.75,1],[1012,703,1074,682,13,.73,1],
  [986,668,1036,657,22,.95,1],[1005,675,1042,662,20,.89,1],
  [1026,645,1066,635,28,1.3,1],[1043,655,1083,625,27,1.04,1],
  [1047,669,1076,649,19,1,1],[1050,638,1093,609,21,.96,1],
  [1080,635,1118,604,19,.75,1],[1126,664,1164,652,16,.91,1],
  // Eastern scarp and its long narrow flanking ridges
  [1031,730,1111,702,25,1.02,1],[1084,708,1134,690,30,.97,1],
  [1092,723,1136,708,20,.84,1],[1106,698,1152,677,21,.88,1],
  [1133,698,1163,694,14,.88,1],[1038,771,1124,737,23,.88,1],
  [1071,773,1144,731,21,.73,1],[1098,770,1130,755,18,.79,1],
  [1058,749,1090,742,14,.71,1],[1080,788,1113,789,20,.96,-1],
  [1090,799,1114,810,16,.92,-1],[1093,822,1113,829,15,1,-1],
  [1054,736,1106,702,26,.76,1],[1081,738,1119,710,23,.82,1],
  [1100,718,1149,700,20,1.25,1],[1125,730,1151,712,18,.84,1],
  // Western valley. Low wind-scoured outcrops in the sand.
  [789,566,816,555,12,.8,1],[794,573,810,569,11,.83,1],
  [859,529,892,520,11,.71,1],[885,555,925,543,10,.75,1],
  [918,573,982,560,12,.88,1],[921,624,947,618,8,.64,1],
  [914,663,975,645,9.3,.65,1],[957,691,1009,668,11,.8,1],
  [865,695,887,688,9,.78,1],[883,711,907,699,10,.7,1],
  [944,800,1020,760,16,.91,1],[961,776,995,753,13,.95,1],
  [919,810,891,784,15,.85,-1],[882,794,910,788,13,.81,1],
  [906,653,989,626,10,.63,1],[949,701,998,682,12,.69,1],
  [915,559,989,538,13,.85,1],[910,676,959,661,9,.78,1],
  // Southern steppe, canyon rim, outer islands and cape
  [987,822,1054,799,19,.87,1],[968,848,1005,832,16,.71,1],
  [966,879,997,887,18,.8,-1],[991,906,1032,887,19,.87,1],
  [1007,895,1042,876,16,.71,1],[1069,856,1112,834,24,.92,1],
  [1075,866,1113,844,19,.81,1],[1072,883,1112,875,18,.8,1],
  [1085,895,1102,883,18,.78,1],[1081,916,1100,929,13,.83,-1],
  [1059,962,1102,936,16,.91,1],[1068,980,1103,955,22,.82,1],
  [1080,991,1101,969,15,.78,1],[1069,1045,1097,1038,13,.85,1],
  [1080,1057,1092,1047,11,.88,1],
  [891,907,924,908,12,.93,-1],[914,930,948,918,13,.89,1],
  [936,938,962,933,12,.97,1]
];
export const res=2,W=width*res,H=depth*res;
const len=W*H;
export const floor=new Float32Array(len),heights=new Float32Array(len);
const dist=new Float32Array(len),bank=new Float32Array(len);
const X=new Float32Array(len),Z=new Float32Array(len);
export function sample(field,x,z){
  const u=(x-x0)*res,v=(z-z0)*res,i=(u|0)+W*(v|0);
  return mix(mix(field[i],field[i+1],u%1),mix(field[i+W],field[i+W+1],u%1),v%1);
}
for(let j=0;j<H;j++)for(let i=0;i<W;i++){
  const x=x0+i/res,z=z0+j/res,k=i+j*W;
  const d=dist[k]=shore(x,z);
  const sand=bank[k]=d<22?beach(x,z):0;
  floor[k]=heights[k]=land(x,z,d,sand);
  X[k]=x+4.26*n(x,z,17)+.93*n(z,x,6)+.27*n(x,z,2);
  Z[k]=z+4.43*n(z,x,15)+.81*n(x,z,6)+.34*n(z,x,3);
}
function ridge([ax,az,bx,bz,peak,breadth,facing]){
  const L=Math.hypot(bx-ax,bz-az),dx=(bx-ax)/L,dz=(bz-az)/L;
  const pad=peak*1.98+13;
  const x1=Math.max(0,Math.floor((Math.min(ax,bx)-pad-x0)*res));
  const x2=Math.min(W,(Math.max(ax,bx)+pad-x0)*res);
  const z1=Math.max(0,Math.floor((Math.min(az,bz)-pad-z0)*res));
  const z2=Math.min(H,(Math.max(az,bz)+pad-z0)*res);
  for(let j=z1;j<z2;j++)for(let i=x1;i<x2;i++){
    const k=j*W+i;
    if(dist[k]<1)continue;
    const x=X[k],z=Z[k],u=x-ax,v=z-az;
    const along=u*dx+v*dz,side=(v*dx-u*dz)*facing;
    const t=clamp(along/L,0,1);
    const breakage=n(along+ax,az,10.2);
    const top=peak-(peak-6)*(.93*(1-t)**1.41+.11*t)+3.36*n(x,z,13)+.79*n(x,z,5)
      +Math.min(3.2,peak*.16)*breakage;
    const relief=top-floor[k];
    if(relief< -3)continue;
    const run=(side>0?.53:1.04)*breadth*(1+.48*n(x,z,17));
    const edge=Math.abs(side)-(.45+t*1.13);
    const end=Math.max(-along,along-L);
    const cross=edge/run;
    const tip=end*1.04;
    const drop=Math.max(.19*Math.abs(side),cross,tip,.76*cross+.67*tip);
    if(drop>relief*2+9)continue;
    const fall=Math.min(drop,relief*.56+(drop-relief*.56)*.49);
    const facet=fracture(x,z,fall,relief);
    const base=smooth(.3,1.07,fall/Math.max(1,relief));
    const mass=top-fall+facet-(1.96*n(x,z,13)+breakage*1.32)*base;
    const blend=clamp(.39*relief,3.3,7.2);
    const q=Math.max(0,blend-Math.abs(heights[k]-mass));
    const reach=Math.hypot(Math.max(0,end),side);
    const fade=(1-smooth(pad*.6,pad-4,reach))*smooth(-3,.5,relief);
    heights[k]=mix(heights[k],Math.max(heights[k],mass)+q*q/(4*blend),fade);
  }
}
for(const line of seams)ridge(line);

for(let k=0;k<len;k++)if(dist[k]>=0){
  const x=x0+k%W/res,z=z0+Math.floor(k/W)/res;
  const fade=smooth(1.6,11+bank[k]*8,dist[k]);
  const h=mix(floor[k],sculpt(x,z,heights[k]),fade);
  heights[k]=outlet(x,z,h,dist[k]);
}
