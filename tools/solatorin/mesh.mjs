import Delaunator from 'delaunator';
import { Vector3 } from 'three';
import { hash } from '../../js/sculpt.mjs';

export function mesh({shore,beach,stoneScale,n,land,preserveCity,x0,z0,width,depth},
  {heights,sample,res,W}, detail, tolerance=.31, outcrops=[]){
  const terrain=[], stone=[];
  const point=(x,y,z)=>new Vector3(x,y,z);
  const face=(list,a,b,c)=>list.push([a,b,c]);
  const quad=(list,a,b,c,d)=>{face(list,a,b,c);face(list,c,d,a)};
  let seed=13545;
  const random=()=>hash(seed++,143);
  function pebble(x,z,r,a,h){
    const k=5+(random()*3|0), tone=.62+random()*.46, foot=[],rim=[];
    const cosa=Math.cos(a),sina=Math.sin(a);
    for(let i=0;i<k;i++){
      const t=i*2*Math.PI/k, l=.74+random()*.39, u=r*l*Math.cos(t),v=.66*r*l*Math.sin(t);
      const dx=u*cosa-v*sina,dz=u*sina+v*cosa;
      const m=.34+random()*.43;
      foot.push(point(x+dx*1.2,-1,z+dz*1.2));
      rim.push(point(x+dx*m+.14*r,h*(.65+.35*random()),z+dz*m));
      foot[i].tint=.46*tone;rim[i].tint=tone;
    }
    const top=point(x+.12*r,h,z);
    top.tint=tone*1.15;
    for(let i=0;i<k;i++){
      const j=(i+1)%k;
      quad(stone,foot[i],rim[i],rim[j],foot[j]);
      face(stone,rim[i],top,rim[j]);
    }
  }

  // Allocate vertices to ridges, corners and escarpments by measuring the
  // error of each triangle against the dense sculpture. Keep shore samples
  // independent of this refinement so the SVG silhouette remains stable.
  const pts=[];
  for(const [pitch,min,max] of [[.68,-1.7,2.4],[1.5,2.4,8],[3.75,8,1e3]]){
    for(let j=0;j<depth/pitch;j++)for(let i=0;i<width/pitch;i++){
      const x=x0+(i+.67*hash(i,j))*pitch,z=z0+(j+.67*hash(j,i+54))*pitch;
      const d=shore(x,z);
      if(d<min||d>=max)continue;
      // Match the wet and dry slopes at zero instead of interpolating
      // through the bevel from the coarser inland height field.
      let y=sample(heights,x,z);
      if(d<1.6){
        const sand=beach(x,z);
        y=d<=0?d*(1.9-1.74*sand):preserveCity(x,z,d,land(x,z,d,sand));
      }
      const p=point(x,y,z);
      p.d=d;pts.push(p);
    }
  }
  function refine(a,b,c,more){
    if(Math.min(a.d,b.d,c.d)<1.9)return;
    const ax=a.x,az=a.z,bx=b.x-ax,bz=b.z-az,cx=c.x-ax,cz=c.z-az;
    const area=bx*cz-bz*cx;
    if(Math.abs(area)<1.15)return;
    const maxX=Math.max(ax,b.x,c.x),maxZ=Math.max(az,b.z,c.z);
    const xStart=Math.ceil(Math.min(ax,b.x,c.x)*res)/res;
    let best=tolerance,extra;
    for(let z=Math.ceil(Math.min(az,b.z,c.z)*res)/res;z<=maxZ;z+=1/res){
      for(let x=xStart;x<=maxX;x+=1/res){
        const u=((x-ax)*cz-(z-az)*cx)/area,v=((z-az)*bx-(x-ax)*bz)/area;
        if(u<.015||v<.015||u+v>.985)continue;
        const h=heights[((x-x0)+(z-z0)*W)*res];
        const error=Math.abs(h-(a.y+u*(b.y-a.y)+v*(c.y-a.y)));
        if(error<=best)continue;
        best=error;extra=point(x,h,z);
      }
    }
    if(extra){extra.d=shore(extra.x,extra.z);more.push(extra)}
  }
  for(let pass=0;pass<=5;pass++){
    if(pass===5)detail?.(pts);
    const {triangles:t}=Delaunator.from(pts,p=>p.x,p=>p.z),more=[];
    for(let i=0;i<t.length;i+=3){
      const a=pts[t[i]],b=pts[t[i+1]],c=pts[t[i+2]];
      if(Math.max(a.d,b.d,c.d)<-.48)continue;
      if(Math.min(a.d,b.d,c.d)<0 && Math.max(a.distanceToSquared(b),b.distanceToSquared(c),c.distanceToSquared(a))>100)continue;
      if(pass<5)refine(a,b,c,more);
      else face(terrain,a,b,c);
    }
    pts.push(...more);
  }



  // Low, fractured shore beds in groups. The outer stones are smaller
  // and rotate along the same joint as the headland they broke away from.
  const groups=[];
  for(const p of pts){
    p.sand=beach(p.x,p.z);
    p.tint=1+.09*n(p.x,p.z,11);
    if(Math.abs(p.d)>.36||p.sand>.38)continue;
    const r=2.6+hash(p.z,p.x)**1.5*4.9;
    const part=n(p.z,p.x,28);
    if(hash(p.x*129,p.z*146)>.048+.085*part)continue;
    const spacing=r*(stoneScale?.(p.x,p.z)??1)+3;
    if(groups.some(q=>(q.x-p.x)**2+(q.z-p.z)**2<spacing**2))continue;
    groups.push(p);
    const a=Math.atan2(shore(p.x+2,p.z)-shore(p.x-2,p.z),shore(p.x,p.z-2)-shore(p.x,p.z+2));
    for(let i=0;i<4;i++){
      const u=(i-1)*r*.99,v=r*(hash(p.x+i,p.z)*.72+(i===3?-1.35:-.55));
      const x=p.x+u*Math.cos(a)+v*Math.sin(a),z=p.z+u*Math.sin(a)-v*Math.cos(a);
      const size=i===1?r:r*(.29+.48*hash(i,p.x))*(i===3?.67:1);
      const h=Math.max(0,sample(heights,x,z))*.75+size*(.31+.3*hash(p.x,p.z+i));
      const scale=stoneScale?.(x,z)??1;
      pebble(x,z,size*scale,a+.35*(random()-.5),h*scale);
    }
  }
  for(const block of outcrops)pebble(...block);
  console.log('Triangles',terrain.length,stone.length);
  return {terrain,stone};
}
