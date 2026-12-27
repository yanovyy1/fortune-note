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
  const sand=beach(x,z),dist=d+brush*1.07+n(x,z,3)*.6;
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
  if(h>26 && x>160 && x<320 && z>368 && z<624){
    const white=snow(x,z,brush)*(1-smooth(.38,.95,rockiness))*smooth(26,30,h);
    c=blend(c,[246,245,239],white);
  }
  const scrape=smooth(.15,.23,brush+.25*strokes);
  const lip=smooth(.3,1.3,4*h-l-r-t-b0)*smooth(.04,.21,brush+.25*palette);
  const knife=1+.14*lip+.12*brush+.147*grain+.053*n(a,b,7)+.03*Math.sign(brush)
    +.049*scrape+.054*strokes+.17*edge+.086*fleck+.05*(palette-.5)+.048*pigment;
  return tint(southPaint(travertine(c,x,z),x,z),knife);
}

function snow(x,z,br){
  const a=x+br*6+4*n(x,z,7),b=z+br*5+5*n(z,x,10);
  const shape=Math.min(spot(a,b,235,515,30,17),spot(a,b,253,508,21,24),
    spot(a,b,245,488,14,16),spot(a,b,266,442,12,16),spot(a,b,276,425,8,7),
    spot(a,b,289,412,4,6),spot(a,b,226,541,10,16),spot(a,b,237,581,12,6),
    spot(a,b,220,590,7,3),spot(a,b,213,595,4,2));
  return 1-smooth(.91,1.014,shape+br*.45+n(x,z,3)*.16);
}
export const textures=()=>Promise.all([paint(1536,3072,ground,93),paint(512,512,rock,91),
  relief(),paint(512,512,turquoise,93)]);
