// Offline reproducible bake: node tools/sprites/generate-units.mjs (headless Chrome via Playwright, needs http server on 8137 started by script)
import {chromium} from 'playwright'; import {writeFileSync,mkdirSync,statSync} from 'fs'; import {spawn} from 'child_process';
const srv=spawn('python3',['-m','http.server','8137'],{stdio:'ignore'}); await new Promise(r=>setTimeout(r,800));
try{
 const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
 const p=await b.newPage(); p.setDefaultTimeout(120000);
 p.on('pageerror',e=>console.log('PAGEERR',e.message)); p.on('console',m=>{if(m.type()==='error')console.log('CON',m.text())});
 await p.goto('http://127.0.0.1:8137/tools/sprites/generate-units.html');
 await p.waitForFunction(()=>document.getElementById('out').textContent.startsWith('DONE'),null,{timeout:110000});
 const res=await p.evaluate(()=>window.__result); await b.close();
 mkdirSync('assets/unit-sprites',{recursive:true});
 let total=0; for(const [n,d] of Object.entries(res.files)){const buf=Buffer.from(d.split(',')[1],'base64');writeFileSync('assets/unit-sprites/'+n,buf);total+=buf.length;}
 writeFileSync('assets/unit-sprites/manifest.json',JSON.stringify(res.manifest,null,1));
 console.log('types',Object.keys(res.manifest.types).length,'files',Object.keys(res.files).length,'bytes',total);
}catch(e){console.error(e);process.exitCode=1} finally{srv.kill()}
