import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Vector3, Triangle } from 'three';
import { ROOT } from '../map-source.mjs';
import { sstep as smooth, noise } from '../../js/sculpt.mjs';
import {paint} from './clay.mjs';

export async function build({slug,name,title,geography,geometry,textures,views,light,lake,mineralMap}){
  const {x0,z0,width,depth,scale,sea,config,locations,shore}=geography;
  const out=path.join(ROOT,'preview',slug);
  await fs.mkdir(out,{recursive:true});
  const temp=await fs.mkdtemp(path.join(tmpdir(),slug+'-'));

  const W=width*2,H=depth*2,heights=new Float32Array(W*H);
  const grid=(x,z)=>Math.floor((x-x0)*2)+Math.floor((z-z0)*2)*W;
  for(const faces of geometry)for(const [a,b,c] of faces){
    const area=(b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z);
    if(Math.abs(area)<1e-6)continue;
    const maxX=Math.max(a.x,b.x,c.x),maxZ=Math.max(a.z,b.z,c.z);
    for(let z=Math.floor(Math.min(a.z,b.z,c.z)*2)/2+.25;z<=maxZ;z+=.5){
      for(let x=Math.floor(Math.min(a.x,b.x,c.x)*2)/2+.25;x<=maxX;x+=.5){
        const u=((x-a.x)*(c.z-a.z)-(z-a.z)*(c.x-a.x))/area;
        const v=((z-a.z)*(b.x-a.x)-(x-a.x)*(b.z-a.z))/area;
        if(u<0||v<0||u+v>1)continue;
        const i=grid(x,z);
        heights[i]=Math.max(heights[i],a.y*(1-u-v)+b.y*u+c.y*v);
      }
    }
  }
  // Horizon occlusion is baked into the vertex pigment. Direct light and
  // cast shadows stay independent and can be changed in the viewer.
  function occlusion(p,N){
    let sum=0;
    for(let i=0;i<16;i++){
      const a=2*Math.PI*i/16,dx=Math.sin(a),dz=Math.cos(a);
      const k=dx*N.x+dz*N.z;
      if(k<-.52)continue;
      let horizon=0;
      for(const s of [.95,1.8,3,5,8,13,21,34,52]){
        const h=heights[grid(p.x+dx*s,p.z+dz*s)]-p.y-.48;
        if(h>0)horizon=Math.max(horizon,(h/Math.hypot(s,h))*(1-s/76));
      }
      sum+=horizon*(Math.max(0,N.y)+Math.max(0,k)*1.6);
    }
    return Math.max(.22,1-sum*.092);
  }

  const model={asset:{version:'2.0',generator:'Fortune Note / '+name},scene:0,
    scenes:[{nodes:[0]}],nodes:[{name:name,mesh:0}],meshes:[{primitives:[]}],
    materials:[],textures:[],images:[],accessors:[],bufferViews:[],buffers:[]};
  let offset=0;
  const chunks=[];
  function view(bytes){
    const data=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const index=model.bufferViews.push({buffer:0,byteLength:data.length,byteOffset:offset})-1;
    const pad=Buffer.alloc((4-data.length%4)%4);
    chunks.push(data,pad);offset+=data.length+pad.length;
    return index;
  }
  function attribute(values,size){
    const array=size===1?new Uint32Array(values):new Float32Array(values);
    const a={bufferView:view(array),componentType:size===1?5125:5126,
      count:array.length/size,type:['','SCALAR','VEC2','VEC3'][size]};
    if(size===3){
      a.min=[Infinity,Infinity,Infinity];a.max=[-Infinity,-Infinity,-Infinity];
      array.forEach((v,i)=>{a.min[i%3]=Math.min(a.min[i%3],v);a.max[i%3]=Math.max(a.max[i%3],v)});
    }
    return model.accessors.push(a)-1;
  }
  for(const [id,faces] of geometry.entries()){
    const pos=[],norm=[],uv=[],detail=[],rgb=[],idx=[];
    for(const tri of faces){
      const normal=Triangle.getNormal(...tri,new Vector3());
      for(const p of tri){
        p.groups??=[];
        let g=p.groups.find(g=>g.id===id && g.axis.dot(normal)>(id===0?.913:.952));
        if(!g){
          g={axis:normal,sum:new Vector3(),id};
          p.groups.push(g);
        }
        g.sum.add(normal);
        tri.groups??=[];
        tri.groups.push(g);
      }
    }
    for(const tri of faces)tri.forEach((p,i)=>{
      const g=tri.groups[i];
      if(g.vertex!==undefined){idx.push(g.vertex);return;}
      g.vertex=pos.length/3;idx.push(g.vertex);
      const N=g.sum.normalize(),x=p.x,y=p.y,z=p.z;
      pos.push((x-config.width/2)*scale,sea+y*scale,(z-config.height/2)*scale);
      norm.push(N.x,N.y,N.z);
      const ao=p.obsidian ? .97 : occlusion(p,N);
      let col;
      if(id===0){
        // Keep the painted surface attached when a crest folds over itself.
        const source=p.paintPosition??p;
        uv.push((source.x-x0)/width,(source.z-z0)/depth);
        detail.push((x+.19*z+.32*y)/64,(z-.19*x-.63*y)/64);
        const f=1-.27*(1-p.sand)*(1-Math.max(0,N.y));
        col=[f*p.tint,f*p.tint,f*p.tint];
      }else if(p.obsidian){
        uv.push((x+.38*z)/16,(z-.87*y)/16);
        const shine=p.obsidian*(.74+.28*Math.max(0,N.y)-.19*N.x)*smooth(1.7,5.3,y);
        col=[.39*shine,.49*shine,.64*shine];
      }else if(id===2){
        uv.push(.5+(x-lake.x)/48,.5+(z-lake.y)/48);
        col=[1,1,1];
      }else{
        uv.push((x+.41*y+.15*z)/65,(z-.76*y-.12*x)/65);
        const warm=noise(x/20,z/17);
        const k=p.tint*(.73+.49*Math.max(0,N.y));
        col=[(.35+.105*warm)*k,(.324+.067*warm)*k,(.345+.014*warm)*k];
      }
      rgb.push(...col.map((c,j)=>Math.min(1,c*ao**(id===2 ? .35 : 1.38-.12*j))));
    });
    const mat={name:[name,'Skerries','Iisai'][id],
      pbrMetallicRoughness:{baseColorTexture:{index:id===2?3:id},metallicFactor:0,roughnessFactor:id===2 ? .5 : .94}};
    mat.normalTexture={index:2,scale:id===2 ? .024 : .78,texCoord:id===0?1:0};
    if(id===0&&mineralMap){
      const pbr=mat.pbrMetallicRoughness;
      pbr.metallicFactor=pbr.roughnessFactor=1;
      pbr.metallicRoughnessTexture={index:mineralMap};
    }
    model.materials.push(mat);
    model.meshes[0].primitives.push({material:id,indices:attribute(idx,1),
      attributes:{POSITION:attribute(pos,3),NORMAL:attribute(norm,3),
        COLOR_0:attribute(rgb,3),TEXCOORD_0:attribute(uv,2),...(id===0?{TEXCOORD_1:attribute(detail,2)}:{})}});
  }
  for(const bytes of await textures()){
    model.textures.push({source:model.images.length});
    model.images.push({mimeType:'image/jpeg',bufferView:view(bytes)});
  }
  model.buffers.push({byteLength:offset,uri:'map.bin'});
  await fs.writeFile(path.join(temp,'map.bin'),Buffer.concat(chunks));
  await fs.writeFile(path.join(temp,'map.gltf'),JSON.stringify(model));
  const output=path.join(out,slug+'.glb');
  execFileSync(path.join(import.meta.dirname,'node_modules/.bin/gltfpack'),
    ['-i',path.join(temp,'map.gltf'),'-o',output,'-c','-ce','ext','-vp','16','-vt','16','-km','-v'],{stdio:'inherit'});
  await fs.rm(temp,{recursive:true});
  const coast=await paint(width*1.5,depth*1.5,(u,v)=>{
    const x=x0+u*width,z=z0+v*depth,d=shore(x,z);
    const shadow=255*Math.exp(-Math.max(0,-d)/2.3);
    const shoal=255*smooth(-23,0,d+1.6*(noise(x*.17,z*.23)-.5))*smooth(0,12,Math.min(u*width,(1-u)*width));
    return [shadow,shoal,255*smooth(-1.6,0,d)];
  },94);
  const data={slug,title,views,light,locations:locations.map(({id,x,y,name})=>({id,x,y,name})),x0,z0,width,depth,
    origin:config.width/2,sea,scale,coast:coast.toString('base64'),
    glb:(await fs.readFile(output)).toString('base64')};
  const three=path.join(import.meta.dirname,'node_modules/three');
  const imports={};
  for(const [key,file] of Object.entries({three:'build/three.module.min.js',
    orbit:'examples/jsm/controls/OrbitControls.js',gltf:'examples/jsm/loaders/GLTFLoader.js',
    geometry:'examples/jsm/utils/BufferGeometryUtils.js',meshopt:'examples/jsm/libs/meshopt_decoder.module.js'})){
    const src=(await fs.readFile(path.join(three,file),'utf8')).replace("'../utils/BufferGeometryUtils.js'","'geometry'");
    imports[key]='data:text/javascript;base64,'+Buffer.from(src).toString('base64');
  }
  const read=file=>fs.readFile(path.join(import.meta.dirname,file),'utf8');
  const viewer=(await Promise.all(['areas.js','review.js','viewer.js'].map(read))).join('\n');
  const license=await fs.readFile(path.join(three,"LICENSE"),"utf8");
  const buttons=Object.entries(views).map(([id,[label]])=>
    '<button data-view="'+id+'"'+(id==='main'?' aria-pressed="true"':'')+'>'+label+'</button>').join('\n');
  const page=(await read('preview.html')).replaceAll('/*TITLE*/',title).replace('/*BUTTONS*/',buttons).replace('/*IMPORTS*/',()=>JSON.stringify({imports}))
    .replace('/*REVIEW_CSS*/',await read('review.css'))
    .replace('/*DATA*/',()=>JSON.stringify(data)).replace('/*VIEWER*/',()=>viewer)
    .replace('/*LICENSE*/',()=>license);
  await fs.writeFile(path.join(out,'index.html'),page);
}
