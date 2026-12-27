import {hash,noise,sstep as smooth,clamp} from '../../js/sculpt.mjs';
import {paint,blend,tint,rock,relief,drag} from '../solatorin/clay.mjs';
import {x0,z0,width,depth,beach,shore,n,basin,approach} from './geography.mjs';
import {sample,heights,floor} from './relief.mjs';

// Colour and material follow the same inclined beds. The exposed iron
// has a restrained sheen, oxidised seams and the clay crust stay matte.
function ground(u,v,i,j,material=false){
  const x=x0+u*width,z=z0+v*depth,d=shore(x,z);
  if(d< -5)return material?[255,245,0]:[106,97,82];
  const h=sample(heights,x,z),height=h-sample(floor,x,z);
  const a=sample(heights,x-.82,z),b=sample(heights,x+.82,z);
  const c=sample(heights,x,z-.82),e=sample(heights,x,z+.82);
  const slope=Math.hypot(b-a,e-c)/1.64;
  const edge=clamp(4*h-a-b-c-e,-1,1);
  const brush=drag(x,z),stroke=drag(.74*x+.69*z,.74*z-.69*x);
  const grain=hash(i,j)-.5;
  const bed=h+.95*x-.27*z+1.93*n(x,z,9)+.72*brush;
  const bands=n(x*.42,bed,5.7)+.33*n(z*.41,bed,2.1)+.15*stroke;
  const strata=n(x*.21,bed,13);
  const ore=smooth(.03,.27,bands+.54*strata+.23*brush);
  const oxide=smooth(.02,.24,-strata+.47*bands+.26*stroke)*smooth(2,10,height)*(1-smooth(18,36,height));
  const table=smooth(4.4,13.3,height+brush*3.1+stroke*1.6);
  const outcrop=Math.max(table,smooth(.53,1.05,slope+.23*brush+.12*stroke));
  const sand=beach(x,z),dist=d+brush*1.27+n(x,z,3)*.51;
  const rock=outcrop*(1-sand*(1-smooth(5,11,d)));
  const metal=rock*ore*(1-oxide);
  if(material)return [255,242-87*metal-18*rock+grain*12,68*metal+6*rock];

  const X=x+11*n(x,z,21)+7*brush,Z=z+9*n(z,x,15)+6*stroke;
  const valley=basin(X,Z)+.27*n(x,z,19)+.21*brush+.42*smooth(1.7,10,height);
  const path=approach(x+brush*3,z+stroke*3);
  const dry=Math.max(1-smooth(.69,1.29,valley),path*(.92+.08*smooth(-.26,.24,brush)));
  const patch=n(X,Z,21)+.41*n(z,x,9)+.31*brush+.18*stroke;
  const moss=blend([63,76,58],[127,128,91],smooth(-.53,.39,patch+.26*n(x,z,52)));
  const loam=blend([172,132,100],[219,175,139],
    smooth(-.61,.61,.6*patch+.56*n(x,z,56)+.37*stroke+.2*n(x,z,12)));
  let color=blend(moss,loam,dry);
  const rim=1-smooth(.58,2.25,dist/(1.61+sand*3.65));
  color=blend(color,[187,142,99],rim*(.68+.32*sand));
  color=blend(color,blend([134,106,88],[236,200,148],sand),
    1-smooth(.65,1.2,dist/(1.62+sand*5.7)));
  const warm=clamp(.51+.91*n(x,z,24)+.3*brush+.24*strata,0,1);
  const stone=blend([94,94,105],[141,121,112],warm);
  const iron=blend(stone,[74,71,81],ore*.41);
  const rust=blend(iron,[169,93,61],oxide*.43);
  const cap=1-smooth(.3,1.24,slope+.17*brush);
  const scree=smooth(.13,.25,n(x+.71*z,z*.48,5.6)+.19*brush)*smooth(4,14,height)*(1-smooth(17,26,height));
  const shale=blend(rust,[161,149,143],scree*(.48+grain*.8));
  const ridge=blend(shale,[163,150,147],cap*.76+.15);
  color=blend(color,ridge,rock);
  const chip=smooth(.13,.21,n(x+.72*z,z*2.7,7)+.37*brush);
  const glint=metal*smooth(.25,.37,bands+.13*grain);
  const gouge=smooth(.16,.27,brush+.14*stroke);
  const abrasions=1+.14*brush+.067*stroke+.16*grain+.045*Math.sign(brush)
    +.041*gouge+.144*edge+.076*chip+.079*n(X,Z,6)+.19*glint+.084*bands*rock;
  return tint(color,1+(abrasions-1)*(1-.42*dry*(1-rock)));
}
export const textures=()=>Promise.all([
  paint(width*4,depth*4,ground,94),paint(512,512,rock,91),relief(),
  paint(width*2,depth*2,(u,v,i,j)=>ground(u,v,i,j,true),87)
]);
