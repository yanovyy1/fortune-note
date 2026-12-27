import {build} from '../solatorin/export.mjs';
import * as geography from './geography.mjs';
import {terrain,stone} from './sculpt.mjs';
import {textures} from './pigment.mjs';

const views={
  main:['Общий вид',-27,28],north:['Сверху',0,89.99],
  peak:['Гребень',-13,15,1078,523,27,173,100],
  city:['Столица',-24,28,1042,646,20,156,102],
  east:['Скалы',-11,23,1085,703,17,158,99],
  canyon:['Каньон',33,54,1019,835,10,187,145],
  islands:['Острова',-41,34,929,848,6,229,136],
  steppe:['Степь',-25,35,943,622,6,175,114]
};
await build({slug:'arklav',name:'Arklav',title:'Арклав',geography,
  geometry:[terrain,stone],textures,views,
  light:{target:[997,0,698],position:[90,932,649],span:[438,397]}});
