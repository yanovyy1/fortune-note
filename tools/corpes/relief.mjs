import {sstep as smooth,clamp} from '../../js/sculpt.mjs';
import {x0,z0,width,depth,land,beach,shore,n,mix,preserveCity,approach} from './geography.mjs';

// Each bedding line specifies [east, south, crest elevation, half breadth].
// The high NE wall folds back into the valley in several parallel buttresses.
// Low saddles along the foreground leave the inner basin visible.
const ridges=[
  [[467,249,28,4],[479,227,32,5],[483,211,26,4],[499,213,24,5],
   [520,201,29,6],[540,193,35,6],[558,195,32,6],[578,202,31,5],
   [603,194,36,7],[625,191,38,5],[655,200,59,5],[669,203,48,4],
   [683,207,54,6],[700,217,47,5],[716,221,39,5],[733,233,35,5],
   [755,248,32,6],[777,259,34,5],[798,274,31,6],[815,282,27,4],[836,290,21,5]],
  [[520,202,29,5],[532,220,17,5],[549,233,10,3]],
  [[565,188,23,4],[587,175,21,6],[603,181,19,4]],
  [[610,193,35,5],[595,211,29,5],[579,225,12,4]],
  [[655,200,59,5],[634,214,41,6],[622,227,39,4],[602,242,22,4],[590,249,11,3]],
  [[686,206,54,6],[670,221,43,5],[653,244,36,5],[636,260,14,4]],
  [[701,218,49,5],[689,242,41,5],[673,257,31,6],[660,272,18,4],[645,278,10,3]],
  [[719,225,41,5],[714,247,35,6],[698,261,23,4],[687,276,12,2]],
  [[751,245,30,4],[736,258,27,5],[714,280,13,4]],
  [[774,268,29,5],[758,291,23,4],[747,308,10,2]],
  [[778,260,34,5],[758,275,32,6],[741,291,26,5],[718,306,11,3]],
  [[806,277,28,5],[792,289,26,5],[774,306,19,3],[755,314,10,3]],
  [[750,203,12,4],[775,211,21,6],[788,217,24,5],[807,225,19,6],[834,237,13,4]],
  [[859,302,12,3],[841,310,19,5],[823,309,20,5],[814,294,24,5]],
  // Western flanks and the isolated spine on the long split headland.
  [[475,227,29,5],[484,247,28,5],[478,259,27,4],[475,272,24,6],[487,286,23,5],
   [503,293,26,5],[511,307,26,6],[513,318,23,6],[533,330,24,6],[554,346,22,4]],
  [[469,248,28,4],[456,262,22,4],[433,273,10,2]],
  [[484,247,28,4],[504,254,21,4],[524,266,10,2]],
  [[487,286,23,4],[473,297,17,3],[463,309,10,2]],
  [[511,307,22,3],[495,325,16,4],[493,340,9,3]],
  [[429,291,9,3],[445,304,24,4],[440,321,20,2],[449,338,23,2],[453,357,16,1]],
  // Southern arc and overlapping foothills.
  [[511,365,10,3],[538,354,19,5],[556,344,23,5],[573,350,32,5],[594,354,30,5],
   [612,367,19,6],[635,372,20,4],[658,366,24,6],[680,367,26,5],[696,359,20,4],
   [705,362,13,3]],
  [[729,343,15,3],[737,337,24,6],[756,326,34,6],[778,311,31,6],
   [796,303,37,4],[810,286,24,5]],
  [[575,350,26,5],[557,362,23,5],[534,376,17,4],[519,384,11,3]],
  [[544,398,11,3],[573,381,18,6],[602,383,23,6],[622,391,30,7],
   [648,392,35,6],[671,382,34,7],[692,376,27,5],[709,378,15,3],[727,390,13,3],[747,393,9,2]],
  [[653,388,33,5],[641,399,24,5],[627,414,10,3]],
  [[629,389,23,3],[618,405,16,4],[614,417,9,2]],
  [[622,339,9,3],[637,338,14,3],[644,343,10,2]],
  [[787,389,13,4],[794,382,23,7],[803,377,17,5]]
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
  const sand=bank[k]=d<24?beach(x,z):0;
  floor[k]=heights[k]=land(x,z,d,sand);
  X[k]=x+4.3*n(x,z,17)+1.01*n(z,x,6)+.28*n(x,z,2);
  Z[k]=z+4.4*n(z,x,18)+.83*n(x,z,5)+.29*n(z,x,2.6);
}
// Sweep broken tilted planes along each crest. The sunward flank spreads
// farther, the lee face shears away and both decay into shallow scree fans.
function fold([ax,az,ah,aw],[bx,bz,bh,bw]){
  const len=Math.hypot(bx-ax,bz-az),dx=(bx-ax)/len,dz=(bz-az)/len;
  const R=Math.max(ah,bh)*1.93+12;
  const fromX=Math.max(0,Math.floor((Math.min(ax,bx)-R-x0)*res));
  const toX=Math.min(W,(Math.max(ax,bx)+R-x0)*res);
  const fromZ=Math.max(0,Math.floor((Math.min(az,bz)-R-z0)*res));
  const toZ=Math.min(H,(Math.max(az,bz)+R-z0)*res);
  for(let j=fromZ;j<toZ;j++)for(let i=fromX;i<toX;i++){
    const k=j*W+i;
    if(dist[k]<1)continue;
    const u=X[k]-ax,v=Z[k]-az;
    const along=u*dx+v*dz,across=v*dx-u*dz;
    const t=clamp(along/len,0,1),end=along-t*len;
    const level=mix(ah,bh,t),w=mix(aw,bw,t)*smooth(6,23,level)*(.49+.38*n(X[k],Z[k],15)+.15*smooth(304,361,az));
    const distance=Math.max(Math.abs(across),Math.abs(end)*.97,
      .74*Math.abs(across)+.69*Math.abs(end)) - w;
    const relief=level-floor[k];
    if(distance>relief*1.99+8)continue;
    const x=X[k],z=Z[k];
    const side=clamp((.88*(dx*end-dz*across)+.46*(dz*end+dx*across))/Math.max(2,distance*.68),-1,1);
    const run=.72-.305*side+.26*n(x,z,21);
    const lip=relief*.64*run;
    const drop=Math.max(0,Math.min(distance/run,relief*.64+(distance-lip)/(run+1.12)));
    if(drop>relief+8)continue;
    const grain=x+.65*z+.19*drop;
    const joint=n(grain,z*.24,9.3)+.29*n(grain,z*.41,4.7);
    const flute=1-smooth(.015,.15,Math.abs(joint-.06));
    const breakage=n(along+.46*drop,level+.13*drop,7.7);
    const grooves=smooth(-3,relief*.31,drop)*Math.min(5.2,relief*.21)
      *(.77*joint-.44*flute+.68*breakage);
    const crest=level-.17*Math.min(w,Math.abs(across))+.18*side*w+.73*n(x,z,5)+5.1*n(x,z,16);
    const base=smooth(.41,.98,drop/Math.max(1,relief));
    // Parallel fractures cut narrow facets into the inner wall.
    const fault=grain+.13*drop+3.1*n(z,x,16);
    const seam=1-Math.abs(2*Math.abs(fault/10.3-Math.round(fault/10.3))-1);
    const blade=(.45-seam)*smooth(9,25,relief)*smooth(-1,5,drop)
      *(1-smooth(.56,.98,drop/Math.max(1,relief)))*(2.6+1.54*n(x,z,24));
    const mass=mix(crest,level,base*.74)-drop+grooves*(1-base*.92)+blade;
    const blend=clamp(.33*relief,4.7,10.1);
    const q=Math.max(0,blend-Math.abs(heights[k]-mass));
    heights[k]=Math.max(heights[k],mass)+q*q/(4*blend);
  }
}
for(const line of ridges)for(let i=1;i<line.length;i++)fold(line[i-1],line[i]);
for(let k=0;k<len;k++)if(dist[k]>=0){
  const x=x0+k%W/res,z=z0+Math.floor(k/W)/res;
  const cape=1-smooth(0,20,Math.abs(x-.21*(z-321)-441)+Math.max(0,304-z,z-365));
  const fade=smooth(1.65,13-5.8*cape+bank[k]*8+18*(1-smooth(175,213,z))*smooth(490,570,x),dist[k]);
  const ridge=mix(floor[k],heights[k],fade);
  const cut=approach(x,z)*smooth(1.6,6,dist[k]);
  // A continuous gentle descent from the valley down to the strand.
  const grade=5.45*smooth(-.6,20,dist[k])+.48*n(x,z,12)+.15*n(z,x,4);
  heights[k]=preserveCity(x,z,dist[k],mix(ridge,grade,cut));
}
