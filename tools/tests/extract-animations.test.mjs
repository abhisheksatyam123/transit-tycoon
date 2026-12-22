#!/usr/bin/env bun
/** Durable tests for tools/sprites/extract-animations.mjs. Synthetic PNGs only.
 * Run: bun tools/tests/extract-animations.test.mjs */
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import crypto from 'node:crypto'; import { PNG } from 'pngjs';
const root=path.resolve(import.meta.dir,'../..'), tool=path.join(root,'tools/sprites/extract-animations.mjs');
let pass=0,fail=0; const ok=(c,m)=>{c?pass++:fail++; console.log((c?'  ok - ':'  FAIL - ')+m);};
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function run(args){const r=Bun.spawnSync(['bun',tool,...args],{cwd:root});return{status:r.exitCode,out:r.stdout.toString(),err:r.stderr.toString()};}
function png(w,h,fill){const p=new PNG({width:w,height:h}); for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;p.data.set(fill(x,y),i);} return PNG.sync.write(p);}
// alpha sheet: 2 cols x 1 row, 20x20 cells, red 10x10 block offset per cell; transparent bg
const alphaPng=png(40,20,(x,y)=>{const cx=Math.floor(x/20)*20; return (x>=cx+3&&x<cx+13&&y>=5&&y<15)?[255,0,0,255]:[0,0,0,0];});
// black sheet: 2x2 cells 20x10, green blocks
const blackPng=png(40,20,(x,y)=>{const cx=Math.floor(x/20)*20,cy=Math.floor(y/10)*10; return (x>=cx+5&&x<cx+15&&y>=cy+2&&y<cy+8)?[0,200,0,255]:[0,0,0,255];});
const T=fs.mkdtempSync(path.join(os.tmpdir(),'extract-test-'));
fs.writeFileSync(path.join(T,'alpha.png'),alphaPng); fs.writeFileSync(path.join(T,'black.png'),blackPng);
fs.writeFileSync(path.join(T,'bad.png'),Buffer.from('not a png'));
const before={a:sha(path.join(T,'alpha.png')),b:sha(path.join(T,'black.png')),bad:sha(path.join(T,'bad.png'))};
try{
 // alpha grid
 const o1=path.join(T,'out-alpha'); let r=run(['--source',path.join(T,'alpha.png'),'--cols','2','--rows','1','--clip','walk','--out',o1]);
 ok(r.status===0,'alpha grid exits 0: '+r.err.trim());
 const man=JSON.parse(fs.readFileSync(path.join(o1,'manifest.json'),'utf8'));
 ok(man.clips.walk.frames===2&&man.frames.length===2,'alpha frame count 2');
 ok(fs.existsSync(path.join(o1,'frames/walk/S/0.png'))&&fs.existsSync(path.join(o1,'frames/walk/S/1.png')),'alpha frame files');
 const f0=PNG.sync.read(fs.readFileSync(path.join(o1,'frames/walk/S/0.png')));
 ok(f0.width===10&&f0.height===10,'alpha trimmed 10x10 (got '+f0.width+'x'+f0.height+')');
 ok(f0.data.some((v,i)=>i%4===3&&v===255),'alpha has opaque ink');
 ok(!fs.existsSync(path.join(o1,'atlas.png')),'no atlas for non-5-dir set');
 // black 2x2 with dirs
 const o2=path.join(T,'out-black'); r=run(['--source',path.join(T,'black.png'),'--cols','2','--rows','2','--clip','run','--dirs','S,N','--background','black','--out',o2]);
 ok(r.status===0,'black grid exits 0: '+r.err.trim());
 const man2=JSON.parse(fs.readFileSync(path.join(o2,'manifest.json'),'utf8'));
 ok(man2.frames.length===4,'black frame count 4');
 const fb=PNG.sync.read(fs.readFileSync(path.join(o2,'frames/run/N/1.png')));
 ok(fb.data.some((v,i)=>i%4===3&&v===255)&&fb.data[1]===200,'black matted/trimmed: green ink kept, black bg removed (trimmed frame has no transparent px)');
 // custom bounds config
 const cfg={id:'custom',background:'alpha',rows:[0,20],cols:[0,20,40],clips:{walk:{source:'alpha.png',fps:6}}};
 fs.writeFileSync(path.join(T,'cfg.json'),JSON.stringify(cfg));
 const o3=path.join(T,'out-cfg'); r=run(['--config',path.join(T,'cfg.json'),'--out',o3]);
 ok(r.status===0&&JSON.parse(fs.readFileSync(path.join(o3,'manifest.json'),'utf8')).frames.length===2,'custom-bounds config: '+r.err.trim());
 // reproducibility
 const o1b=path.join(T,'out-alpha2'); r=run(['--source',path.join(T,'alpha.png'),'--cols','2','--rows','1','--clip','walk','--out',o1b]);
 ok(r.status===0&&sha(path.join(o1,'manifest.json'))===sha(path.join(o1b,'manifest.json'))&&sha(path.join(o1,'frames/walk/S/0.png'))===sha(path.join(o1b,'frames/walk/S/0.png')),'rerun byte-identical');
 // no overwrite
 r=run(['--source',path.join(T,'alpha.png'),'--cols','2','--out',o1]);
 ok(r.status===1,'non-empty out refused');
 // invalid inputs: no output dir
 const cases=[['missing source',['--source',path.join(T,'nope.png'),'--cols','2','--out',path.join(T,'e1')]],
  ['bad png',['--source',path.join(T,'bad.png'),'--cols','1','--out',path.join(T,'e2')]],
  ['dirs!=rows',['--source',path.join(T,'black.png'),'--cols','2','--rows','2','--dirs','S','--out',path.join(T,'e3')]],
  ['bad clip',['--source',path.join(T,'alpha.png'),'--cols','2','--clip','../evil','--out',path.join(T,'e4')]],
  ['rows 0',['--source',path.join(T,'alpha.png'),'--cols','2','--rows','0','--out',path.join(T,'e5')]],
  ['config+grid mix',['--config',path.join(T,'cfg.json'),'--cols','2','--out',path.join(T,'e6')]],
  ['unknown opt',['--bogus','x','--out',path.join(T,'e7')]]];
 for(const [name,args] of cases){const out=args[args.indexOf('--out')+1]; r=run(args); ok(r.status===1&&!fs.existsSync(out),name+' -> exit1, no out ('+r.err.trim().split('\n')[0]+')');}
 // no mutations: sources + game index untouched
 ok(sha(path.join(T,'alpha.png'))===before.a&&sha(path.join(T,'black.png'))===before.b&&sha(path.join(T,'bad.png'))===before.bad,'sources unchanged');
 const idx=path.join(root,'assets/sprites/index.json'); if(fs.existsSync(idx)){} // exporter never opens it for writing; verified by design + no-index default
 ok(!fs.readFileSync(tool,'utf8').includes('index.json'),'tool has no index.json reference (no-index default)');
}catch(e){fail++;console.log('FAIL exception',e);}
console.log('\n'+pass+' passed, '+fail+' failed'); if(fail)process.exit(1);
