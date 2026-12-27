import {plateau} from './regions.mjs';
import {hash,sstep as smooth,clamp} from '../../js/sculpt.mjs';
import {paint,blend,tint,rock,relief,drag} from '../solatorin/clay.mjs';
import {x0,z0,width,depth,beach,shore,n,spot} from './geography.mjs';
import {sample,heights,floor} from './relief.mjs';

function ground(u,v,i,j){
  const x=x0+u*width,z=z0+v*depth,d=shore(x,z);
  if(d< -5)return [91,87,74];
  const h=sample(heights,x,z),height=h-sample(floor,x,z);
  const a=sample(heights,x-.77,z),b=sample(heights,x+.77,z);
  const c=sample(heights,x,z-.77),e=sample(heights,x,z+.77);
  const slope=Math.hypot(b-a,e-c)/1.54;
  const edge=clamp(4*h-a-b-c-e,-1,1);
  const brush=drag(x-.32*z,z+.32*x),trace=drag(x,z);
  const grain=hash(i,j)-.5;
  const wind=n(x-.28*z,2.1*(z+.28*x),25)+.38*n(z,x,9);
  const X=x+11*n(x,z,27)+7*brush,Z=z+14*n(z,x,21)+8*trace;
  // The western plains use the same pigment and strokes as the foothills.
  // Shallow hollows retain more olive, dry swells expose the clay.
  const west=spot(X,Z+.32*(X-944),944,628,120,56);
  const reach=(1-smooth(.4,1.56,west))*smooth(1,21,d);
  const valley=Math.min(west,
    spot(X,Z,894,664,65,56),spot(X,Z,1022,845,63,83),
    spot(X,Z,977,864,44,58),spot(X,Z,1006,393,21,35));
  const soil=1-smooth(.59,1.31,valley+.29*wind+.22*brush+.37*smooth(1,9,height));
  const sweep=n(x*.73,(z+.36*x)*2.5+5*trace,20);
  const dry=soil*(1-reach*(.35-.26*smooth(-.52,.62,.15*(h-6.7)+.42*wind+.51*sweep+.25*brush)));
  const stain=n(X,Z,32)+.37*wind+.25*trace+.14*brush;
  const scrub=blend([53,60,54],[115,112,71],smooth(-.54,.48,stain));
  const shade=1-smooth(.35,1.1,Math.min(spot(X,Z+.33*(X-1013),1013,558,134,45),
    spot(X,Z+.39*(X-1041),1041,735,109,48),spot(X,Z,1100,875,32,103)));
  const moss=blend(scrub,[54,53,56],shade*clamp(.75-.71*stain,0,1));
  const earth=blend([134,113,88],[192,167,130],smooth(-.66,.63,stain+.3*n(x,z,32)));
  let color=blend(moss,earth,dry);
  // A cut clay edge, thin strips of wet sand and light beaches in coves.
  const sand=beach(x,z),dist=d+.98*brush+.64*n(x,z,3);
  const wet=1-smooth(.6,2.2,dist/(1.27+sand*3.2));
  color=blend(color,[171,131,84],wet*(.66+.34*sand));
  color=blend(color,blend([122,98,79],[226,195,139],sand),
    1-smooth(.62,1.18,dist/(1.52+sand*5.7)));
  // One palette for small outcrops, ridges and overhangs. Keep high
  // planes close in value so directional light defines the breaks.
  const patch=.72*n(x,z,24)+.38*n(z,x,11)+.28*brush+.17*trace;
  const exposed=Math.max(smooth(3.9,11,height+brush*2+trace),
    smooth(.44,1.02,slope+.23*brush+.12*trace))*(1-sand*(1-smooth(5,9,d)));
  const slate=blend([83,81,91],[134,116,100],smooth(-.53,.57,patch));
  const lip=smooth(.03,.25,edge+.09*brush);
  const rim=.14+.58*(1-smooth(.3,1.23,slope+.17*brush))+.06*lip;
  const oxide=smooth(.12,.48,n(x,z,16)-.6*n(z,x,9)+.24*brush);
  const shale=blend(slate,[149,97,77],.32*oxide);
  const plane=blend(shale,[162,150,141],rim);
  color=blend(color,plane,exposed*(.52+.48*smooth(.68,2.85,d)));
  const gorge=plateau(x+5*brush,z+6*trace,12,6)*smooth(3,10,d);
  if(gorge){
    const layer=h+.041*(x-1019)+1.4*n(x,z,17)+.45*brush;
    const band=Math.sin(layer*1.48)+.45*Math.sin(layer*3.1);
    const stone=blend([81,70,65],[147,127,103],smooth(-.86,.97,band+.78*stain));
    const ledge=blend(stone,[181,157,122],.57*(1-smooth(.2,1.08,slope))+.16*lip);
    const floorColor=blend([148,125,94],[206,184,147],smooth(-.54,.48,wind+trace));
    const wash=blend(tint(floorColor,1+.12*n(x-.56*z,z,3)),ledge,smooth(4.5,6.6,h+brush));
    color=blend(color,wash,gorge*(.74-.55*smooth(13,20,h+wind)*(1-smooth(.22,.91,slope))));
  }
  const flake=smooth(.15,.26,n(x-.58*z,z*2.7,7)+.4*brush);
  const knife=1+.143*brush+.079*trace+.156*grain+.039*Math.sign(brush)
    +.13*edge+.074*flake+.079*n(X,Z,6)+.074*patch*exposed;
  return tint(color,1+(knife-1)*(1-.32*dry*(1-exposed)));
}
export const textures=()=>Promise.all([paint(width*4,depth*4,ground,93),paint(512,512,rock,91),relief()]);
