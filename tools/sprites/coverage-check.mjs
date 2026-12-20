// Automated coverage check vs real config. Run: node tools/sprites/coverage-check.mjs
import {readFileSync, existsSync} from 'fs';
import {CIV_UNIT_TYPES} from '../../js/config/civUnits.js';
const manifest=JSON.parse(readFileSync(new URL('../../assets/unit-sprites/manifest.json',import.meta.url),'utf8'));
const STONE=new Set(['villager','clubman','spearman','stone_age_archer','oldman','shaman','chieftain']);
function has(id,era){ if(STONE.has(id)&&era===0)return true; if(manifest.types[id])return true; const b=era>=3?'@medieval':era>=1?'@bronze':''; if(b&&manifest.types[id+b])return true; return Object.keys(manifest.types).some(function(k){return k.startsWith(id+'@')}); }
let failures=[]; let checked=0;
for(const u of CIV_UNIT_TYPES){checked++; if(!has(u.id,u.eraMin||0))failures.push(u.id+'@era'+u.eraMin+' missing');}
for(const id of ['villager','clubman','spearman'])for(const era of [1,3]){checked++; const k=id+'@'+(era>=3?'medieval':'bronze'); if(!manifest.types[k])failures.push(k+' missing');}
for(const ent of Object.entries(manifest.types)){ const k=ent[0],e=ent[1];
 if(!existsSync(new URL('../../assets/unit-sprites/'+e.file,import.meta.url)))failures.push(k+' file missing');
 for(const poses of Object.values(e.frames||{}))for(const frames of Object.values(poses))for(const f of frames){ if(f.x<0||f.y<0||f.x+e.cellW>e.sheetW||f.y+e.cellH>e.sheetH)failures.push(k+' frame OOB '+f.x+','+f.y); }
 if(!(e.pivotX>=0&&e.pivotX<=e.cellW&&e.pivotY>=0&&e.pivotY<=e.cellH))failures.push(k+' pivot OOB');
}
console.log('checked='+checked+' manifestTypes='+Object.keys(manifest.types).length+' failures='+failures.length);
failures.forEach(function(f){console.log('FAIL '+f)});
process.exit(failures.length?1:0);
