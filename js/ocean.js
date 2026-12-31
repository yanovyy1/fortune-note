import * as T from 'three';
import {createResin} from './resin.js?v=20261227m';
import {distanceField, makeSeabed} from './seabed.js?v=20261227f';

// Combine the three approved waterlines before measuring depth. Each mask's
// red channel reaches one on land and falls exponentially just offshore.
function shoreline(parts,width) {
  const size=Math.round(width*1.5);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.scale(size/width,size/width);
  ctx.globalCompositeOperation='lighten';
  for(const {coast,bounds} of parts) ctx.drawImage(coast,...bounds);
  const rgba=ctx.getImageData(0,0,size,size).data;
  const field=new Float32Array(size*size);
  for(let i=0;i<field.length;i++) field[i]=rgba[4*i]>230?0:1e4;
  return distanceField(field,size,width);
}

export function ocean({worldSize,sea,parts,scene,renderer,camera}) {
  const width=MAP_CONFIG.width,scale=worldSize/width;
  const mobile=innerWidth<721;
  const {tex,distance}=shoreline(parts,width);
  const {bed,stones}=makeSeabed({width,distance,segments:mobile?960:1280,map:true});
  bed.add(stones);
  bed.visible=false;
  const root=new T.Group();
  root.position.y=sea;
  root.scale.setScalar(scale);
  root.add(bed);
  scene.add(root);
  const segments=mobile?272:400;
  const plane=new T.PlaneGeometry(width*1.6,width*1.6,segments,segments).rotateX(-Math.PI/2);
  // The detailed waterline texture covers only the first 21 map units.
  // Bake the broad falloff onto the existing grid while full distances exist.
  const positions=plane.attributes.position;
  const shelf=new Uint8Array(positions.count);
  for(let i=0;i<shelf.length;i++) {
    const x=positions.getX(i), z=positions.getZ(i);
    const d=(4*distance(x,z)+distance(x-24,z)+distance(x+24,z)
      +distance(x,z-24)+distance(x,z+24))/8;
    shelf[i]=Math.round(255*Math.exp(-d/87));
  }
  plane.setAttribute('shelf',new T.BufferAttribute(shelf,1,true));
  const resin=createResin({
    renderer,scene,camera,root,scale,plane,sea,map:true,shore:{bed,tex,width},
    resolution:Math.min(renderer.capabilities.maxTextureSize,mobile?1920:2560),
  });
  function setDarkGrade(enabled) {
    // Keep submerged sand and pebbles in the same palette as the dry shore.
    bed.traverse(child=>{
      if(child.isMesh) child.material.color.setHex(enabled?0xb5c1f0:0xffffff);
    });
    // Rebuild both the seabed and the reflected coast on the next capture.
    renderer.shadowMap.needsUpdate=true;
  }
  return {...resin,setDarkGrade};
}
