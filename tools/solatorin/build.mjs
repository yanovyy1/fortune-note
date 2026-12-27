import {ruins} from './ruins.mjs';
import {lake,water} from './iisai.mjs';
import { build } from './export.mjs';
import * as geography from './geography.mjs';
import { terrain,stone } from './sculpt.mjs';
import { textures } from './pigment.mjs';

const {locations}=geography;
const temple=locations.find(l=>l.id==='sunken-temple');
const trail=locations.find(l=>l.id==='thousand-knots');
const views={
  main:["Общий вид",0,19.5],north:["Сверху",0,89.99],
  peak:["Вершины",-19,28,234,524,24,206,173],
  plain:["Плато",32,24,289,597,13,205,127],
  lake:["Иисай",39,48,lake.x+1,lake.y,10,62,41],
  temple:["Храм",36,42,temple.x,temple.y,7,48,32],
  trail:["Тропа",29,44,trail.x-10,trail.y-23,7,93,65],
  bay:["Бухта",16,26,372,755,5,222,128]
};
await build({slug:'solatorin',name:'Solatorin',title:'Солаторин',
  geography,geometry:[terrain,[...stone,...ruins],water],textures,views,lake,
  light:{target:[364,0,635],position:[-391,930,150],span:[560,310]}});
