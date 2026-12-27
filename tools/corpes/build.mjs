import {build} from '../solatorin/export.mjs';
import * as geography from './geography.mjs';
import {terrain,stone} from './sculpt.mjs';
import {textures} from './pigment.mjs';

const views={
  main:['Общий вид',0,55],north:['Сверху',0,89.99],
  peak:['Железные горы',-10,32,673,227,29,211,137],
  plain:['Долина',-23,21,627,274,10,282,149],
  west:['Западный мыс',-33,49,463,333,10,157,126],
  bay:['Бухта',29,52,727,355,5,142,95]
};
await build({slug:'corpes',name:'Corpes',title:'Корпес',geography,
  geometry:[terrain,stone],textures,views,mineralMap:3,
  light:{target:[645,0,290],position:[-232,881,-86],span:[285,265]}});
