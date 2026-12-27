import * as T from 'three';
import { noise, sstep } from 'sculpt';
import { distanceField, makeSeabed } from 'seabed';

const centerX = 472, centerZ = 798;
const n = (x,z,s) => noise(x/s,z/s) - .5;

// Copy the triangles of a single headland. Lower its inland boundary in the
// study only, leaving the original sea-facing cliffs and beaches in place.
function headland(source) {
  const geo = source.geometry, pos = geo.getAttribute('position');
  const indices = [], vertices = [], ids = new Map(), p = new T.Vector3();
  function vertex(i) {
    if (ids.has(i)) return ids.get(i);
    p.fromBufferAttribute(pos,i).applyMatrix4(source.matrixWorld);
    const x = p.x*128 + 640-centerX, z = p.z*128 + 640-centerZ;
    const r = Math.hypot((x+.22*z)/46, z/32) + .16*n(x,z,12) + .09*n(z,x,6);
    let y = (p.y+.05)*128;
    const stone = source.material.name === 'Skerries';
    if (y<0) y *= stone ? 3.8 : 1.65;
    const cut = sstep(.73,1.14,r);
    if (!stone) {
      // A low spine on the inland side, using the existing clay pigments.
      y += (3.4+3.1*n(x,z,10)) * Math.exp(-((x-6)**2/420+(z+8)**2/86));
    }
    y = T.MathUtils.lerp(y, -6, cut);
    ids.set(i, vertices.length);
    vertices.push({ x,y,z,i,cut });
    return vertices.length-1;
  }
  for (let j=0; j<geo.index.count; j+=3) {
    const a=geo.index.getX(j);
    p.fromBufferAttribute(pos,a).applyMatrix4(source.matrixWorld);
    if (Math.abs(p.x*128+640-centerX)>65 || Math.abs(p.z*128+640-centerZ)>56) continue;
    const tri = [vertex(a),vertex(geo.index.getX(j+1)),vertex(geo.index.getX(j+2))];
    if (tri.some(id=>vertices[id].y>-5)) indices.push(...tri);
  }
  if (!indices.length) return;
  const g = new T.BufferGeometry();
  g.setIndex(indices);
  const attr = (name,values,size) => g.setAttribute(name,new T.Float32BufferAttribute(values,size));
  attr('position',vertices.flatMap(v=>[v.x,v.y,v.z]),3);
  for (const key of ['uv','uv1','color']) {
    const a=geo.getAttribute(key);
    if (!a) continue;
    attr(key, vertices.flatMap(({i,y,cut})=>{
      if (key !== 'color') return [a.getX(i),a.getY(i)];
      const wet = .66 + .34*sstep(-.4,.8,y);
      const shade = wet * (1-.28*cut);
      return [a.getX(i)*shade,a.getY(i)*shade,a.getZ(i)*shade];
    }),key==='color'?3:2);
  }
  g.computeVertexNormals();
  // Retain the facets and smoothing groups from the unmodified GLB.
  const norm = geo.getAttribute('normal'), normal = new T.Vector3();
  const matrix = new T.Matrix3().getNormalMatrix(source.matrixWorld);
  vertices.forEach(({i,cut},j)=>{
    normal.fromBufferAttribute(norm,i).applyNormalMatrix(matrix);
    if (cut<.01) g.attributes.normal.setXYZ(j,normal.x,normal.y,normal.z);
  });
  const mat = source.material;
  mat.side = mat.shadowSide = T.DoubleSide;
  mat.map.anisotropy = 8;
  return new T.Mesh(g,mat);
}

const width=180, size=640, step=width/size;
// Rasterize the waterline from this example's actual meshes, including rocks.
function shoreline(meshes) {
  const distances = new Float32Array(size*size).fill(1e4);
  function point(attr,i) {
    return {x:(attr.getX(i)+width/2)/step-.5, z:(attr.getZ(i)+width/2)/step-.5,y:attr.getY(i)};
  }
  for(const {geometry:g} of meshes) {
    const pos=g.attributes.position;
    for(let i=0;i<g.index.count;i+=3) {
      const [a,b,c]=[0,1,2].map(j=>point(pos,g.index.getX(i+j)));
      const bx=b.x-a.x,bz=b.z-a.z,cx=c.x-a.x,cz=c.z-a.z;
      const area=bx*cz-bz*cx;
      if(Math.abs(area)<1e-6)continue;
      for(let z=Math.ceil(Math.min(a.z,b.z,c.z));z<=Math.max(a.z,b.z,c.z);z++){
        for(let x=Math.ceil(Math.min(a.x,b.x,c.x));x<=Math.max(a.x,b.x,c.x);x++){
          const u=((x-a.x)*cz-(z-a.z)*cx)/area;
          const v=((z-a.z)*bx-(x-a.x)*bz)/area;
          if(u>=0 && v>=0 && u+v<=1 && a.y*(1-u-v)+b.y*u+c.y*v>=0)
            distances[x+size*z]=0;
        }
      }
    }
  }
  return distanceField(distances,size,width);
}

export function makeShore(model) {
  model.updateMatrixWorld(true);
  const coast=[];
  model.traverse(o=>{
    if(!o.isMesh) return;
    const mesh=headland(o);
    if(mesh) coast.push(mesh);
  });
  const {tex,distance}=shoreline(coast);
  const {bed,stones}=makeSeabed({width,distance,segments:310});
  coast.push(stones);
  for(const mesh of coast) mesh.castShadow=mesh.receiveShadow=true;
  return {coast,bed,tex,width};
}
