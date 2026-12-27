import * as T from 'three';
import { createResin } from 'resin-core';

export function makeResin(options) {
  const plane=new T.PlaneGeometry(200,200,384,384).rotateX(-Math.PI/2);
  // Extend the distant perimeter, retaining fine tessellation near the shore.
  const a=plane.attributes.position;
  function extend(u) {return u+Math.sign(u)*Math.max(0,Math.abs(u)-80)**2*7;}
  for(let i=0;i<a.count;i++){a.setX(i,extend(a.getX(i)));a.setZ(i,extend(a.getZ(i)))}
  return createResin({...options, plane});
}
