// The viewer undoes the GLB world transform. Store map x/y, not pixels
// or triangle indices, so a comment also survives a terrain rebuild.
function setupReview({$,camera,controls,model,base,choose,schedule,scene,renderer,sea}){
  const button=$('#review'),bar=$('#notes'),list=$('#noteList'),pins=$('#pins');
  const form=$('#editor'),input=$('#comment'),canvas=$('canvas');
  const key='fortune-note:review:v1:'+data.slug;
  const ray=new THREE.Raycaster(),down=new THREE.Vector3(0,-1,0);
  let notes=[],enabled=false,draft=null,next=1,tap=null,noticeTimer,visibilityTimer;
  let stored=true;
  const points=new Map();
  const areas=areaLayer({scene,renderer,model,base,camera,sea});
  const lasso=$('#lasso'),path=lasso.querySelector('path');
  let areaMode=false,stroke=null;
  function tool(area){
    cancelStroke();
    areaMode=area;
    $('#pointTool').setAttribute('aria-pressed',String(!area));
    $('#areaTool').setAttribute('aria-pressed',String(area));
    document.body.classList.toggle('drawing',area);
    $('#hint').textContent=area?'Обведите участок и отпустите. Esc — отмена.':
      'Нажмите на карту, чтобы поставить точку';
    expand(false);
  }
  $('#pointTool').onclick=()=>tool(false);
  $('#areaTool').onclick=()=>tool(true);
  function notify(message){
    clearTimeout(noticeTimer);
    const el=$('#feedback');
    el.textContent=message;
    el.hidden=false;
    noticeTimer=setTimeout(()=>el.hidden=true,3200);
  }
  try{
    const saved=JSON.parse(localStorage.getItem(key)||'null');
    if(saved){
      notes=saved.notes;
      next=saved.next;
    }
  }catch{stored=false}
  function persist(){
    try{
      localStorage.setItem(key,JSON.stringify({notes,next}));
      stored=true;
    }catch{
      stored=false;
      notify('Нет доступа к хранилищу. Скопируйте правки перед закрытием.');
    }
  }
  function expand(open){
    list.hidden=!open;
    $('#listToggle').setAttribute('aria-expanded',String(open));
  }
  function point(note){
    if(!points.has(note.id)){
      const pos=new THREE.Vector3(note.x,note.height,note.y);
      // Snap old anchors to the new surface only when reopening the file.
      ray.set(new THREE.Vector3(note.x,200,note.y),down);
      // On an overhang the same x/y can mean the tip, underside or ground.
      const hits=ray.intersectObject(model,true);
      const closest=hits.reduce((best,hit)=>
        Math.abs(hit.point.y-note.height)<Math.abs(best.point.y-note.height)?hit:best,hits[0]);
      pos.y=Math.max(0,closest?.point.y||0);
      points.set(note.id,pos);
    }
    return points.get(note.id);
  }
  function refresh(){
    pins.replaceChildren();
    $('#entries').replaceChildren();
    $('#count').textContent=notes.length||'';
    bar.hidden=!enabled||!!draft;
    pins.hidden=!enabled;
    const shown=draft?.id===next?[...notes,draft]:notes;
    areas.sync(enabled?shown:[]);
    schedule();
    $('#listToggle').hidden=$('#copy').hidden=!notes.length;
    $('#storage').textContent=stored?'Сохранено в этом браузере':'Только до закрытия страницы';
    expand(false);
    if(!enabled)return;
    for(const note of shown){
      const pin=document.createElement('button');
      pin.className='pin';
      pin.classList.toggle('region',!!note.area);
      pin.classList.toggle('selected',draft?.id===note.id);
      pin.title='№ '+note.id+' · '+(note.text||'Новая правка');
      pin.setAttribute('aria-label',pin.title);
      const num=document.createElement('span');
      num.textContent=note.id;
      pin.append(num);
      pin.anchor=point(note);
      pin.onclick=()=>edit(note);
      pins.append(pin);
      const row=document.createElement('button');
      const badge=num.cloneNode(true);
      badge.className='number';
      row.append(badge,document.createTextNode((note.area?'Область · ':'')+note.text));
      row.onclick=()=>{
        // Keep the original viewing angle but centre the selected point.
        if(note.direction){
          if(note.area?.water&&!sea.value)$('#water').click();
          choose('');
          controls.target.copy(pin.anchor);
          camera.position.copy(pin.anchor).addScaledVector(new THREE.Vector3(...note.direction),2000);
          camera.zoom=THREE.MathUtils.clamp(note.zoom,controls.minZoom,controls.maxZoom);
          camera.updateProjectionMatrix();
          controls.update();
          camera.updateMatrixWorld();
        }
        edit(note);
      };
      $('#entries').append(row);
    }
  }
  function screen(p){
    const v=p.clone().project(camera);
    return {x:(1+v.x)*innerWidth/2,y:(1-v.y)*innerHeight/2};
  }
  function placeEditor(){
    if(!draft)return;
    const {x,y}=screen(point(draft)),w=form.offsetWidth,h=form.offsetHeight;
    const vw=window.visualViewport;
    const left=vw?.offsetLeft||0,top=vw?.offsetTop||0;
    const width=vw?.width||innerWidth,height=vw?.height||innerHeight;
    const beside=x+w+38<left+width||x-w-38>left;
    const u=beside?(x+w+38<left+width?x+26:x-w-26):x-w/2;
    const v=beside?y-h/2:y+20+h<height+top-8?y+20:y-h-54;
    form.style.left=Math.max(left+12,Math.min(left+width-w-12,u))+'px';
    form.style.top=Math.max(top+8,Math.min(top+height-h-8,v))+'px';
  }
  function draw(){
    clearTimeout(visibilityTimer);
    if(!enabled)return;
    for(const pin of pins.children){
      const {x,y}=screen(pin.anchor);
      pin.style.left=x+'px';
      pin.style.top=y+'px';
      pin.hidden=x<0||y<0||x>innerWidth||y>innerHeight;
    }
    placeEditor();
    // Test occlusion once the camera settles, outside the orbit render loop.
    visibilityTimer=setTimeout(()=>{
      if(!enabled)return;
      for(const pin of pins.children){
        if(pin.hidden||pin.classList.contains('selected'))continue;
        ray.setFromCamera(pin.anchor.clone().project(camera),camera);
        const hit=ray.intersectObject(model,true)[0];
        if(hit && hit.distance+.12<ray.ray.origin.distanceTo(pin.anchor))pin.hidden=true;
      }
    },130);
  }
  function edit(note){
    if(draft){input.focus();return}
    tool(false);
    draft=note;
    input.value=note.text;
    $('#save').disabled=!input.value.trim();
    $('#remove').hidden=note.id===next;
    $('#noteTitle').textContent=(note.area?'Область № ':'Правка № ')+note.id;
    $('#coords').textContent='X '+note.x.toFixed(2)+' · Y '+note.y.toFixed(2);
    form.hidden=false;
    refresh();
    placeEditor();
    input.focus({preventScroll:true});
  }
  function close(){
    if(draft?.id===next)points.delete(next);
    draft=null;
    form.hidden=true;
    refresh();
  }
  function toggle(){
    if(draft && input.value.trim()!==draft.text && !confirm('Закрыть без сохранения изменений?'))return;
    enabled=!enabled;
    tool(false);
    tap=null;
    button.setAttribute('aria-pressed',String(enabled));
    document.body.classList.toggle('reviewing',enabled);
    close();
  }
  button.onclick=toggle;
  window.visualViewport?.addEventListener('resize',placeEditor);
  window.visualViewport?.addEventListener('scroll',placeEditor);
  $('#listToggle').onclick=()=>expand(list.hidden);
  $('#cancel').onclick=close;
  $('#remove').onclick=()=>{
    if(!confirm('Удалить правку № '+draft.id+'?'))return;
    points.delete(draft.id);
    notes=notes.filter(n=>n.id!==draft.id);
    persist();close();
  };
  input.oninput=()=>$('#save').disabled=!input.value.trim();
  form.onsubmit=e=>{
    e.preventDefault();
    if(!input.value.trim())return;
    draft.text=input.value.trim();
    if(draft.id===next){notes.push(draft);next++}
    persist();close();
  };
  addEventListener('keydown',e=>{
    if(!enabled||e.isComposing)return;
    if(e.key==='Escape'){
      if(areaMode)tool(false);
      else if(draft)close();
      else if(!list.hidden)expand(false);
      else toggle();
    }
    if(draft && (e.ctrlKey||e.metaKey) && e.key==='Enter')form.requestSubmit();
  });

  function addNote(p,area){
    points.set(next,p);
    edit({id:next,x:p.x,y:p.z,height:Math.max(0,p.y),text:'',area,
      direction:camera.position.clone().sub(controls.target).normalize().toArray(),zoom:camera.zoom});
  }
  function cancelStroke(){
    if(!stroke)return;
    const {id}=stroke;
    stroke=null;
    controls.enabled=true;
    if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    lasso.setAttribute('hidden','');
    path.removeAttribute('d');
  }
  // Capture before OrbitControls so normal drags continue to rotate in
  // point mode and a stroke cannot also move the projection camera.
  canvas.addEventListener('pointerdown',e=>{
    if(!areaMode||!enabled||draft)return;
    if(!e.isPrimary||stroke){e.stopImmediatePropagation();cancelStroke();return}
    if(e.button!==0)return;
    e.stopImmediatePropagation();
    tap=null;expand(false);
    controls.enabled=false;
    canvas.setPointerCapture(e.pointerId);
    stroke={id:e.pointerId,points:[{x:e.clientX,y:e.clientY}]};
    path.setAttribute('d','M'+e.clientX+' '+e.clientY);
    lasso.removeAttribute('hidden');
  },true);
  canvas.addEventListener('pointermove',e=>{
    if(e.pointerId!==stroke?.id)return;
    const p=stroke.points.at(-1);
    if(Math.hypot(e.clientX-p.x,e.clientY-p.y)<2)return;
    stroke.points.push({x:e.clientX,y:e.clientY});
    path.setAttribute('d','M'+stroke.points.map(p=>p.x+' '+p.y).join('L')+'Z');
  });
  canvas.addEventListener('pointerup',e=>{
    if(e.pointerId!==stroke?.id)return;
    const samples=stroke.points;
    samples.push({x:e.clientX,y:e.clientY});
    cancelStroke();
    const result=areas.create(next,samples);
    if(result)addNote(result.p,result.area);
    else notify('Обведите участок суши или включите «Море» для воды');
  },true);
  for(const name of ['pointercancel','lostpointercapture'])canvas.addEventListener(name,e=>{
    if(e.pointerId===stroke?.id)cancelStroke();
  });
  addEventListener('blur',cancelStroke);
  addEventListener('resize',cancelStroke);
  controls.addEventListener('change',cancelStroke);

  // OrbitControls captures pointers. Reject drags, secondary buttons
  // and every pointer in a multi-touch gesture, including the last finger.
  canvas.addEventListener('pointerdown',e=>{
    tap=enabled&&e.isPrimary&&e.button===0?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
  });
  canvas.addEventListener('pointermove',e=>{
    if(tap&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>5)tap=null;
  });
  canvas.addEventListener('pointercancel',()=>tap=null);
  canvas.addEventListener('pointerup',e=>{
    const start=tap;
    tap=null;
    if(!enabled||start?.id!==e.pointerId||e.button!==0)return;
    if(draft){notify('Сохраните правку или нажмите «Отмена»');return}
    if(!list.hidden){expand(false);return}
    ray.setFromCamera(new THREE.Vector2(2*e.clientX/innerWidth-1,1-2*e.clientY/innerHeight),camera);
    const hit=ray.intersectObject(model,true)[0];
    const p=hit?.point.y>=0?hit.point:ray.intersectObject(base)[0]?.point;
    if(!p||p.x<data.x0||p.x>data.x0+data.width||p.z<data.z0||p.z>data.z0+data.depth||
       (p.y<.001&&!document.body.classList.contains('sea'))){
      notify('Выберите поверхность материка или включите «Море»');
      return;
    }
    addNote(p);
  });
  $('#copy').onclick=async()=>{
    const text=[data.title+' · Правки',...notes.map(n=>{
      const place='(x='+n.x.toFixed(2)+', y='+n.y.toFixed(2)+', высота='+n.height.toFixed(2)+')';
      const outline=n.area?'\nКонтур (x, y, высота) '+JSON.stringify(n.area.outline):'';
      return '№ '+n.id+(n.area?' · Область ':' ')+place+' — '+n.text+outline;
    })].join('\n');
    try{
      await navigator.clipboard.writeText(text);
      notify('Правки скопированы. Вставьте их в чат.');
    }catch{
      const field=document.createElement('textarea');
      field.value=text;document.body.append(field);field.select();
      let copied=false;
      try{copied=document.execCommand('copy')}catch{}
      field.remove();
      if(copied)notify('Правки скопированы');
      else{expand(true);notify('Буфер обмена недоступен. Скачайте JSON.')}
    }
  };
  $('#download').onclick=()=>{
    const blob=new Blob([JSON.stringify({continent:data.slug,notes},null,2)],{type:'application/json'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=data.slug+'-review.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  refresh();
  return {draw,update:areas.update};
}
