// Local-only launcher for the self-contained continent previews.
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';

const names={arklav:'Арклав',corpes:'Корпес',solatorin:'Солаторин'};
const input=process.argv[2]?.trim().toLowerCase();
const slug=Object.keys(names).find(id=>input===id||input===names[id].toLowerCase());
if(!slug){
  console.error('Укажите материк. Например, node tools/review.mjs Арклав');
  console.error(Object.values(names).join(' · '));
  process.exitCode=1;
}else{
  const page=new URL('../preview/'+slug+'/index.html',import.meta.url);
  const model=new URL(slug+'.glb',page);
  const html=await readFile(page,'utf8');
  const data=JSON.parse(html.match(/^const data=(.*);$/m)[1]);
  if(data.slug!==slug || !Buffer.from(data.glb,'base64').equals(await readFile(model))){
    throw new Error('Превью и GLB расходятся. Сверьте версии перед разметкой.');
  }
  page.hash='review';
  console.log(page.href);
  if(!process.argv.includes('--check')){
    execFileSync(process.platform==='darwin'?'open':'xdg-open',[page.href]);
  }
}
