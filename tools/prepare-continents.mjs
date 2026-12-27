// Promote only the requested approved previews to the static site's assets.
// Each coastline was baked with its own terrain (including the bay at Corpes).
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import {ROOT,loadConfig} from './map-source.mjs';

const config=await loadConfig();
const directory=path.join(ROOT,config.continents);
const names=['solatorin','corpes','arklav'];
const requested=process.argv.slice(2);
const selected=requested.length?requested:names;
assert(selected.every(id=>names.includes(id)),'Expected solatorin, corpes or arklav');
const {worldSize}=JSON.parse(await fs.readFile(path.join(ROOT,config.heightmapMeta)));
const sea=config.seaLevel*config.heightScale;
const version=bytes=>createHash('sha256').update(bytes).digest('hex').slice(0,12);
const files=new Map();
const manifest={worldSize,sea,continents:[]};
const previous=names.every(id=>selected.includes(id))?null:
  JSON.parse(await fs.readFile(path.join(directory,'manifest.json')));
for(const id of names){
  if(!selected.includes(id)){
    const entry=previous.continents.find(item=>item.id===id);
    assert(entry&&previous.worldSize===worldSize&&previous.sea===sea);
    for(const ext of ['glb','jpg']){
      assert.equal(version(await fs.readFile(path.join(directory,id+'.'+ext))),entry[ext]);
    }
    manifest.continents.push(entry);
    continue;
  }
  const src=path.join(ROOT,'preview',id);
  const bytes=await fs.readFile(path.join(src,id+'.glb'));
  const html=await fs.readFile(path.join(src,'index.html'),'utf8');
  const data=JSON.parse(html.match(/^const data=(.*);$/m)[1]);
  assert(data.slug===id&&bytes.equals(Buffer.from(data.glb,'base64')),id+' preview out of sync');
  assert.equal(data.scale,worldSize/config.width);
  assert.equal(data.origin,config.width/2);
  assert.equal(data.sea,sea);
  const coast=Buffer.from(data.coast,'base64');
  files.set(id+'.glb',bytes);
  files.set(id+'.jpg',coast);
  const {x0,z0,width,depth}=data;
  manifest.continents.push({id,glb:version(bytes),jpg:version(coast),bounds:[x0,z0,width,depth]});
}
files.set('manifest.json',JSON.stringify(manifest,null,2)+'\n');
await fs.mkdir(directory,{recursive:true});
for(const [name,bytes] of files)await fs.writeFile(path.join(directory,name),bytes);
console.log('Prepared',selected.join(', '),'in',config.continents);
