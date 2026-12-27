import * as T from 'three';

// Periodic multi-scale grain. Both materials are embedded by the GLB exporter.
function finish(metal) {
  let seed=metal?381:1223;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)-.5;
  const size=512,cv=document.createElement('canvas');
  cv.width=cv.height=size;
  const ctx=cv.getContext('2d'),image=ctx.createImageData(size,size);
  const fields=[4,8,16,32,64,128].map(n=>{
    const f=Float32Array.from({length:n*n},rand);
    return (x,y)=>{
      x*=n;y*=n;
      const a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b;
      const get=(i,j)=>f[(i%n)+(j%n)*n];
      return (get(a,b)*(1-u)+get(a+1,b)*u)*(1-v)+(get(a,b+1)*(1-u)+get(a+1,b+1)*u)*v;
    };
  });
  const strokes=Float32Array.from({length:size},rand);
  for(let i=0;i<size*size;i++){
    const u=i%size,v=i>>9;
    let noise=0;
    for(const f of fields)noise+=f(u/size,v/size);
    const value=metal?244+noise*5+strokes[v]*14+rand()*11:244+noise*8+rand()*13;
    image.data.set([value+2,value,value-2,255],4*i);
  }
  ctx.putImageData(image,0,0);
  const t=new T.CanvasTexture(cv);
  t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
  return t;
}
export function materials(){
  return [['Travertine',.02,.58,finish(false)],['Gilded bronze',.79,.245,finish(true)],
    ['Patinated metal',.52,.38],['Turquoise enamel',.23,.145],['Smoked glass',.33,.18]]
    .map(([name,metalness,roughness,map])=>new T.MeshStandardMaterial({name,vertexColors:true,metalness,roughness,...(map?{map}:{})}));
}
