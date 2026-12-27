// Bundle the study like the other terrain previews. No server or CDN needed.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const local = file => resolve(import.meta.dirname, file);
const read = file => readFile(local(file), 'utf8');
const three = '../solatorin/node_modules/three/';
const imports = {};
function moduleURL(source) {
  return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
}
for (const [id, file] of Object.entries({
  three:'build/three.module.min.js',
  orbit:'examples/jsm/controls/OrbitControls.js',
  gltf:'examples/jsm/loaders/GLTFLoader.js',
  geometry:'examples/jsm/utils/BufferGeometryUtils.js',
  meshopt:'examples/jsm/libs/meshopt_decoder.module.js',
})) {
  imports[id] = moduleURL((await read(three + file)).replace("'../utils/BufferGeometryUtils.js'", "'geometry'"));
}
for (const [id,file] of Object.entries({
  sculpt:'../../js/sculpt.mjs', lens:'../../js/depth-of-field.js', shore:'shore.js', resin:'resin.js',
  'resin-core':'../../js/resin.js', 'seabed':'../../js/seabed.js',
})) imports[id] = moduleURL((await read(file)).replace("'./sculpt.mjs?v=20261226b'", "'sculpt'"));

const src = await readFile(local('../../assets/map/continents/solatorin.glb'));
const main = await read('main.js');
const license = await read(three + 'LICENSE');
const html = (await read('page.html')).replace('/*LICENSE*/', () => license)
  .replace('/*IMPORTS*/', () => JSON.stringify({ imports }))
  .replace('/*MAIN*/', () => main).replace('/*GLB*/', () => src.toString('base64'));
await mkdir(local('../../preview/resin'), {recursive:true});
await writeFile(local('../../preview/resin/index.html'), html);
