/**
 * Runtime atlas for unit types WITHOUT a final SPRITE/raster sheet (T3b).
 * Never serves Stone SPRITE-covered ids in Stone era (villager/clubman/spearman/
 * stone_age_archer/oldman/shaman/chieftain) — those keep their SPRITE sheets.
 * Assets are offline sprite sheets under assets/sprites/units/ (see that folder's manifest). Team colour baked
 * magenta; retint cached per sheet+team with a strict LRU bound (see stats).
 * Splash/fallback: getAtlasUnitSprite is SYNC after preload (canvas already decoded).
 * Async variant getAtlasUnitSpriteAsync kept for tests/tools.
 */
const STONE_COVERED = new Set(['villager','clubman','spearman','stone_age_archer','oldman','shaman','chieftain']);
const MAX_TINTED_FRAMES = 4096; const MAX_TINT_BYTES = 192*1024*1024; const MAX_TEAM_COLORS = 16;
let tintBytes=0;
let manifest=null, manifestUrl=null, loadPromise=null, ready=false, loadError=null;
const sheets=new Map(); // key -> {entry,img(Image|canvas),canvas}
const tinted=new Map(); // key|color -> canvas (LRU, bounded)
const teamColorsSeen=new Set();
function defaultManifestUrl(){ try{return new URL('assets/sprites/units/manifest.json', document.baseURI).href;}catch{return new URL('../../../assets/sprites/units/manifest.json', import.meta.url).href;} }
function assetUrl(file){ const base=manifestUrl||defaultManifestUrl(); return new URL(file, base).href; }
function eraBucket(era){ if(typeof era==='string'){const s=era.toLowerCase(); if(s.includes('med')||s.includes('feud'))return'@medieval'; if(s.includes('bron')||s.includes('iron')||s.includes('class'))return'@bronze'; const n=Number(s); return eraBucket(n);} const n=Number(era??0); return n>=3?'@medieval':n>=1?'@bronze':''; }
function isStoneEra(era){ return era===undefined||era===null||era===0||era==='stone_age'; }
export function unitSpriteKeys(){ return manifest?Object.keys(manifest.types):[]; }
export function hasUnitSprite(typeId, eraIndex){ if(!manifest||!typeId)return false; if(STONE_COVERED.has(typeId)&&isStoneEra(eraIndex))return false; if(manifest.types[typeId])return true; const b=eraBucket(eraIndex); if(b&&manifest.types[typeId+b])return true; return Object.keys(manifest.types).some(k=>k.startsWith(typeId+'@')); }
function keyFor(typeId,era){ if(!manifest||!typeId)return null; if(STONE_COVERED.has(typeId)&&isStoneEra(era))return null; if(manifest.types[typeId])return typeId; const b=eraBucket(era); if(b&&manifest.types[typeId+b])return typeId+b; return Object.keys(manifest.types).find(k=>k.startsWith(typeId+'@'))||null; }
const hexRgb=(c)=>{const m=/^#?([0-9a-f]{6})$/i.exec(String(c||'')); if(!m)return[59,130,246]; const n=parseInt(m[1],16); return[n>>16&255,n>>8&255,n&255];};
function tintFrame(img,key,fr,entry,tc){
  // cache per (sheet,team,frame-rect): small cropped canvas 128/192px, getImageData once per combo
  const ck=key+'|'+tc+'|'+fr.x+','+fr.y;
  const hit=tinted.get(ck); if(hit){tinted.delete(ck);tinted.set(ck,hit);return hit;}
  // magenta marker present? cheap scan of cropped region via getImageData on crop canvas
  const c=document.createElement('canvas'); c.width=entry.cellW; c.height=entry.cellH;
  const x=c.getContext('2d',{willReadFrequently:true}); x.drawImage(img,fr.x,fr.y,entry.cellW,entry.cellH,0,0,entry.cellW,entry.cellH);
  const d=x.getImageData(0,0,c.width,c.height),px=d.data,[tr,tg,tb]=hexRgb(tc);
  for(let i=0;i<px.length;i+=4){const r=px[i],g=px[i+1],b=px[i+2]; if(px[i+3]&&r>60&&b>60&&g<r*.75&&g<b*.75&&Math.abs(r-b)<90){const f=Math.min(1,((r+b)/2)/255); px[i]=Math.round(tr*f+r*.08);px[i+1]=Math.round(tg*f);px[i+2]=Math.round(tb*f+b*.08);}}
  x.putImageData(d,0,0);
  tinted.set(ck,c); tintBytes+=c.width*c.height*4;
  while(tinted.size>MAX_TINTED_FRAMES||tintBytes>MAX_TINT_BYTES){const k=tinted.keys().next().value; const v=tinted.get(k); tinted.delete(k); if(v){tintBytes-=v.width*v.height*4; v.width=0;v.height=0;}}
  return c;
}
function loadImg(url){return new Promise((res,rej)=>{const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=url;});}
export async function loadUnitSpriteAtlas(opts={}){
  const wantKeys = opts.keys || opts.types || null;
  if(loadPromise&&!opts.force&&!wantKeys) return loadPromise;
  if(opts.force){tinted.clear();tintBytes=0;sheets.clear();manifest=null;ready=false;loadPromise=null;loadError=null;}
  manifestUrl=opts.manifestUrl||opts.url||manifestUrl||defaultManifestUrl();
  const run=(async()=>{
    try{
      if(!manifest){
        const cands=[manifestUrl]; try{const alt=new URL('../../../assets/sprites/units/manifest.json',import.meta.url).href; if(!cands.includes(alt))cands.push(alt);}catch{}
        let ok=null,lastErr=null;
        for(const u of cands){try{const r=await fetch(u); if(!r.ok)throw new Error('manifest '+r.status+' '+u); ok=await r.json(); manifestUrl=u; break;}catch(e){lastErr=e;}}
        if(!ok)throw lastErr||new Error('manifest unavailable');
        manifest=ok;
      }
      let keys=Object.keys(manifest.types||{});
      if(wantKeys){
        const wanted=new Set();
        for(const w of wantKeys){ wanted.add(w); /* type id may map to bucket keys */ for(const k of keys) if(k===w||k.startsWith(w+'@')) wanted.add(k); }
        keys=keys.filter(k=>wanted.has(k));
      }
      const missing=[];
      await Promise.all(keys.map(async k=>{ if(sheets.has(k))return; const e=manifest.types[k]; try{const img=await loadImg(assetUrl(e.file)); sheets.set(k,{entry:e,img,canvas:img});}catch{missing.push(k);}}));
      // ready = full load complete, or selective load satisfied for requested keys
      const allLoaded = sheets.size>=Object.keys(manifest.types||{}).length;
      ready = allLoaded && missing.length===0;
      loadError=missing.length?('missing:'+missing.join(',')):null;
      return {ok:missing.length===0,missing:missing.length?missing:undefined,error:loadError||undefined,loaded:sheets.size,total:Object.keys(manifest.types||{}).length,selective:!!wantKeys};
    }catch(e){loadError=String(e&&e.message||e); return {ok:false,error:loadError};}
  })();
  if(!wantKeys) loadPromise=run;
  return run;
}
export const isUnitSpriteAtlasReady=()=>ready;
export function unitSpriteAtlasStats(){let bytes=0; for(const v of tinted.values())bytes+=v.width*v.height*4; let srcBytes=0; for(const s of sheets.values())srcBytes+=(s.img.width||0)*(s.img.height||0)*4; return {ready,error:loadError,types:sheets.size,tintedFrames:tinted.size,tintedBytes:tintBytes,sourceBytes:srcBytes,maxTintedFrames:MAX_TINTED_FRAMES,maxTintBytes:MAX_TINT_BYTES,teamColors:[...teamColorsSeen]};}
export function setUnitSpriteManifestUrl(url){manifestUrl=url;manifest=null;ready=false;loadPromise=null;sheets.clear();tinted.clear();}
// Back-compat names used by earlier tooling
export const loadUnitSpriteManifest=async(url)=>{await loadUnitSpriteAtlas({manifestUrl:url});return manifest;};
export async function preloadUnitSprites(typeIds,eraIndex){ if(typeIds&&typeIds.length){ const keys=[]; for(const id of typeIds){ const k=keyFor(id,eraIndex); if(k)keys.push(k); } await loadUnitSpriteAtlas({keys}); } else if(!ready) await loadUnitSpriteAtlas(); return manifest; }
const ACTION_ALIAS={dead:'death',heal:'attack',convert:'attack',haul:'walk',move:'walk',flee:'walk',patrol:'walk',charge:'walk',attack_move:'attack',riding:'idle',sleep:'idle',hit:'idle'};
function resolveAction(entry,action){
  const act=ACTION_ALIAS[action]||action||'idle';
  const has=(a)=>entry.frames&&Object.values(entry.frames).some(d=>d&&d[a]);
  if(has(act))return act;
  if(act==='death'&&has('death'))return'death';
  if(['chop','mine','build','forage','gather'].includes(act)){ if(has('gather'))return'gather'; if(has('attack'))return'attack'; return'idle';}
  if(act==='walk'&&has('walk'))return'walk';
  if(has('idle'))return'idle'; if(has('attack'))return'attack';
  const any=entry.frames&&Object.values(entry.frames)[0]; return any?Object.keys(any)[0]:'idle';
}
function pick(entry,dir8,action){
  const act=resolveAction(entry,action);
  const dirs=entry.frames||{}; const names=['N','NE','E','SE','S','SW','W','NW'];
  let name,flip=false;
  if(Number.isFinite(Number(dir8))&&dir8!==null&&dir8!==undefined&&typeof dir8!=='string'){const n=((Math.round(Number(dir8))%8)+8)%8; name=names[n];}
  else name=String(dir8??'SE').toUpperCase();
  // authored dirs: vector N,NE,E,SE,S (mirror W,NW,SW->E,NE,SE) ; procedural E (flip west-ish)
  const mirrorMap={W:'E',NW:'NE',SW:'SE'};
  if(dirs[name]&&dirs[name][act])return{list:dirs[name][act],flip,action:act,dir8:name};
  if(mirrorMap[name]&&dirs[mirrorMap[name]]&&dirs[mirrorMap[name]][act])return{list:dirs[mirrorMap[name]][act],flip:true,action:act,dir8:name};
  if(dirs.E&&dirs.E[act])return{list:dirs.E[act],flip:['W','NW','SW','NE'].includes(name),action:act,dir8:name};
  // fallback any dir with act
  for(const d of Object.keys(dirs))if(dirs[d][act])return{list:dirs[d][act],flip:false,action:act,dir8:name};
  return null;
}
function spriteFor(typeId,era,opts,imgOverride){
  const key=keyFor(typeId,era); if(!key)return null;
  const sh=sheets.get(key); if(!sh)return null;
  const entry=sh.entry; const pk=pick(entry,opts.dir8??opts.dir??opts.screenDir8??3,opts.action||opts.pose||'idle'); if(!pk)return null;
  const frames=pk.list; const fi=((Math.round(Number(opts.frame)||0)%frames.length)+frames.length)%frames.length; const fr=frames[fi];
  const tc=String(opts.teamColor||'#3b82f6').toLowerCase();
  if(teamColorsSeen.size<MAX_TEAM_COLORS)teamColorsSeen.add(tc);
  const cropped = tc!=='#ff00ff'; const img=cropped?tintFrame(sh.img,key,fr,entry,tc):sh.img;
  const isVector=entry.kind==='vector';
  const worldW=isVector?34.56:entry.cellW/2, worldH=isVector?34.56:entry.cellH/2;
  const pivotX=isVector?17.28:entry.pivotX/2, pivotY=isVector?29.16:entry.pivotY/2;
  return {canvas:img,image:img,kind:entry.kind,sx:cropped?0:fr.x,sy:cropped?0:fr.y,sw:entry.cellW,sh:entry.cellH,worldW,worldH,pivotX,pivotY,width:worldW,height:worldH,flip:pk.flip,action:pk.action,dir8:pk.dir8,key,cellW:entry.cellW,cellH:entry.cellH};
}
/** Sync lookup (requires loadUnitSpriteAtlas first). Returns null if not ready/entry missing. */
export function getAtlasUnitSprite(typeId,eraIndex,opts={}){ return spriteFor(typeId,eraIndex,opts); } // null if sheet not loaded
export async function getAtlasUnitSpriteAsync(typeId,eraIndex,opts={}){ const s=spriteFor(typeId,eraIndex,opts); if(s)return s; await loadUnitSpriteAtlas({keys:[typeId]}); return spriteFor(typeId,eraIndex,opts); }
export function drawUnitSprite(ctx,sprite,x,y,{scale=1,alpha=1,flip}={}){ if(!ctx||!sprite)return false; ctx.save();ctx.globalAlpha*=alpha; const w=sprite.worldW*scale,h=sprite.worldH*scale; const img=sprite.canvas||sprite.image; if(flip??sprite.flip){ctx.translate(x,y);ctx.scale(-1,1);ctx.drawImage(img,sprite.sx,sprite.sy,sprite.sw,sprite.sh,-sprite.pivotX*scale,-sprite.pivotY*scale,w,h);}else ctx.drawImage(img,sprite.sx,sprite.sy,sprite.sw,sprite.sh,x-sprite.pivotX*scale,y-sprite.pivotY*scale,w,h); ctx.restore(); return true;}
export const _test={keyFor,pick,resolveAction,STONE_COVERED,eraBucket};
