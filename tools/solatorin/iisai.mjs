import {Vector3} from 'three';
import {locations,n,mix,shore} from './geography.mjs';
import {hash,sstep as smooth} from '../../js/sculpt.mjs';
import {sample,heights} from './relief.mjs';

export const lake=locations.find(p=>p.id==='lake-iisai');
export const water=[];

// Offsets from the existing anchor. Each deck has its own horizontal
// waterline. Overlapping lobes form one scalloped pool on that deck.
const decks=[
  [11.15, [[-1.6,.2,6.6,4.7,-.34],[3.5,-1.7,4.65,3.54,.21],[2.5,1.35,3.9,2.1,-.38]]],
  [10.22, [[-2.9,-7.3,4.3,2.35,-.3],[1.2,-8.25,3,1.62,.12]]],
  [9.56, [[-11.65,1.5,2.57,3.9,.46],[-10.6,-1.18,2.36,2.1,0]]],
  [9.69, [[-5.8,6.91,4.17,1.75,-.08],[-2.2,6.28,2.53,1.32,-.34]]],
  [9.73, [[7.93,3.76,3.81,2.09,-.54],[3.13,5.75,3.04,1.49,-.23]]],
  [9.52, [[10.55,-4.58,2.05,3.3,-.56],[7.81,-7.04,2.15,1.64,.32]]],
  [8.52, [[5.12,9.33,4.81,1.57,-.29],[10.23,7.44,2.73,1.39,-.61]]],
  [8.26, [[14.32,.82,1.93,3.51,.27],[12.88,4.16,1.62,1.54,0]]],
  [8.25, [[4.84,-11.05,3.24,1.54,.37],[8.65,-10.65,1.76,1.18,.11]]],
  [7.28, [[14.64,-6.76,2.85,1.26,.62],[16.91,-4.42,1.6,1.15,.88]]],
  [7.05, [[16.21,6.62,3.04,1.3,-.77],[18.13,3.13,1.06,2.16,.33]]],
  [7.19, [[11.7,10.33,2.15,1.11,-.32]]]
].map(([level,forms])=>({level,forms:forms.map(([u,v,a,b,angle])=>
  ({u,v,a,b,cs:Math.cos(angle),sn:Math.sin(angle)}))}));

export function spring(x,z){
  const u=x-lake.x,v=z-lake.y;
  if(u < -23||u>28||Math.abs(v)>22)return null;
  const X=u+1.24*n(x,z,3.6)+.46*n(z,x,1.39)+.13*n(x,z,.55);
  const Z=v+.96*n(z,x,3.4)+.48*n(x,z,1.42)+.14*n(z,x,.52);
  let nearest=100,next=100,level=0,shelf=-100;
  const stria=.19*n(x,z,.91)+.4*n(z,x,2.2);
  for(const deck of decks){
    let d=100;
    for(const {u,v,a,b,cs,sn} of deck.forms){
      const dx=X-u,dz=Z-v;
      const p=dx*cs+dz*sn,q=dz*cs-dx*sn;
      const radius=Math.sqrt((p/a)**2+(q/b)**2);
      const edge=(radius-1)*Math.min(a,b);
      const k=Math.max(0,.55-Math.abs(edge-d));
      d=Math.min(d,edge)-k*k/2.2;
    }
    if(d<nearest){next=nearest;nearest=d;level=deck.level}
    else next=Math.min(next,d);
    // Rounded calcite lip, fluted outer wall, then a smaller mineral ledge.
    const s=d+stria*smooth(0,1.8,d);
    const y=deck.level+.28+.059*n(x,z,.73)+.087*n(x,z,2.3)
      -1.26*smooth(.42,1.14,s)-.56*smooth(1.37,1.93,s)-.96*Math.max(0,s-2.06);
    shelf=Math.max(shelf,y);
  }
  // Leave a continuous thin mineral divide between touching pools.
  const d=nearest<.57?Math.max(nearest,(nearest-next+1.02)*.57):nearest;
  return nearest<6 ? {d,level,shelf} : null;
}
export function sculptSpring(p){
  const f=spring(p.x,p.z);
  if(!f)return;
  const {d,level,shelf}=f;
  const bank=Math.max(p.y,shelf,level+.26-1.6*Math.max(0,d-.41));
  const bed=level-.15-.62*smooth(.03,1.26,-d);
  p.y=mix(p.y,mix(bed,bank,smooth(-.21,.28,d)),1-smooth(3,5.8,d));
  if(d<.2 && p.y<level+.05)p.pool=level;
}
export function sampleSpring(pts){
  // Denser samples only around the carbonate rims. Change the elevation
  // after terrain refinement so the original ridges remain untouched.
  const pitch=.255;
  for(let i=-74;i<=92;i++)for(let j=-64;j<=62;j++){
    const x=lake.x+(i+.49*hash(i,j))*pitch,z=lake.y+(j+.49*hash(j,i))*pitch;
    const f=spring(x,z);
    if(!f||f.d>4.2)continue;
    if((f.d>1.3||f.d<-.61)&&(i%2||j%2))continue;
    if((f.d>2.5||f.d< -1.32)&&(i%4||j%4))continue;
    const p=new Vector3(x,sample(heights,x,z),z);
    p.d=shore(x,z);
    pts.push(p);
  }
}

// Clip horizontal surfaces to the actual basin triangles. Let the skirts
// extend just inside the walls so quantization cannot open a visible seam.
export function fillPool(tri){
  const level=tri.find(p=>p.pool)?.pool;
  if(!level)return;
  const poly=[];
  for(let i=0;i<3;i++){
    const a=tri[i],b=tri[(i+1)%3];
    const da=a.y-level-.034,db=b.y-level-.034;
    if(da<=0)poly.push(a.clone());
    if((da<0)!==(db<0))poly.push(a.clone().lerp(b,da/(da-db)));
  }
  for(const p of poly)p.y=level;
  for(let i=2;i<poly.length;i++)water.push([poly[0],poly[i-1],poly[i]]);
}

export function travertine(color,x,z){
  const f=spring(x,z);
  if(!f)return color;
  const {d,level}=f;
  const wash=n(x,z,1.3)+.55*n(z,x,.46);
  const deposit=1-smooth(1.46,3.94,d+.55*wash+.72*n(z,x,2.64));
  const crust=1-smooth(.26,.65,Math.abs(d));
  const band=Math.sin(9*d+2*wash);
  const salt=level<8.8?11:0;
  const k=wash*17+crust*14+band*4+salt;
  return color.map((v,j)=>mix(v,[237,232,215][j]+k,deposit));
}

export function turquoise(u,v,i,j){
  const x=lake.x+(u-.5)*48,z=lake.y+(v-.5)*48;
  const f=spring(x,z);
  if(!f)return [190,222,210];
  const depth=-f.d,heat=smooth(7,11.15,f.level);
  const flow=n(x+.18*z,z*1.6,1.8)+.4*n(x,z,.53);
  const shoal=1-smooth(-.16,1.13,depth+.25*flow);
  const deep=smooth(.2,3.75,depth+.46*flow);
  const light=8*Math.sin(depth*8+flow*2)*shoal+18*flow+5*(hash(i,j)-.5);
  const aqua=[105-63*heat-34*deep,182+4*heat-63*deep,176+4*heat-32*deep];
  return aqua.map((c,k)=>mix(c,[189,230,213][k],shoal*.89)+light);
}
