import {spawn} from 'child_process'; import fs from 'fs'; import os from 'os'; import path from 'path';
export async function launch({ext,headless=true,args=[],env={}}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'chromo-t-'));
 const bin=process.env.CHROMO_CHROME;
 const p=spawn(bin,[`--user-data-dir=${dir}`,'--remote-debugging-port=0','--no-first-run','--no-default-browser-check','--use-mock-keychain',`--disable-extensions-except=${ext}`,`--load-extension=${ext}`,...(headless?['--headless=new']:['--window-position=-2400,0']),...args,'about:blank'],{stdio:['ignore','ignore','pipe'],env:{...process.env,...env}});
 process.on('exit',()=>{p.kill('SIGKILL');try{fs.rmSync(dir,{recursive:true,force:true})}catch{}});
 const url=await new Promise((r,j)=>{let b='';p.stderr.on('data',d=>{b+=d;const m=b.match(/DevTools listening on (ws:\S+)/);m&&r(m[1])});p.on('exit',()=>j(new Error('exit '+b.slice(-500))))});
 const ws=new WebSocket(url); await new Promise(r=>ws.onopen=r); let id=0; const w=new Map(); const ev=[];
 ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id){const h=w.get(m.id);w.delete(m.id);m.error?h[1](new Error(m.error.message)):h[0](m.result)} else ev.forEach(f=>f(m))};
 const send=(method,params={},sessionId)=>new Promise((r,j)=>{w.set(++id,[r,j]);ws.send(JSON.stringify({id,method,params,sessionId}))});
 const attach=async pred=>{for(let i=0;i<100;i++){const {targetInfos}=await send('Target.getTargets');const t=targetInfos.find(pred);if(t){const {sessionId}=await send('Target.attachToTarget',{targetId:t.targetId,flatten:true});
   const s=(m,p)=>send(m,p,sessionId); return {targetId:t.targetId,send:s,eval:async(fn,...a)=>{const r=await s('Runtime.evaluate',{expression:typeof fn==='string'?fn:`(${fn})(${a.map(x=>JSON.stringify(x)).join(',')})`,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value}}} await new Promise(r=>setTimeout(r,100))} throw new Error('no target')};
 return {dir,send,attach,on:f=>ev.push(f),sw:async(name)=>{const bad=new Set();for(let i=0;i<20;i++){const t=await attach(t=>t.type==='service_worker'&&t.url.startsWith('chrome-extension')&&!bad.has(t.targetId));let n;for(let k=0;k<50;k++){n=await t.eval('globalThis.chrome?.runtime?.getManifest?.().name').catch(()=>null);if(n)break;await new Promise(r=>setTimeout(r,60))}if(n===name)return t;bad.add(t.targetId)}throw new Error('no sw')},close:async()=>{try{await send('Browser.close')}catch{};p.kill();await new Promise(r=>setTimeout(r,300));fs.rmSync(dir,{recursive:true,force:true})}};
}
