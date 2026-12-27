import * as T from 'three';
import { clamp, hash, noise, sstep } from './sculpt.mjs?v=20261226b';

const n = (x,z,s) => noise(x/s,z/s)-.5;

// Distance to the nearest solid coast in map units, also across mask edges.
export function distanceField(distances, size, width) {
  const step=width/size;
  for(const dir of [1,-1]) {
    for(let k=size+1;k<distances.length-size-1;k++){
      const i=dir===1?k:distances.length-1-k, j=i-dir*size;
      distances[i]=Math.min(distances[i], step+Math.min(distances[j],distances[i-dir]),
        step*Math.SQRT2+Math.min(distances[j-1],distances[j+1]));
    }
  }
  const bytes=new Uint8Array(distances.length);
  for(let i=0;i<bytes.length;i++)bytes[i]=Math.min(255,Math.round(distances[i]*12));
  const tex=new T.DataTexture(bytes,size,size,T.RedFormat);
  tex.minFilter=tex.magFilter=T.LinearFilter;
  tex.needsUpdate=true;
  const distance=(x,z)=>distances[clamp(Math.floor((x+width/2)/step),1,size-2)+size*clamp(Math.floor((z+width/2)/step),1,size-2)];
  return { tex,distance };
}

// Keep the study and the live map on the same relief, pigments and gravel.
export function makeSeabed({width, distance, segments, map=false}) {
  const bed=new T.Group();
  function seabed(x,z) {
    const d=distance(x,z);
    return -.32-.22*d - .009*d*d + sstep(.2,8,d)*(1.53*n(x,z,6)+.63*n(z,x,2.4)+.19*n(x,z,1));
  }
  const sand=new T.Color(0xdcbf89), reef=new T.Color(0x596a57), stone=new T.Color(0x978977);
  const pos=[], pigment=[], indices=[];
  const pitch=width/segments;
  // Share vertices between adjacent rows. Skip the opaque deep water and
  // buried inland vertices when building a full world rather than one island.
  const row=new Int32Array(segments+1).fill(-1);
  for(let j=0;j<=segments;j++) {
    const z=j*pitch-width/2;
    let left=-1, diagonal=-1;
    for(let i=0;i<=segments;i++) {
      const x=i*pitch-width/2, up=row[i], d=distance(x,z);
      let index=-1;
      if(!map || (d>0 && d<46) || (d===0 &&
         (distance(x-2*pitch,z)>0 || distance(x+2*pitch,z)>0 ||
          distance(x,z-2*pitch)>0 || distance(x,z+2*pitch)>0))) {
        const h=seabed(x,z);
        index=pos.length/3;
        pos.push(x,h,z);
        const moss=sstep(-.25,.36,n(x,z,7)+.4*n(z,x,2)+.18*n(x,z,1));
        const col=sand.clone().lerp(stone,sstep(.2,5,-h)).lerp(reef,moss*.86);
        col.multiplyScalar(.84+.27*n(x,z,1.5)+.19*n(z,x,4)+.23*n(x,z,.53));
        pigment.push(col.r,col.g,col.b);
        if(diagonal>=0 && up>=0 && left>=0) indices.push(diagonal,left,up,left,index,up);
      }
      diagonal=up;
      row[i]=left=index;
    }
  }
  const g=new T.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new T.Float32BufferAttribute(pigment,3));
  g.computeVertexNormals();
  const floor=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:1}));
  floor.receiveShadow=true;
  bed.add(floor);

  // Loose gravel follows the shelf; clusters get smaller toward their edges.
  const pebbles=[], t=new T.Object3D();
  let seed=127;
  const rand=()=>hash(seed++,831);
  const tries=map ? Math.round(width*width/16) : 1100;
  for(let k=0;k<tries;k++){
    const x=(map?width:132)*(rand()-.5),z=(map?width:114)*(rand()-.5),d=distance(x,z);
    if(d<.3 || d>18 || (d>9 && rand()<.66))continue;
    const r=.21+1.35*rand()**3;
    for(let j=0;j<7;j++){
      const a=rand()*Math.PI*2,l=j===0?0:rand()*r*3.1;
      const X=x+Math.cos(a)*l,Z=z+Math.sin(a)*l;
      const s=j===0?r:r*(.12+rand()*.45);
      const y=seabed(X,Z)-s*.08;
      // The GLBs already carry all rocks above the waterline on the map.
      if(map && y+s*.87>-.05)continue;
      t.position.set(X,y,Z);
      t.scale.set(s*(.8+rand()),s*(.34+rand()*.48),s*(.65+rand()*.44));
      t.rotation.set(rand()*.35,rand()*3,rand()*.47);
      t.updateMatrix();
      const c=new T.Color(0x8e8074).lerp(new T.Color(0xd6c19a),rand()).multiplyScalar(.38+rand()*.61);
      pebbles.push([t.matrix.clone(),c]);
    }
  }
  const stones=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),
    new T.MeshStandardMaterial({roughness:.89}),pebbles.length);
  pebbles.forEach(([m,c],i)=>{stones.setMatrixAt(i,m);stones.setColorAt(i,c)});
  return {bed,stones};
}
