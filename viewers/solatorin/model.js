import * as T from 'three';
import { materials } from './surface.js';

export const names = ['Ансамбль','Храм','Дворец','Мастерские Центра','Палата герцогов и архонтов','Штаб','Архив знаний','Министерство пропаганды'];
const ivory=0xffdebc, light=0xffefd6, sand=0xeabf9b, shade=0xb48261,
      gold=0xf5b349, gilt=0xffda7c, brass=0xb66a28, bronze=0x774329,
      glass=0x452f29, deep=0x251e22, slate=0x202c3b, blue=0x374858,
      lagoon=0x16777b, gem=0x42c4bd, tile=0xe1b789;
const {sin,cos,PI}=Math, rad=PI/180, pair=[-1,1];
const panes=[0x643a22,0x935729,0x53302a,0x82421f,0xae6a32,0x593428,0x7d4827];
const kind=h=>[gold,gilt,brass,bronze].includes(h)?1:[slate,blue].includes(h)?2:[gem,lagoon].includes(h)?3:[glass,deep,...panes].includes(h)?4:0;
const colors=new Map();
let batches,rotation,offset;
function start(){batches=Array.from({length:5},()=>({p:[],c:[],uv:[],indices:[]}));rotation=0;offset=[0,0]}
function around(a,callback,x=0,z=0){
  const was=rotation,at=offset;rotation=a;offset=[x,z];callback();rotation=was;offset=at;
}
function face(v,h,grid=null,ao=1){
  if(grid){recesses(v,grid[2][0],grid[2][1]);return}
  if(!colors.has(h))colors.set(h,new T.Color(h));
  const m=kind(h),b=batches[m],col=colors.get(h),s=sin(rotation),c=cos(rotation),first=b.p.length/3;
  let axis=0;
  if(m<2){
    const [a,e,f]=v,dx=e[0]-a[0],dy=e[1]-a[1],dz=e[2]-a[2],ex=f[0]-a[0],ey=f[1]-a[1],ez=f[2]-a[2];
    const nx=Math.abs(dy*ez-dz*ey),ny=Math.abs(dz*ex-dx*ez),nz=Math.abs(dx*ey-dy*ex);
    axis=ny>nx&&ny>nz?1:nx>nz?2:0;
  }
  for(let j=0;j<v.length;j++){
    const [x,y,z]=v[j],k=Array.isArray(ao)?ao[j]:ao;
    b.p.push(c*x+s*z+offset[0],y,c*z-s*x+offset[1]);
    b.c.push(Math.round(255*col.r*k),Math.round(255*col.g*k),Math.round(255*col.b*k));
    if(m<2)b.uv.push((axis===2?z:x)*.91,(axis===1?z:y)*.91);
    if(j>=2)b.indices.push(first,first+j-1,first+j);
  }
}
function finish(id,mat,x=0,z=0,angle=0,y=.72){
  const g=new T.Group();g.name=String(id).padStart(2,'0')+' '+(id?names[id]:'Пьедестал');
  g.position.set(x,y,z);g.rotation.y=angle*rad;g.userData.id=id;
  batches.forEach(({p,c,uv,indices},i)=>{
    if(!p.length)return;
    const geo=new T.BufferGeometry();
    geo.setIndex(indices);geo.setAttribute('position',new T.Float32BufferAttribute(p,3));
    geo.setAttribute('color',new T.Uint8BufferAttribute(c,3,true));
    if(uv.length)geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.computeVertexNormals();
    const mesh=new T.Mesh(geo,mat[i]);
    mesh.name=g.name+' · '+mat[i].name;mesh.castShadow=mesh.receiveShadow=true;g.add(mesh);
  });
  batches=null;return g;
}
// Bilinear coordinates follow the rake of the wall. Each bay has stone reveals,
// a rolled brass inner frame, a shaded sill and a separate pane.
function recesses(v,n,m){
  const [a,b,c,d]=v,sz=Math.min((b[0]-a[0])/n,(d[1]-a[1])/m);
  const depth=Math.min(.036,sz*.39),trim=Math.min(.018,sz*.23);
  function point(u,t,z){
    return a.map((q,i)=>(q+(b[i]-q)*u)*(1-t)+(d[i]+(c[i]-d[i])*u)*t+(i===2?z:0));
  }
  function frame(u,w,y,t,p){
    return [point(u,y,p),point(w,y,p),point(w,t,p),point(u,t,p)];
  }
  function join(r,s,h,inner=false){
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      face([r[i],r[j],s[j],s[i]],Array.isArray(h)?h[i]:h,null,inner?[1,1,.65,.65]:1)
    }
  }
  const front=frame(0,1,0,1,depth);
  join(frame(0,1,0,1,-.011),front,sand);
  for(let sign=0;sign<2;sign++){
    const q=sign?1:0,dx=(sign?1:-1)*trim/(b[0]-a[0]);
    const edge=z=>sign?frame(q,q+dx,0,1,z):frame(q-dx,q,0,1,z);
    const r=edge(depth+.005);
    join(edge(-.008),r,shade);face(r,light);
  }
  for(let i=0;i<n;i++)for(let j=0;j<m;j++){
    const section=(u,t,z)=>frame((i+u)/n,(i+1-u)/n,(j+t)/m,(j+1-t)/m,z);
    const lip=section(.138,.127,depth),inset=section(.191,.17,depth*.77),sash=section(.211,.19,.0045);
    join(section(0,0,depth),lip,ivory);
    join(lip,inset,[light,sand,shade,sand]);
    join(inset,sash,[gold,bronze,bronze,brass],true);
    const pane=section(.252,.213,.002);
    join(sash,pane,[gilt,brass,brass,gold]);
    face(pane,panes[(i*3+j*11+(j%3)*i)%panes.length],null,[1,1,.65,.65]);
  }
}
function outline(w,d,b=0){
  const u=w/2,v=d/2;
  return b? [[-u+b,v],[u-b,v],[u,v-b],[u,-v+b],[u-b,-v],[-u+b,-v],[-u,-v+b],[-u,v-b]]
          : [[-u,v],[u,v],[u,-v],[-u,-v]];
}
function circle(r,n){return Array.from({length:n},(_,i)=>[r*sin((2*i-1)*PI/n),r*cos((2*i-1)*PI/n)])}
function loft(x,z,rows,cap=true){
  let last;
  rows.forEach(([y,points,h,k=1],i)=>{
    const r=points.map(([u,v])=>[x+u,y,z+v]);
    if(!i){if(cap)face(r.slice().reverse(),rows[1][2],null,.65)}
    else for(let j=0;j<r.length;j++){
      const n=(j+1)%r.length;face([last[j],last[n],r[n],r[j]],h,null,[k,k,1,1]);
    }
    if(cap&&i===rows.length-1)face(r,h);last=r;
  })
}
function block(x,z,y,t,w,d,h=ivory,b=0,tw=w,td=d,k=.83){
  const edge=Math.min(.021,Math.min(w,d,tw,td)*.125,(t-y)*.19);
  const mitre=Math.max(edge*1.27,Math.min(b,Math.min(w,d,tw,td)*.4));
  const section=(height,cut,color,shade)=>{
    const u=(height-y)/(t-y);
    return [height,outline(w+(tw-w)*u-2*cut,d+(td-d)*u-2*cut,mitre-cut*.61),color,shade];
  };
  loft(x,z,[section(y,edge,h,k),section(y+edge*.32,edge*.29,h,k),
    section(y+edge,0,h,.94),section(t-edge,0,h,k),
    section(t-edge*.26,edge*.31,h,1),section(t,edge,h,1)]);
}
function drum(n,rows,x=0,z=0){loft(x,z,rows.map(([y,r,h,k])=>[y,circle(r,n),h,k]))}
function panel(x,z,y,t,w,h,top=w,cols=0,rows=0){
  face([[x-w/2,y,z],[x+w/2,y,z],[x+top/2,t,z],[x-top/2,t,z]],h,cols?[[0,0],[cols,0],[cols,rows],[0,rows]]:null,[.78,.78,1,1]);
}
function windows(x,z,y,t,w,cols,rows){panel(x,z,y,t,w,0xffffff,w,cols,rows)}
// Convex relief on the front plane. Points run counterclockwise in elevation.
function relief(points,z,d,h){
  const front=points.map(([x,y])=>[x,y,z]),back=points.map(([x,y])=>[x,y,z-d]);
  face(front,h);face(back.slice().reverse(),h);
  front.forEach((v,i)=>{const j=(i+1)%front.length;face([back[i],back[j],front[j],v],h,null,.84)});
}
function arch(x,z,b,t,w,cut,h,depth=.04){
  const u=w/2;
  relief([[x-u,b],[x+u,b],[x+u,t-cut],[x+u*.44,t],[x-u*.44,t],[x-u,t-cut]],z,depth,h);
}
function stair(z,w,height,run,n=5,x=0,y=0){
  const count=2*n,step=run/count,rise=height/count;
  for(let i=0;i<count;i++){
    const a=z+step*(i+.5),t=y+rise*(count-i);
    block(x,a,y,t,w,step+.003,ivory);
    block(x,a+step*.443,t-rise*.182,t+.001,w,step*.275,light);
  }
  for(const s of pair){
    const l=x+s*(w/2+.047);
    // Inclined coping follows the stair pitch instead of a tapered vertical post.
    const corners=[[l-.045,z+run],[l+.045,z+run],[l+.045,z],[l-.045,z]];
    const slab=(off,dep,w0,h,bottom=false)=>{
      const row=corners.map(([a,b],j)=>[l+(a-l)*w0,y+off+(j<2?0:height),b]);
      const low=row.map(([a,t,b])=>[a,bottom?y:t-dep,b]);
      face(row,h);face(low.slice().reverse(),h);
      for(let i=0;i<4;i++){const j=(i+1)%4;face([low[i],low[j],row[j],row[i]],h,null,[.67,.67,1,1])}
    }
    slab(.052,.01,1,sand,true);slab(.064,.013,1.09,light);slab(.068,.005,.23,gold);
    for(const a of [0,1]){
      const zz=z+run*a,tt=y+.075+height*(1-a);
      block(l,zz,y,tt,.108,.076,ivory,.012);block(l,zz,tt,tt+.008,.11,.08,gilt,.012);
    }
  }
}
function sides(fn){for(const s of pair)around(s*PI/2,fn)}
function backs(fn){for(const a of [0,PI])around(a,fn)}
function plinth(w,d,t,b=.11){
  block(0,0,0,t*.32,w,d,sand,b,w-.06,d-.06);
  block(0,0,t*.32,t*.37,w-.055,d-.055,gold,b);
  block(0,0,t*.37,t,w-.075,d-.075,ivory,b,w-.31,d-.22);
}
function temple(){
  plinth(2.24,1.66,.83);
  block(0,0,.8,4.52,1.62,1.21,ivory,.18,1.33,1.08);
  block(0,0,4.49,4.68,1.36,1.1,gold,.12,2.02,1.53);
  block(0,0,4.68,4.77,2.06,1.57,light,.12);
  block(0,0,4.77,5.08,1.86,1.37,glass,.08);
  block(0,0,5.08,5.17,2.06,1.57,ivory,.12);
  block(0,0,5.17,5.21,1.98,1.49,gold,.11);
  for(let i=0;i<4;i++){
    const w=1.09-.225*i;
    block(0,0,5.21+i*.215,5.405+i*.215,w,w*.88,ivory,.045,w-.05,w*.88-.04);
    block(0,0,5.405+i*.215,5.425+i*.215,w-.045,w*.88-.04,gilt,.045);
  }
  for(const a of [0,PI,PI/2,-PI/2])around(a,()=>{
    const side=Math.abs(a)===PI/2;
    for(const i of (side?[-2,-1,0,1,2]:[-3,-2,-1,1,2,3]))block(i*(side?.257:.288),side?.944:.708,4.75,5.09,.091,.143,ivory);
    if(side){
      for(const s of pair)face([[s*.22-.09,.84,.811],[s*.22+.09,.84,.811],[s*.22+.09,4.48,.666],[s*.22-.09,4.48,.666]],0xffffff,[[0,0],[3,0],[3,24],[0,24]]);
      return;
    }
    for(const s of pair){
      face([[s*.431-.106,.84,.607],[s*.431+.106,.84,.607],[s*.37+.09,4.48,.542],[s*.37-.09,4.48,.542]],0xffffff,[[0,0],[3,0],[3,24],[0,24]]);
      block(s*.232,.59,.65,4.67,.155,.184,sand,0,.072,.16);
    }
    block(0,.654,.49,5.72,.431,.389,gold,.045,.303,.374);
    block(0,.826,.49,5.72,.34,.081,light,0,.228,.081);
    for(const [i,h] of [ivory,gold,bronze,deep].entries()){
      const w=.482-i*.091,t=1.79-i*.092;
      relief([[-w/2,.48],[w/2,.48],[w/2,t-.205],[0,t],[-w/2,t-.205]],.9+i*.025,.058,h);
    }
  });
  stair(.97,.84,.5,.386,6);
}
function palace(){
  plinth(2.25,1.67,.62);
  block(0,-.17,.54,5.215,1.8,1.02,sand,.085);
  block(0,-.17,5.215,5.259,1.76,.98,gilt,.09);
  for(const s of pair){
    block(s*.753,0,.58,5.49,.542,1.35,ivory,.085);
    block(s*.753,0,5.49,5.55,.542,1.35,light,.085,.47,1.27);
    block(s*.753,0,5.55,5.58,.47,1.27,gold,.065);
    windows(s*.771,.677,.68,5.35,.143,3,33);
    around(s*PI/2,()=>{
      windows(0,1.026,.7,5.34,.265,4,31);
      for(const j of pair)block(.208*j,1.029,.58,5.47,.077,.055,light);
    })
  }
  around(PI,()=>{for(const s of pair)windows(s*.75,.681,.72,5.3,.15,3,31);
    block(0,.7,.53,5.18,.44,.12,ivory);block(0,.768,.53,5.18,.062,.025,gold)});
  arch(0,.48,2.54,5.14,1.152,.406,light,.2);
  arch(0,.511,2.58,5.075,1.052,.41,gold);
  arch(0,.54,2.66,4.92,.887,.414,bronze);
  arch(0,.562,2.69,4.8,.78,.39,glass);
  for(let j=-2;j<=2;j++)block(j*.145,.579,2.63,4.795-Math.max(0,Math.abs(j)-1)*.26,.033,.052,gold);
  for(let j=1;j<=6;j++)panel(0,.568,2.7+j*.26,2.72+j*.26,.774,bronze);
  for(let i=-3;i<=3;i++){
    const x=i*.042;
    loft(0,.508-.009*Math.abs(i),[[.83,outline(.046,.37).map(([a,b])=>[a+x,b])],
      [1.84,outline(.046,.34).map(([a,b])=>[a+x,b]),gold],
      [2.28,outline(.068,.34).map(([a,b])=>[a+1.66*x,b]),gilt],
      [2.562,outline(.14,.34).map(([a,b])=>[a+3.46*x,b]),gold]]);
  }
  block(0,.547,2.548,2.685,1.11,.426,ivory);
  block(0,.552,2.538,2.562,1.125,.438,gold);
  windows(0,.763,2.565,2.667,.96,10,1);
  for(const [i,h] of [light,gold,bronze,gold].entries()){
    const u=.247-i*.042,t=1.15-i*.065;
    relief([[-u,.306],[u,.306],[u,t-.14],[0,t],[-u,t-.14]],.756+i*.029,.11,h);
  }
  stair(.84,1.24,.315,.43);
}
function wheel(y,z,r){
  const n=96;
  const section=[[.735,-.065],[.747,-.009],[.782,.003],[.809,.011],[.837,.004],[.938,.004],[.964,.014],[.989,.004],[1,-.013],[1,-.058],[.978,-.075],[.762,-.075]];
  const pt=(i,j)=>{const [radius,depth]=section[j],a=i*2*PI/n;return [r*radius*sin(a),y+r*radius*cos(a),z+depth]};
  for(let j=0;j<section.length;j++){
    const k=(j+1)%section.length,h=[bronze,brass,gilt,gold,brass,gold,gilt,gold,brass,bronze,bronze,brass][j];
    for(let i=0;i<n;i++)face([pt(i,j),pt(i+1,j),pt(i+1,k),pt(i,k)],h);
  }
  for(let i=0;i<6;i++){
    const a=PI*i/3;
    const project=([u,v])=>[u*cos(a)+v*sin(a),y+v*cos(a)-u*sin(a)];
    for(const [w,z0,h] of [[.027,-.009,bronze],[.019,-.002,brass]]){
      const right=[[w*1.52,.053],[w,.122],[w,.201],[w*1.64,.261]];
      for(let j=1;j<right.length;j++){
        const [u,v]=right[j-1],[s,t]=right[j];
        relief([[-u,v],[u,v],[s,t],[-s,t]].map(project),z+z0,.048,h);
      }
    }
    const [x,t]=project([0,.296]);nail(x,t,z+.008,.013,gilt);
  }
  const rings=[[.09,-.002,bronze],[.082,.021,gold],[.066,.032,brass],[.05,.046,bronze],[.033,.059,gold]];
  for(const [size,d,h] of rings)relief(circle(size,40).reverse().map(([u,v])=>[u,y+v]),z+d,d>0?.025:.188,h);
  nail(0,y,z+.059,.024,gilt,16);
}
function workshops(){
  plinth(2.01,1.42,.51);
  block(0,-.139,.47,2.994,1.29,.825,ivory,.076);
  block(0,0,.395,1.44,.896,1.12,sand);
  for(const s of pair){
    block(s*.563,0,.407,2.41,.295,1.121,ivory,.052,.23,1.121);
    block(s*.377,.435,1.34,2.805,.092,.373,light);
    windows(s*.558,.562,.43,2.11,.117,2,12);
    block(s*.596,.482,1.318,1.403,.507,.46,ivory);
    block(s*.596,.485,1.403,1.435,.514,.473,gold);
    block(s*.314,.566,.462,1.374,.056,.076,light);
    windows(s*.212,.567,.54,1.337,.162,3,6);
    around(s*PI/2,()=>{face([[-.219,.54,.711],[.219,.54,.711],[.219,2.27,.683],[-.219,2.27,.683]],0xffffff,[[0,0],[5,0],[5,12],[0,12]]);block(0,.72,1.345,1.411,.995,.126,sand)});
  }
  block(0,0,2.407,2.798,1.363,1.106,ivory,.082,1.107,1.106);
  block(0,0,2.785,3.051,1.11,1.135,ivory,.065,.875,.978);
  block(0,0,3.051,3.077,.867,.971,gold,.06);
  block(0,0,3.077,3.138,.719,.838,light,.04);
  block(0,.435,1.435,2.772,.665,.31,deep);
  for(let i=-5;i<=5;i++)block(.055*i,.591,1.436,2.773,.007,.01,glass);
  for(let i=0;i<3;i++)block(0,.497-i*.017,2.818+i*.064,2.857+i*.064,.496,.132,glass);
  windows(0,.563,.528,1.36,.196,3,6);
  block(0,.551,1.35,1.439,.81,.421,light);
  wheel(2.404,.745,.335);
  for(const s of pair){
    block(.105*s,.744,1.715,2.304,.047,.05,brass);
    block(.105*s,.766,2.235,2.296,.069,.032,gilt);
    block(.216*s,.694,1.404,1.766,.058,.068,bronze);
    block(.24*s,.687,1.659,1.789,.066,.132,gold);
  }
  block(0,.694,1.632,1.784,.465,.17,brass);
  block(0,.682,1.586,1.68,.243,.16,gold);
  block(0,.679,1.42,1.49,.309,.163,brass);
  arch(0,.731,.14,.56,.681,.083,light,.23);
  arch(0,.752,.14,.52,.587,.073,gold);
  arch(0,.775,.14,.486,.528,.068,glass);
  stair(.764,.659,.144,.247,3);
  around(PI,()=>{for(const s of pair)windows(s*.51,.565,.5,2.39,.16,3,12);
    block(0,.55,1.42,2.802,.628,.096,sand);windows(0,.6,1.48,2.75,.439,5,8)});
}
function chamber(){
  drum(12,[[0,1.372],[.124,1.372,sand],[.16,1.32,gold],[.3,1.21,ivory],[.332,1.21,gilt]]);
  drum(8,[[.31,1.04],[.87,.876,ivory],[1.37,.708,sand],[6.458,.397,shade],
    [6.82,.423,gold],[7.12,.657,ivory],[7.19,.67,gold],[7.64,.732,glass],
    [7.71,.766,gilt],[7.825,.69,light],[7.85,.675,gold],[7.952,.538,ivory],
    [8.016,.53,gold],[8.045,.427,light],[8.24,.381,gold],[8.255,.32,gilt],
    [8.44,.279,gold],[8.467,.222,gilt],[8.645,.193,gold],[8.672,.122,gilt],
    [8.846,.111,gold]]);
  for(let i=0;i<8;i++)around(i*PI/4,()=>{
    const tall=i%2===0;
    const profile=(width,push,mat,depth)=>{
      const line=[[.31,.91,1.97],[.912,.75,1.45],[1.396,.591,1.18],
        [tall?5.803:4.811,.485,1],[6.697,.433,.976],[6.908,.473,1.09],[7.13,.571,1.55]];
      loft(0,0,line.map(([y,r,w],j)=>[y,outline(width*w,depth).map(([a,b])=>[a,b+r+push]),j===5?gilt:mat]));
    };
    profile(.285,0,light,.245);
    profile(.043,.125,gold,.021);
    const top=tall?5.87:4.93;
    block(0,.637,.369,1.27,.59,.63,ivory,.065,.358,.417);
    block(0,.658,1.27,top-.119,.355,.388,ivory,.045,.268,.096);
    block(0,.658,top-.119,top,.268,.096,gilt,0,.18,.075);
    face([[-.069,1.274,.854],[.069,1.274,.854],[.044,top-.13,.709],[-.044,top-.13,.709]],0xffffff,[[0,0],[2,0],[2,31],[0,31]]);
    block(0,.704,7.144,7.686,.069,.117,gold,0,.105,.167);
    block(0,.687,7.611,7.666,.553,.105,gilt);
    block(0,.633,7.161,7.222,.511,.088,gold);
  });
  backs(()=>{
    arch(0,1.038,.33,.788,.937,.117,light,.37);
    for(const s of pair){
      arch(s*.189,1.072,.329,.701,.347,.082,gold,.065);
      arch(s*.189,1.092,.329,.651,.261,.064,bronze);
    }
    stair(1.09,1.23,.338,.541,6);
  });
}
function command(){
  plinth(2.024,1.39,.735);
  block(0,0,.379,.984,1.514,1.183,ivory,.076);
  for(const s of pair){
    for(let i=0;i<3;i++){
      const t=3.808+i*.156;
      block(s*(.718-i*.066),-.365+i*.383,.618,t,.371,.431,ivory,.039);
      block(s*(.718-i*.066),-.365+i*.383,t,t+.036,.371,.431,gilt,.039);
    }
    windows(s*.587,.619,.815,4.019,.133,3,23);
    around(s*PI/2,()=>windows(0,.841,.864,3.853,.144,3,21));
    block(s*.506,0,2.459,2.742,.158,.726,sand,0,.428,.726);
    for(const z of [-.351,.351]){
      trim([[s*.442,2.451],[s*.269,2.692],[s*.269,2.731]],z,.037,gold,.051);
    }
    around(PI,()=>windows(s*.718,.583,.791,3.717,.132,3,22));
  }
  block(0,0,2.73,3.681,1.187,.849,glass);
  for(let i=0;i<4;i++)block(0,0,2.73+i*.292,2.811+i*.292,1.275,.926,slate);
  backs(()=>{
    for(let j=-4;j<=4;j++)block(j*.109,.432,2.755,3.615,.014,.026,brass);
    for(let i=0;i<4;i++)block(0,.464,2.792+i*.292,2.817+i*.292,1.02,.024,gold);
    block(0,.54,.265,1.011,.983,.361,light);
    for(const [i,h] of [gold,sand,bronze,deep].entries())
      block(0,.738+i*.029,.239,.906-i*.082,.845-i*.124,.072,h);
    block(0,.277,.991,1.042,1.157,.522,gold);
  });
  stair(.836,.777,.26,.313);
}
function archive(){
  plinth(2.472,1.61,.251);
  block(0,0,.226,2.414,2.217,1.405,glass,.115);
  for(let i=0;i<6;i++){
    const w=2.375+.043*(2-Math.abs(2.5-i)),d=1.521+.021*(2-Math.abs(2.5-i)),y=.243+i*.315+(i>=3?.32:0);
    loft(0,0,[[y,outline(w-.144,d-.107,.135)],[y+.044,outline(w,d,.143),gold],
      [y+.243,outline(w,d,.143),ivory],[y+.271,outline(w-.052,d-.064,.136),light]]);
    backs(()=>{
      block(0,d/2,y+.029,y+.25,1.012,.059,sand,.018);
      for(const s of pair){
        windows(.757*s,d/2+.003,y+.045,y+.241,.499,5,1);
        panel(.423*s,d/2+.031,y+.054,y+.218,.024,gold);
      }
    });
    sides(()=>windows(0,w/2+.002,y+.046,y+.241,.947,9,1));
  }
  backs(()=>{for(let i=-5;i<=5;i++)block(i*.192,.705,1.126,1.516,.056,.065,light)});
  sides(()=>{for(let i=-2;i<=2;i++)block(i*.2,1.108,1.126,1.516,.077,.099,ivory)});
  block(0,0,2.406,2.487,2.255,1.412,light,.135,2.082,1.221);
  block(0,0,2.487,2.526,1.979,1.143,gilt,.114);
  block(0,0,2.526,2.591,1.789,.966,ivory,.094);
  for(const [i,h] of [light,gold,bronze,deep].entries())block(0,.788+.025*i,.072,.414-i*.06,.529-i*.085,.084,h);
  stair(.911,.456,.101,.21,3);
}
function ministry(){
  plinth(2.146,1.57,.711);
  block(0,0,.593,2.635,1.44,1.077,sand,.092,1.308,1.018);
  backs(()=>{
    block(0,.533,.616,2.65,.484,.194,ivory);
    block(0,.516,.664,2.627,1.042,.078,glass);
    for(const s of pair){
      block(s*.519,.524,.621,2.643,.123,.208,light);
      block(s*.332,.527,.623,2.636,.083,.194,ivory);
      windows(s*.414,.561,.744,2.603,.078,1,19);
      panel(s*.274,.557,.74,2.622,.052,glass);
    }
    for(const [i,h] of [light,sand,shade,bronze,deep].entries())block(0,.691+i*.026,.157,.723-i*.092,.912-i*.138,.19,h);
  });
  stair(.886,.625,.166,.312,4);
  sides(()=>{for(const s of pair)block(.27*s,.688,.647,2.648,.103,.146,ivory)});
  block(0,0,2.61,2.923,1.699,1.382,ivory);
  block(0,0,2.923,3.238,1.976,1.504,light);
  block(0,0,3.238,3.476,2.254,1.707,ivory);
  block(0,0,3.476,3.659,2.002,1.581,deep);
  for(const s of pair)block(s*1.012,0,3.475,3.662,.23,1.707,ivory);
  block(0,0,3.659,3.961,2.254,1.707,ivory);
  block(0,0,3.961,3.99,2.217,1.671,gilt);
  backs(()=>block(0,.887,3.411,3.501,.31,.161,brass,0,.414,.178));
}
function base(){
  // Stepped onyx, gilded edge, inset ring of turquoise enamel.
  drum(144,[[0,4.679],[.075,4.803,slate],[.119,4.929,brass],[.18,5.035,gold],
    [.218,5.035,gilt],[.26,4.989,blue],[.273,5.002,gilt],[.284,5.002,brass],[.296,4.985,blue],[.526,4.985,slate],[.539,5.003,brass],[.55,5.003,gilt],[.613,5.05,gold],
    [.673,5.05,brass],[.724,4.99,gilt],[.724,4.827,slate],[.73,4.785,gold],
    [.686,4.74,brass],[.594,4.74,blue],[.594,4.682,lagoon],[.598,4.674,gilt],[.594,4.666,gold],[.594,4.33,lagoon],[.599,4.321,gold],[.594,4.313,gilt],[.594,4.218,lagoon],[.653,4.218,brass],
    [.692,4.275,gilt],[.72,4.275,ivory],[.72,4.103,tile],[.722,4.079,gold],
    [.722,4.039,brass],[.72,4.012,gilt],[.72,3.98,tile]]);
  for(let i=0;i<24;i++)around(i*PI/12,()=>{
    if(i%3===0){
      block(0,4.478,.585,.754,.498,.615,ivory,.034);
      for(const s of pair)block(.235*s,4.478,.738,.797,.064,.647,gold);
      relief([[0,.217],[.242,.407],[0,.611],[-.242,.407]],5.043,.089,gold);
      relief([[0,.282],[.158,.408],[0,.545],[-.158,.408]],5.064,.033,blue);
      relief([[0,.327],[.081,.408],[0,.491],[-.081,.408]],5.096,.04,gem);
    }else{
      panel(0,4.992,.377,.425,.754,brass);
      relief([[0,.301],[.124,.402],[0,.511],[-.124,.402]],5.011,.052,gilt);
    }
    if(i%4===0){
      block(0,2.77,.716,.726,.496,2.549,light);
      for(const s of pair)block(s*.251,2.77,.717,.731,.036,2.56,gold);
    }
  });
  drum(12,[[.716,1.477],[.734,1.477,brass],[.75,1.398,light]]);
}
// Raised mouldings follow the silhouette of each entrance in the source drawings.
function trim(path,z,w,h,depth=w*.71){
  const rails=path.map(([x,y],j)=>{
    const a=path[Math.max(0,j-1)],b=path[Math.min(path.length-1,j+1)];
    const angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
    return outline(w,depth,w*.13).reverse().map(([u,v])=>[x-sin(angle)*u,y+cos(angle)*u,z+v]);
  });
  for(let i=1;i<rails.length;i++)for(let j=0;j<8;j++){
    const n=(j+1)%8;
    face([rails[i-1][j],rails[i-1][n],rails[i][n],rails[i][j]],h);
  }
  face(rails[0].slice().reverse(),h);face(rails.at(-1),h);
}
function nail(x,y,z,r,h=gold,n=12){
  const rim=(size,dep)=>circle(size,n).reverse().map(([u,v])=>[u+x,v+y,z+dep]);
  let last;
  for(const [size,depth] of [[r,-r*.6],[r,r*.17],[r*.78,r*.4],[r*.46,r*.49]]){
    const row=rim(size,depth);
    if(!last)face(row.slice().reverse(),bronze);
    else for(let j=0;j<n;j++){
      const k=(j+1)%n;face([last[j],last[k],row[k],row[j]],h);
    }
    last=row;
  }
  face(last,h);
}
function balustrade(x,z,y,w,t,count){
  for(const [dy,h,d] of [[.015,brass,.019],[t*.53,gold,.009],[t,gilt,.016]])
    block(x,z,y+dy-d*.5,y+dy+d*.5,w+.016,d*1.6,h);
  for(let i=0;i<=count;i++){
    const a=x+w*(i/count-.5),r=i%3?.006:.011;
    drum(8,[[y,r*1.4],[y+t*.16,r,gold],[y+t,r,gold],[y+t+.009,r*1.3,gilt]],a,z);
  }
}
function gate(x,z,y,t,w,n=4,h=bronze){
  const span=w/n;
  for(let i=0;i<n;i++){
    const u=x-w/2+(i+.5)*span;
    block(u,z,y,t,span*.961,.021,h);
    block(u,z+.01,y+.012,t-.016,span*.75,.009,h===gold?brass:glass);
    for(const dy of [.033,t-y-.039])nail(u,y+dy,z+.016,Math.min(.008,span*.11),gold,8);
  }
  for(const s of pair)block(x+s*.014,z+.018,y+.06*(t-y),y+.63*(t-y),.009,.013,gilt);
}
function pier(x,z,y,t,r){
  const h=t-y;
  drum(12,[[y,1.48*r],[y+h*.043,1.48*r,gold],[y+.095*h,r*1.07,light],
    [y+h*.15,r,brass],[t-h*.15,r*.91,ivory],[t-h*.118,r*1.08,gilt],
    [t-h*.09,r*1.08,brass],[t-h*.036,r*1.51,gold],[t,r*1.51,gilt]],x,z);
}
function terrace(w,d,y){
  block(0,0,y,y+.021,w,d,brass,.051);
  block(0,0,y+.021,y+.037,w-.036,d-.036,gilt,.044);
  block(0,0,y+.034,y+.057,w-.086,d-.086,ivory,.036);
  for(const s of pair){
    block(0,s*(d/2-.121),y+.057,y+.06,w-.24,.014,gold);
    block(s*(w/2-.121),0,y+.057,y+.06,.014,d-.24,gold);
  }
}
function templeDetail(){
  for(const a of [0,PI,PI/2,-PI/2])around(a,()=>{
    const side=Math.abs(a)===PI/2;
    const z=side?.949:.71,spacing=side?.257:.288;
    for(const i of (side?[-2,-1,0,1,2]:[-3,-2,-1,1,2,3])){
      const x=i*spacing;
      block(x,z,4.756,4.803,.132,.178,gold,0,.112,.166);
      block(x,z,5.015,5.086,.096,.156,light,0,.153,.177);
      block(x,z,5.062,5.084,.156,.186,gilt);
      block(x,z+.074,4.829,5.013,.018,.012,gold);
    }
    for(let i=side?-2:-3;i<(side?2:3);i++){
      for(const s of pair)block((i+.5)*spacing+s*.033,z-.024,4.756,5.091,.011,.036,brass);
    }
    if(side)return;
    for(const s of pair){
      trim([[s*.22,.79],[s*.21,1.455],[s*.152,1.729],[s*.107,5.692]],.87,.016,gilt);
      trim([[s*.583,.84],[s*.492,4.461]],.579,.052,light,.088);
    }
    trim([[-.152,.49],[-.152,1.397],[0,1.623],[.152,1.397],[.152,.49]],.958,.023,gilt);
    gate(0,.981,.501,1.294,.188,2,bronze);
  });
  block(0,0,4.647,4.694,2.067,1.568,brass,.129);
  block(0,0,4.675,4.697,2.088,1.584,gilt,.126);
  terrace(1.48,1.213,5.202);
  terrace(.358,.303,6.065);
}
function palaceDetail(){
  for(const s of pair){
    trim([[s*.524,.62],[s*.524,2.219],[s*.643,2.482],[s*.643,4.69],[s*.54,5.221]],.68,.016,gilt);
    block(s*.907,.671,.621,5.447,.026,.034,light);
    block(s*.75,.672,5.376,5.414,.27,.029,gold);
    for(let j=0;j<2;j++)block(s*.753,0,5.58+.029*j,5.609+.029*j,.418-.09*j,1.219-.095*j,j?ivory:brass,.058);
    for(let j=0;j<10;j++)block(s*.6,.675,.712+j*.447,.715+j*.447,.114,.004,sand);
  }
  trim([[-.464,2.66],[-.464,4.49],[-.206,4.969],[.206,4.969],[.464,4.49],[.464,2.66]],.528,.028,gilt);
  for(let i=-2;i<=2;i++){
    const y=4.799-Math.max(0,Math.abs(i)-1)*.26;
    block(i*.145,.607,2.7,y-.006,.008,.01,gilt);
    for(let j=1;j<=6;j++)nail(i*.145,2.706+j*.26,.607,.012,gold,8);
  }
  // Splayed gilded ribs curve into the deep window balcony.
  for(let i=-3;i<=3;i++){
    const line=Array.from({length:25},(_,j)=>{
      const u=j/24;
      return [i*(.037+.106*u**3),1.017+u*1.535];
    });
    trim(line,.684-Math.abs(i)*.005,.027,gold,.048);
  }
  block(0,.551,2.674,2.702,1.134,.461,gilt);
  gate(0,.852,.316,.817,.205,2,gold);
  for(const s of pair)trim([[s*.123,.328],[s*.123,.824],[0,.965]],.867,.018,gilt);
}
function forgeDetail(){
  for(const s of pair){
    balustrade(.596*s,.702,1.434,.475,.072,6);
    trim([[.407*s,1.992],[.636*s,2.35],[.403*s,2.35]],.594,.046,light,.084);
    trim([[.413*s,2.754],[.64*s,2.369]],.593,.059,sand,.085);
    trim([[.648*s,1.048],[.807*s,1.333],[.622*s,1.333]],.48,.065,brass,.138);
    block(s*.288,.602,1.472,2.279,.033,.037,bronze);
    block(s*.29,.618,1.512,2.25,.009,.017,brass);
    for(let i=0;i<2;i++)block(s*(.087+i*.041),.768,1.709,2.276,.013,.017,gold);
    for(const y of [2.28,1.852]){
      block(.105*s,.765,y-.047,y+.047,.095,.051,bronze);
      nail(.105*s,y,.792,.032,gold,16);nail(.105*s,y,.808,.013,gilt,8);
    }
    for(const y of [1.459,1.622])block(.216*s,.7,y-.016,y+.016,.081,.099,brass);
    pier(.211*s,.698,1.44,1.645,.03);
  }
  for(let j=-1;j<=1;j++)block(j*.058,.786,1.653,1.806,.043,.039,gold);
  for(const y of [1.465,1.62,1.765])block(0,.773,y,y+.015,y<1.6?.335:.453,.019,bronze);
  for(let i=0;i<3;i++)block(0,.569-i*.018,2.814+i*.064,2.826+i*.064,.499,.028,brass);
  for(const side of pair)around(side*PI/2,()=>{
    block(0,.699,1.406,1.426,1.002,.175,gold);
    balustrade(0,.76,1.42,.952,.063,10);
  });
  block(0,.671,2.754,2.782,.79,.153,light);
  gate(0,.782,.144,.405,.49,6);
  terrace(.676,.798,3.136);
}
function chamberDetail(){
  drum(32,[[7.106,.71],[7.124,.726,brass],[7.149,.721,gilt],[7.17,.71,gold],[7.18,.679,gilt]]);
  drum(32,[[7.662,.753],[7.684,.785,brass],[7.726,.791,gilt],[7.738,.77,gold],[7.76,.74,ivory]]);
  for(let i=0;i<8;i++)around(i*PI/4,()=>{
    for(const s of pair){
      // A folded stone blade with a rolled metal edge continues up to the lantern.
      const tall=i%2===0;
      const pts=[[.335,.28,.998],[.903,.21,.863],[1.321,.146,.792],[tall?5.68:4.71,.095,.609],
        [6.646,.085,.554],[6.76,.093,.56],[6.865,.111,.584],[6.975,.132,.598],[7.122,.182,.643]];
      for(const [mat,w,push] of [[ivory,.079,0],[gold,.014,.047]]){
        loft(0,0,pts.map(([y,x,z],j)=>[y,outline(w,.095-push*1.72,w*.124).map(([a,b])=>[a+x*s,b+z+push]),mat]));
      }
      // Inclined colonnettes stand just outside the widening glazing.
      const shaft=[[7.17,.034,.644,brass],[7.218,.034,.65,gold],[7.241,.023,.651,gilt],
        [7.594,.022,.7,gold],[7.618,.032,.704,gilt],[7.663,.032,.708,brass]];
      loft(0,0,shaft.map(([y,r,z,h])=>[y,circle(r,16).map(([a,b])=>[a+.203*s,b+z]),h]));
      for(const k of [.085,.141])loft(0,0,[[7.181,outline(.013,.031).map(([a,b])=>[a+k*s,.625+b])],
        [7.65,outline(.013,.031).map(([a,b])=>[a+k*s,.683+b]),brass]]);
    }
    block(0,.757,7.219,7.602,.024,.038,gilt,0,.034,.054);
    block(0,.702,7.18,7.246,.112,.154,gilt);
    block(0,.726,7.566,7.656,.153,.167,gold);
    block(0,.735,7.617,7.638,.166,.183,gilt);
    for(const s of pair){
      const top=i%2?4.93:5.87;
      const line=[[1.278,.113,.85],[top-.121,.078,.706],[top,.072,.685]];
      loft(0,0,line.map(([y,x,z])=>[y,outline(.016,.017,.002).map(([a,b])=>[a+s*x,b+z]),gold]));
    }
    for(const [a,b,r,t] of [[8.032,8.243,.418,.377],[8.249,8.438,.319,.272],[8.456,8.65,.226,.194],[8.664,8.84,.124,.108]]){
      for(const k of [-.22,0,.22]){
        loft(0,0,[[a,outline(.018,.049,.004).map(([x,z])=>[x+k*r,z+r*.917])],
          [b,outline(.016,.034,.004).map(([x,z])=>[x+k*t,z+t*.921]),gilt]]);
      }
    }
  });
  for(const [y,r] of [[7.834,.695],[7.993,.56],[8.225,.394],[8.423,.291],[8.63,.213],[8.825,.131]]){
    drum(24,[[y,r*.96],[y+.012,r,brass],[y+.028,r,gilt],[y+.037,r*.94,gold]]);
  }
  drum(24,[[8.842,.111],[8.915,.086,gold],[9.447,.006,gilt],[9.473,.002,gold]]);
  backs(()=>{
    for(const s of pair){
      gate(.189*s,1.099,.342,.586,.226,2,gold);
      trim([[.189*s-.132,.336],[.189*s-.132,.593],[.189*s-.054,.661],[.189*s+.054,.661],[.189*s+.132,.593],[.189*s+.132,.336]],1.096,.019,gilt);
    }
  });
}
function commandDetail(){
  backs(()=>{
    balustrade(0,.563,1.03,.824,.093,9);
    for(const s of pair){
      block(s*.513,.672,.24,.499,.199,.241,sand);
      block(s*.513,.683,.499,.747,.161,.188,light);
      block(s*.513,.68,.743,.787,.186,.212,light,.015,.15,.18);
      windows(.513*s,.782,.551,.713,.098,3,1);
    }
    for(let j=0;j<3;j++){
      block(0,.439,2.902+j*.292,2.916+j*.292,.862,.015,bronze);
      for(let k=-3;k<=3;k++)block(.109*k+.054,.427,2.813+j*.292,3.022+j*.292,.009,.017,gold);
    }
    gate(0,.862,.269,.559,.417,2,glass);
  });
  for(const s of pair){
    for(let i=0;i<3;i++){
      const x=s*(.718-i*.066),y=3.844+i*.156,z=-.365+i*.383;
      block(x,z,y,y+.039,.332,.381,light,.029,.298,.352);
      block(x,z,y+.039,y+.045,.273,.333,gold,.009);
    }
    block(s*.703,.618,.816,4.092,.014,.018,gold);
  }
  block(0,0,3.686,3.718,.916,.784,blue,.048);
  for(let j=-3;j<=3;j++)block(0,j*.085,3.715,3.736,.768,.026,slate);
}
function archiveDetail(){
  for(let i=0;i<6;i++){
    const w=2.375+.043*(2-Math.abs(2.5-i)),d=1.521+.021*(2-Math.abs(2.5-i)),y=.243+i*.315+(i>=3?.32:0);
    for(const dy of [.037,.236])block(0,0,y+dy,y+dy+.014,w+.023,d+.024,dy<.1?gilt:light,.148);
    backs(()=>{
      for(const s of pair){
        for(const x of [.383,.423]){
          block(x*s,d/2+.033,y+.051,y+.227,.012,.014,brass);
          for(const dy of [.062,.215])nail(x*s,y+dy,d/2+.044,.013,gold,8);
        }
      }
      if(i>0)for(let j=-14;j<=14;j++)block(j*.069,.711,y-.043,y+.02,.009,.021,brass);
    });
    sides(()=>{if(i>0)for(let j=-8;j<=8;j++)block(j*.069,1.115,y-.043,y+.02,.009,.018,brass)});
  }
  backs(()=>{for(let i=-5;i<=5;i++)pier(i*.192,.745,1.144,1.511,.043)});
  sides(()=>{for(let i=-2;i<=2;i++)pier(i*.2,1.151,1.144,1.511,.042)});
  gate(0,.907,.095,.215,.228,4);
  terrace(1.721,.897,2.586);
}
function ministryDetail(){
  backs(()=>{
    for(const s of pair){
      for(let i=0;i<19;i++)block(s*.275,.573,.768+i*.096,.794+i*.096,.044,.058,bronze);
      block(s*.585,.56,.699,2.618,.016,.083,sand);
    }
    block(0,.871,3.479,3.502,.405,.221,gold);
    block(0,.981,3.468,3.482,.338,.013,gilt);
    for(let i=-6;i<=6;i++){
      block(i*.158,.854,3.702,3.924,.002,.003,sand);
      for(const y of [3.692,3.92])nail(i*.158+.029,y,.854,.005,shade,8);
    }
    gate(0,.895,.17,.332,.312,2);
  });
  for(const [y,w,d] of [[2.613,1.701,1.387],[2.929,1.979,1.511],[3.241,2.259,1.711]]){
    block(0,0,y-.012,y+.014,w,d,sand);
    block(0,0,y-.022,y-.006,w-.088,d-.092,brass);
  }
  terrace(2.184,1.62,3.983);
}
function baseDetail(){
  // The bridges carry the gold axes across the recessed enamel ring.
  for(let i=0;i<8;i++)around(i*PI/4,()=>{
    for(let j=0;j<7;j++){
      block(0,4.217+j*.087,.752,.765,.401,.082,j%2?ivory:light);
    }
    for(const s of pair){
      for(const z of [4.195,4.755]){
        block(s*.238,z,.766,.877,.093,.092,brass,.012,.079,.079);
        block(s*.238,z,.861,.893,.106,.106,gilt,.015);
        drum(8,[[.892,.049],[.91,.039,lagoon],[.925,.013,gem]],s*.238,z);
      }
      for(const y of [.805,.849])block(s*.238,4.475,y,y+.012,.018,.558,gold);
    }
  });
  for(let i=0;i<24;i++)around(i*PI/12,()=>{
    const large=i%3===0;
    for(const s of pair){
      for(const y of [.307,.507]){
        const end=large?.196:.104;
        block((.62+end)*.5*s,4.985,y,y+.01,.62-end,.021,gold);
        nail(s*.575,y+.005,5,.021,brass,8);
      }
      const a=large?.297:.212;
      trim([[s*a,.344],[s*(a+.066),.408],[s*a,.472]],5.002,.017,gilt);
      block(s*.511,4.972,.393,.419,.205,.048,brass);
    }
    if(large){
      const shape=[[0,.307],[.108,.408],[0,.509],[-.108,.408]];
      const ring=shape.map(([x,y])=>[x,y,5.093]);
      for(let j=0;j<4;j++)face([ring[j],ring[(j+1)%4],[.012,.415,5.151]],j%2?gem:lagoon);
    }
    for(let k=-2;k<=2;k++){
      const a=k*.049;
      const r=4.895;
      block(r*sin(a),r*cos(a),.724,.73,.02,k===0?.113:.051,k===0?gilt:gold);
    }
  });
  for(let i=0;i<6;i++)around(i*PI/3,()=>{
    for(let j=0;j<10;j++){
      block(0,1.655+j*.249,.722,.731,.441,.241,j%2?ivory:light);
    }
  });
}

export function makeSolatorin(){
  const mat=materials(), city=new T.Group();city.name='Солаторин';
  // id, builder, x, z, heading in degrees, ground level
  for(const [id,build,x,z,a,y] of [
    [0,base,0,0,0,0],[1,temple,-1.706,-2.31,-11],[2,palace,1.706,-2.31,11],
    [3,workshops,-1.448,2.495,-12],[4,chamber,0,0,0,.75],
    [5,command,-3.094,0,-29],[6,archive,1.534,2.421,12],[7,ministry,3.047,0,29]
  ]){
    start();
    build();
    [baseDetail,templeDetail,palaceDetail,forgeDetail,chamberDetail,commandDetail,archiveDetail,ministryDetail][id]();
    city.add(finish(id,mat,x,z,a,y));
  }
  return city;
}
