import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { ROOT, loadConfig } from '../map-source.mjs';
import { noise, sstep as smooth, clamp } from '../../js/sculpt.mjs';

export const config = await loadConfig();
const meta = JSON.parse(await fs.readFile(path.join(ROOT, config.heightmapMeta)));
export const scale = meta.worldSize / config.width;
export const sea = config.seaLevel * config.heightScale;
export const mix = (a,b,t) => a+(b-a)*t;
export const spot = (x,z,cx,cz,w,d) => Math.hypot((x-cx)/w,(z-cz)/d);
export const n = (x,z,s) => noise(x/s,z/s)-.5;


export async function coastline({x0,z0,width,depth,exclude,fill}){
  const res = 4, W = width*res, H = depth*res;
  const svg = await fs.readFile(path.join(ROOT,config.src));
  const mask = await sharp(svg,{density:72*res}).extract({
    left:x0*res,top:z0*res,width:W,height:H
  }).ensureAlpha().extractChannel(3).raw().toBuffer();
  const field = new Float32Array(W*H);
  for(let i=0;i<mask.length;i++){
    const x = x0+i%W/res, z = z0+Math.floor(i/W)/res;
    if(exclude(x,z)) mask[i]=0;
    else if(fill?.(x,z)) mask[i]=255;
  }
  // Internal colour paths in the SVG also have antialiased edges.
  // Only pixels connected to open water form the coastline.
  const ocean = new Uint8Array(mask.length), queue = new Int32Array(mask.length);
  ocean[0]=1;
  let end=1;
  for(let k=0;k<end;k++){
    const i=queue[k];
    for(const j of [i-1,i+1,i-W,i+W]){
      if(mask[j]<128 && !ocean[j]) { ocean[j]=1; queue[end++]=j; }
    }
  }
  for(let i=0;i<mask.length;i++){
    mask[i]=ocean[i]?0:255;
    field[i]=1e4;
  }
  for (const dir of [1,-1]) {
    for(let k=W+1;k<field.length-W-1;k++){
      const i=dir===1?k:field.length-1-k;
      const j=i-dir*W, l=i-dir;
      field[i]=Math.min(field[i],(mask[i]>=128)!==(mask[j]>=128) ||
        (mask[i]>=128)!==(mask[l]>=128) ? .5 : 1e4,
        1+Math.min(field[j],field[l]), Math.SQRT2+Math.min(field[j-1],field[j+1]));
    }
  }
  for(let i=0;i<mask.length;i++) field[i]*=(mask[i]>=128?1:-1)/res;

  function shore(x,z){
    const u=clamp((x-x0)*res-.5,0,W-1.01),v=clamp((z-z0)*res-.5,0,H-1.01);
    const a=u|0,b=v|0,i=a+b*W;
    return mix(mix(field[i],field[i+1],u-a),mix(field[i+W],field[i+W+1],u-a),v-b);
  }
  return shore;
}
