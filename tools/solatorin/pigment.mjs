import {inlet} from './inlet.mjs';
import {southPaint} from './south.mjs';
import {travertine,turquoise} from './iisai.mjs';
import {heights,floor,sample} from './relief.mjs';
import { hash, noise, sstep as smooth, clamp } from '../../js/sculpt.mjs';
import { shore, n, beach, mix, spot, x0, z0, width, depth } from './geography.mjs';

import {paint,blend,tint,drag,rock,relief} from './clay.mjs';
function ground(u,v,i,j){
  const x=x0+u*width,z=z0+v*depth,d=shore(x,z);
  if(d< -5)return [108,103,87];
  const brush=drag(x,z), grain=hash(i,j)-.5;
  const a=x+10*n(x,z,27)+4*brush,b=z+10*n(z,x,15)+6*brush;
  const basin = Math.min(spot(a,b,287,493,29,77),spot(a,b,301,554,44,74),
    spot(a,b,284,601,47,47),spot(a,b,265,685,23,56),
    spot(a,b,257,773,17,89),spot(a,b,322,601,57,23),spot(a,b,481,731,48,13));
  const dry=(1-smooth(.57,1.16,basin+.4*brush+.42*n(x,z,13)))*
    (1-.49*smooth(601,668,z)*(1-smooth(745,785,z)));
  const strokes=drag(.73*x+.71*z,.73*z-.71*x);
  const patches=smooth(.012,.065,n(a*1.3,b,13)+strokes*.21);
  const strokeField=n(x+.52*z,1.87*z-.49*x,11)+.16*brush+.12*n(x,z,3);
  const pigment=smooth(.105,.156,strokeField)-smooth(.23,.32,-strokeField);
  const palette=smooth(.02,.07,n(x+z*.44,z*1.91,18)+.31*n(x,z,6)+.17*strokes);
  const fleck=smooth(.24,.31,n(x+z*.64,z*2.7,6)+.26*brush);
  const moss=noise(a/31,b/32)+.37*n(z,x,60)+.25*brush+.29*(patches-.5)+.22*(palette-.5)+.22*pigment;
  let c=blend([76,90,66],[132,137,86],smooth(-.2,1.13,moss));
  c=blend(c,blend([162,136,88],[213,181,125],moss),dry);
  const h=sample(heights,x,z),height=h-sample(floor,x,z);
  const l=sample(heights,x-.74,z),r=sample(heights,x+.74,z);
  const t=sample(heights,x,z-.74),b0=sample(heights,x,z+.74);
  const slope=Math.hypot(r-l,b0-t)/1.48;
  const edge=clamp(4*h-l-r-t-b0,-1,1);
  const rockiness=slope+.19*brush+.13*strokes+.08*n(x,z,4);
  const bay=inlet(x,z,d);
  const sand=beach(x,z)*(1-smooth(.08,.72,bay?.ridge??0));
  const dist=d+brush*1.07+n(x,z,3)*.6;
  const rim=1-smooth(.72,2.05,dist/(1.36+sand*3.7));
  c=blend(c,[202,173,117],rim*(.57+.43*sand));
  c=blend(c,blend([116,107,99],[247,216,169],sand),
    1-smooth(.77,1.36,dist/(1.28+sand*6.6)));

  // Expose stone on steep slopes and the upper tables, carrying short
  // streaks down into the grass. Broken ochre bands follow terrace lips.
  const table=smooth(3.8,9.4,height+brush*2+strokes*1.4);
  const outcrop=Math.max(table,smooth(.46,.93,rockiness));
  const warm=clamp(.53+.84*n(x,z,22)+.38*brush,0,1);
  const slate=blend([91,94,109],[140,127,116],warm);
  const plane=blend(slate,[163,155,148],.79*(1-smooth(.17,.61,slope)));
  const ochre=blend(plane,[156,126,82],dry*(1-table)*.41);
  const wet=sand*(1-smooth(.5,2.4,dist));
  c=blend(c,[191,151,108],wet*.72);
  c=blend(c,ochre,outcrop*(1-sand*(1-smooth(6,10,d)))*(1-.55*rim*(1-smooth(.25,.65,slope))));
  const scrape=smooth(.15,.23,brush+.25*strokes);
  const lip=smooth(.3,1.3,4*h-l-r-t-b0)*smooth(.04,.21,brush+.25*palette);
  const knife=1+.14*lip+.12*brush+.147*grain+.053*n(a,b,7)+.03*Math.sign(brush)
    +.049*scrape+.054*strokes+.17*edge+.086*fleck+.05*(palette-.5)+.048*pigment;
  if(h>24 && x>160 && x<320 && z>398 && z<624)
    return snow(c,x,z,h,slope,brush,knife);
  return tint(southPaint(travertine(c,x,z),x,z),knife);
}

function snow(base,x,z,h,slope,brush,knife){
  // A hollow collects snow even below the crest. Exposed rims lose it
  // over several map units, before the faces become too steep to hold it.
  const hollow=(sample(heights,x-5,z)+sample(heights,x+5,z)
    +sample(heights,x,z-5)+sample(heights,x,z+5))*.25-h;
  const shelter=clamp(hollow/2,-1,1);
  const up=1/Math.hypot(1,slope);
  const alpine=smooth(24,32,h);
  const high=smooth(30,53,h);
  // Wind combs the snow into long folds along the range, broken by
  // shorter streaks where the underlying stone shows through.
  const u=.81*x-.59*z,v=.59*x+.81*z+5*n(x,z,10)+1.3*n(z,x,4);
  const drift=n(u,v*2.7,15)+.48*n(u,v*3.6,6)+.55*brush;
  const seam=v+.23*h+2.6*n(u,v,6)+1.25*n(x,z,2.1);
  const ribs=n(u,seam*3,5)+.46*n(u,seam*3.5,2.6);
  const depth=.38*high+.36*shelter+.83*drift+.5*ribs+.95*(up-.8);
  const cover=alpine*smooth(-.19,.16,depth)*smooth(.24,.71,up+.19*ribs);
  const stone=blend(base,[86,99,118],alpine*(.25+.28*high));
  const frost=.56*smooth(-.2,.88,depth)+.44*smooth(.28,.48,depth);
  const ice=blend([147,174,201],[227,236,240],frost);
  return blend(tint(stone,knife),tint(ice,mix(1,knife,.47)),cover);
}
export const textures=()=>Promise.all([paint(1536,3072,ground,93),paint(512,512,rock,91),
  relief(),paint(512,512,turquoise,93)]);
