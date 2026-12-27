import {ShapeUtils,Vector2,Vector3} from 'three';
import {temple} from './south.mjs';

// Only the broken crown of the sanctuary is modelled. Its lower walls
// descend into the rock at the bottom of the shaft.
export const ruins=[];
const theta=.17,cs=Math.cos(theta),sn=Math.sin(theta);
function vertex(x,y,z,tint){
  const v=new Vector3(temple.x+x*cs+z*sn,y,temple.y+z*cs-x*sn);
  v.obsidian=tint;
  return v;
}
function wall(profile,near,far,tone){
  const poly=profile.map(([x,y])=>new Vector2(x,y));
  if(ShapeUtils.isClockWise(poly))poly.reverse();
  const front=poly.map(({x,y})=>vertex(x,y,near,tone));
  const back=poly.map(({x,y})=>vertex(x,y,far,tone));
  for(const [a,b,c] of ShapeUtils.triangulateShape(poly,[])){
    ruins.push([front[a],front[b],front[c]],[back[c],back[b],back[a]]);
  }
  for(let i=0;i<poly.length;i++){
    const j=(i+1)%poly.length;
    ruins.push([front[i],back[i],back[j]],[front[i],back[j],front[j]]);
  }
}
function block(x,y,z,w,h,d,tone){
  const a=x-w/2,b=x+w/2;
  wall([[a,y],[b,y],[b,y+h],[a,y+h]],z+d/2,z-d/2,tone);
}
function lancet(x,y,z,w,h){
  wall([[x-w,y],[x+w,y],[x+w,y+h*.76],[x,y+h],[x-w,y+h*.76]],z+.048,z-.025,.022);
}
function turret(x,z,w,h,top){
  block(x,.18,z,w,2.52,w,.15);
  block(x,2.7,z,w,h-2.7,w,.46);
  block(x,h-.41,z,w+.14,.22,w+.14,.8);
  block(x,h-.2,z,w+.28,.19,w+.28,1.08);
  const a=x-w/2,b=x+w/2;
  // Buttresses, lancets and a hollow upper storey with a jagged skyline.
  for(const side of [-1,1]){
    block(x+side*(w*.5-.036),.29,z+w*.48,.18,h-1.24,.32,.72);
    lancet(x+side*.17*w,h-1.78,z+w/2,.095,1.02);
  }
  wall([[a,h],[b,h],...top.map(([u,v])=>[x+u*w,h+v])],z+w/2,z+w/2-.23,.63);
  wall([[a,h],[b,h],[b,h+.61],[b-.26,h+.38],[a+.15,h+1.09],[a,h+.94]],
    z-w/2+.24,z-w/2,.48);
  for(const side of [-1,1]){
    block(x+side*(w*.5-.09),h,z,.18,side<0?.93:.4,w-.24,.56);
  }
}
turret(-1.48,-.38,1.76,6.27,[[.5,1.22],[.34,1.06],[.24,.56],[.09,.44],[-.08,.87],[-.21,.86],[-.24,2.1],[-.44,1.93],[-.5,1.55]]);
turret(2.04,-.23,1.26,5.23,[[.5,1.48],[.35,1.71],[.18,1.66],[.12,.93],[-.14,1.12],[-.37,.81],[-.5,1.27]]);
wall([[-.85,3.8],[-.47,3.8],[-.37,4.59],[-.09,5.32],[.34,5.92],[.21,6.23],[-.27,5.86],[-.85,5.1]],.13,-.41,.84);
wall([[1.13,3.66],[1.54,3.66],[1.54,5.18],[1.13,5.79],[.71,6.13],[.58,5.83],[.88,5.24],[1.13,4.43]],.13,-.41,.79);
block(.11,.2,.08,4.3,2.77,1.49,.19);
block(-2.87,.18,.31,1.4,3.32,1.64,.27);
block(-3.52,.23,.22,.52,4.37,.52,.65);
wall([[-3.89,4.56],[-3.15,4.56],[-3.53,5.85]],.57,-.11,.88);
wall([[-3.62,3.46],[-3.38,3.46],[-3.17,4.26],[-2.65,4.81],[-2.18,4.94],[-2.18,5.36],[-2.94,5.06],[-3.62,4.38]],.37,.01,.58);
