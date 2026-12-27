// Orthographic decal for each review area. The saved frame is in map units.
// A depth pass from the drawing angle keeps the ink off hidden surfaces,
// including the ground underneath Arklav's overhangs.
function areaLayer({scene,renderer,model,base,camera,sea}){
  const layers=new Map();
  const vertexShader=`
    varying vec3 world;
    void main(){
      vec4 p=modelMatrix*vec4(position,1.);
      world=p.xyz;
      gl_Position=projectionMatrix*viewMatrix*p;
    }`;
  const depthMaterial=new THREE.ShaderMaterial({
    side:THREE.DoubleSide,vertexShader,
    fragmentShader:`
    varying vec3 world;
    void main(){
      if(world.y<-.001)discard;
      float z=floor(gl_FragCoord.z*16777215.);
      gl_FragColor=vec4(floor(z/65536.),mod(floor(z/256.),256.),mod(z,256.),255.)/255.;
    }`
  });
  const sources=[];
  model.traverse(o=>{if(o.isMesh)sources.push(o)});
  const bounds=new THREE.Vector4(data.x0,data.z0,data.x0+data.width,data.z0+data.depth);
  function paint(area){
    const {path,position,rotation,width,height,water}=area;
    const projector=new THREE.OrthographicCamera(-width/2,width/2,height/2,-height/2,.1,6000);
    projector.position.fromArray(position);
    projector.quaternion.fromArray(rotation);
    projector.updateMatrixWorld();
    const scale=THREE.MathUtils.clamp(Math.max(width,height)*area.zoom*2,192,768)/Math.max(width,height);
    const w=Math.max(16,Math.round(scale*width)),h=Math.max(16,Math.round(scale*height));
    const mask=document.createElement('canvas');
    mask.width=w;mask.height=h;
    const ctx=mask.getContext('2d',{willReadFrequently:true});
    ctx.beginPath();
    for(const [u,v] of path)ctx.lineTo(u*w,v*h);
    ctx.closePath();
    ctx.fillStyle='rgba(255,168,45,.28)';
    ctx.fill('evenodd');
    // Reopening a saved area doesn't need a CPU copy of its mask.
    let ink=area.outline?null:ctx.getImageData(0,0,w,h).data;
    const edge=THREE.MathUtils.clamp(2.35*scale/area.zoom,3,11);
    ctx.strokeStyle='#8c401c';ctx.lineJoin='round';ctx.lineWidth=edge*1.85;ctx.stroke();
    ctx.strokeStyle='#ffe2a1';ctx.lineWidth=edge;ctx.stroke();

    // Share GPU geometry buffers with the preview. Only decal textures
    // and materials belong to this layer.
    const pass=new THREE.Scene();
    pass.background=new THREE.Color(0xffffff);
    const group=new THREE.Group();
    pass.add(group);
    for(const source of water?[...sources,base]:sources){
      const o=new THREE.Mesh(source.geometry,depthMaterial);
      o.matrixAutoUpdate=false;
      o.matrix.copy(source.matrixWorld);
      o.renderOrder=10;
      group.add(o);
    }
    const target=new THREE.WebGLRenderTarget(w,h,{
      minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter
    });
    const previous=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(target);
      renderer.render(pass,projector);
    }finally{renderer.setRenderTarget(previous)}
    const texture=new THREE.CanvasTexture(mask);
    const matrix=new THREE.Matrix4().multiplyMatrices(projector.projectionMatrix,projector.matrixWorldInverse);
    const material=new THREE.ShaderMaterial({
      vertexShader,transparent:true,side:THREE.DoubleSide,forceSinglePass:true,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,depthWrite:false,
      uniforms:{mask:{value:texture},front:{value:target.texture},frame:{value:matrix},
        tolerance:{value:Math.max(.055,.91/scale)/5999.9},bounds:{value:bounds}},
      fragmentShader:`
        uniform sampler2D mask,front;
        uniform mat4 frame;
        uniform float tolerance;
        uniform vec4 bounds;
        varying vec3 world;
        void main(){
          vec3 q=(frame*vec4(world,1.)).xyz*.5+.5;
          float bias=tolerance+min(.0005,fwidth(q.z)*.55);
          if(world.y<-.001||any(lessThan(world.xz,bounds.xy))||any(greaterThan(world.xz,bounds.zw)))discard;
          if(any(lessThan(q.xy,vec2(0.)))||any(greaterThan(q.xy,vec2(1.))))discard;
          float depth=dot(texture2D(front,q.xy).rgb,vec3(65536.,256.,1.))*(255./16777215.);
          if(q.z>depth+bias)discard;
          gl_FragColor=texture2D(mask,q.xy);
        }`
    });
    for(const o of group.children)o.material=material;
    scene.add(group);
    return {group,water,dispose(){
      scene.remove(group);texture.dispose();target.dispose();material.dispose();
    },sample(){
      // One GPU readback when creating a note. No raycast per pointer move.
      const bytes=new Uint8Array(w*h*4);
      renderer.readRenderTargetPixels(target,0,0,w,h,bytes);
      function surface(u,v){
        const i=Math.min(w-1,Math.floor(u*w)),j=Math.min(h-1,Math.floor(v*h));
        const k=(i+(h-1-j)*w)*4;
        const depth=(bytes[k]*65536+bytes[k+1]*256+bytes[k+2])/16777215;
        if(depth===1)return null;
        const p=new THREE.Vector3((i+.5)*2/w-1,1-(j+.5)*2/h,depth*2-1).unproject(projector);
        p.y=Math.max(0,p.y);
        return p.x<bounds.x||p.z<bounds.y||p.x>bounds.z||p.z>bounds.w?null:p;
      }
      // Pick an interior point even when the centroid falls outside a
      // concave lasso. Keep true map coordinates for handoff via chat.
      let anchor=null,best=Infinity;
      for(let j=0;j<h;j+=2)for(let i=0;i<w;i+=2){
        if(!ink[(i+w*j)*4+3])continue;
        const score=(i-w/2)**2+(j-h/2)**2;
        if(score>=best)continue;
        const p=surface(i/w,j/h);
        if(p){anchor=p;best=score}
      }
      ink=null;
      if(!anchor)return null;
      const round=v=>Math.round(v*100)/100;
      area.outline=path.map(([u,v])=>{
        let p=surface(u,v);
        if(!p){
          // A stroke around an island may cross the blank background.
          // Its off-land vertices are recorded at sea level.
          p=new THREE.Vector3(2*u-1,1-2*v,0).unproject(projector);
          const dir=projector.getWorldDirection(new THREE.Vector3());
          p.addScaledVector(dir,-p.y/dir.y);
        }
        return [round(p.x),round(p.z),round(p.y)];
      });
      return anchor;
    }};
  }

  function create(id,stroke){
    const xs=stroke.map(p=>p.x),ys=stroke.map(p=>p.y);
    const left=Math.min(...xs)-6,top=Math.min(...ys)-6;
    const width=Math.max(...xs)+6-left,height=Math.max(...ys)+6-top;
    if(Math.min(width,height)<20)return null;
    // Simplify bends in screen space before transforming into map units.
    const keep=new Set([0,stroke.length-1]);
    function simplify(start,end){
      const a=stroke[start],b=stroke[end],dx=b.x-a.x,dy=b.y-a.y;
      let error=Math.max(1.6,Math.max(width,height)*.006),at=-1;
      for(let i=start+1;i<end;i++){
        const x=stroke[i].x-a.x,y=stroke[i].y-a.y;
        const t=THREE.MathUtils.clamp((dx*x+dy*y)/(dx*dx+dy*dy||1),0,1);
        const d=Math.hypot(x-dx*t,y-dy*t);
        if(d>error){error=d;at=i}
      }
      if(at<0||keep.size>=96)return;
      keep.add(at);simplify(start,at);simplify(at,end);
    }
    simplify(0,stroke.length-1);
    const path=stroke.filter((p,i)=>keep.has(i)).map(p=>[(p.x-left)/width,(p.y-top)/height]);
    if(path.length<3)return null;
    if(Math.hypot((path[0][0]-path.at(-1)[0])*width,(path[0][1]-path.at(-1)[1])*height)<1)path.pop();
    if(path.length<3)return null;
    const origin=new THREE.Vector3((left+width/2-innerWidth/2)/camera.zoom,
      (innerHeight/2-top-height/2)/camera.zoom,0).applyMatrix4(camera.matrixWorld);
    const area={position:origin.toArray(),rotation:camera.quaternion.toArray(),path,
      width:width/camera.zoom,height:height/camera.zoom,zoom:camera.zoom,water:!!sea.value};
    const layer=paint(area),p=layer.sample();
    if(!p){layer.dispose();return null}
    layers.set(id,layer);
    return {p,area};
  }
  function sync(notes){
    const active=new Set();
    for(const {id,area} of notes){
      if(!area)continue;
      active.add(id);
      if(!layers.has(id))layers.set(id,paint(area));
    }
    for(const [id,layer] of layers)if(!active.has(id)){
      layer.dispose();layers.delete(id);
    }
    update();
  }
  function update(){
    for(const {group,water} of layers.values()){
      if(water)group.children.at(-1).visible=!!sea.value;
    }
  }
  return {create,sync,update};
}
