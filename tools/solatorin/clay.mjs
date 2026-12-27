import sharp from 'sharp';
import { hash, noise, sstep as smooth, clamp } from '../../js/sculpt.mjs';
import {mix,n} from './coast.mjs';

const blend=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
const tint=(a,k)=>a.map(v=>v*k);
const byte=x=>clamp(Math.round(x),0,255);
export async function paint(w,h,fn,quality=88){
  const rgb=Buffer.alloc(w*h*3);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const c=fn((i+.5)/w,(j+.5)/h,i,j);
    const k=(i+j*w)*3;
    rgb[k]=byte(c[0]); rgb[k+1]=byte(c[1]); rgb[k+2]=byte(c[2]);
  }
  return sharp(rgb,{raw:{width:w,height:h,channels:3}})
    .jpeg({quality,chromaSubsampling:'4:4:4'}).toBuffer();
}

// Layer long palette knife marks over broad washes and short broken strokes.
function drag(x,z){
  const a=x*.86-z*.51,b=z*.86+x*.51;
  const f=b+3.7*n(a,b,13)+.6*n(a,b,2);
  return .49*n(a,f*3,11)+.34*n(a,f*5,5)+.28*n(a,f*4,2)+.18*n(x,z,.62);
}
function rock(u,v,i,j){
  const x=u*89,z=v*89, g=hash(i,j)-.5;
  const coarse=drag(x,z), fine=drag(-x*4,z*4), pores=noise(x*6,z*6);
  const y=222+coarse*43+fine*35+g*33-40*smooth(.85,.96,pores);
  return [y+2+fine*9,y,y+coarse*15];
}
// Periodic clay tooth: raked striations with rounded indentations.
function relief(){
  const size=512, r=new Float32Array(size*size);
  const get=(i,j)=>r[(i&511)+(j&511)*512];
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const a=i/size,b=j/size;
    const f=(x,z)=>{
      const u=x-.5*z,v=z+.5*x+8*n(x,z,59);
      const mark=n(u,v*3.1,14)+.13*n(x,z,3);
      const rake=smooth(.08,.14,mark)*smooth(-.2,.26,n(x,z,31));
      const groove=(1-smooth(.02,.07,Math.abs(mark)))*smooth(.02,.3,n(z,x,45));
      return drag(x/5,z/5)+.35*n(x,z,3)+.21*n(x,z,1.36)+.34*rake-.19*groove;
    };
    r[i+j*size]=mix(mix(f(i,j),f(i-size,j),a),mix(f(i,j-size),f(i-size,j-size),a),b)
      +.27*(hash(i,j)-.5)-.8*smooth(.964,.999,hash(i>>1,j>>1));
  }
  return paint(size,size,(_u,_v,i,j)=>{
    const dx=get(i-1,j)-get(i+1,j),dy=get(i,j-1)-get(i,j+1);
    const k=127/Math.hypot(dx,dy,1);
    return [128+k*dx,128+k*dy,128+k];
  },92);
}
export {blend,tint,drag,rock,relief};
