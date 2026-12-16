'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const net=require('node:net');
const path=require('node:path');
const {spawn}=require('node:child_process');
const WebSocket=require('ws');

function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms))}
async function freePort(){
 const server=net.createServer();
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 await new Promise(resolve=>server.close(resolve));
 return port;
}
async function health(port){
 return new Promise((resolve,reject)=>{
  const req=http.get({host:'127.0.0.1',port,path:'/health',timeout:700},res=>{
   let body='';res.setEncoding('utf8');res.on('data',chunk=>body+=chunk);
   res.on('end',()=>{try{resolve({status:res.statusCode,data:JSON.parse(body)})}catch(e){reject(e)}});
  });
  req.on('error',reject);req.on('timeout',()=>req.destroy(new Error('health timeout')));
 });
}
async function waitForServer(port,child){
 for(let i=0;i<100;i++){
  if(child.exitCode!==null)throw new Error('server exited before ready');
  try{const r=await health(port);if(r.status===200&&r.data.ok)return}catch{}
  await delay(100);
 }
 throw new Error('server did not become ready');
}
function client(port){
 const ws=new WebSocket('ws://127.0.0.1:'+port);
 const queue=[],waiters=[];
 ws.on('message',raw=>{
  let message;try{message=JSON.parse(raw.toString())}catch{return}
  const at=waiters.findIndex(w=>w.type===message.type&&w.predicate(message));
  if(at>=0){const w=waiters.splice(at,1)[0];clearTimeout(w.timer);w.resolve(message)}
  else queue.push(message);
 });
 ws.on('error',error=>{
  while(waiters.length){const w=waiters.shift();clearTimeout(w.timer);w.reject(error)}
 });
 return{
  ws,
  waitFor(type,predicate=()=>true,timeout=7000){
   const at=queue.findIndex(m=>m.type===type&&predicate(m));
   if(at>=0)return Promise.resolve(queue.splice(at,1)[0]);
   return new Promise((resolve,reject)=>{
    const waiter={type,predicate,resolve,reject,timer:null};
    waiter.timer=setTimeout(()=>{
     const i=waiters.indexOf(waiter);if(i>=0)waiters.splice(i,1);
     reject(new Error('Timed out waiting for '+type));
    },timeout);
    waiters.push(waiter);
   });
  },
  send(type,data={}){
   if(ws.readyState!==WebSocket.OPEN)throw new Error('socket is not open');
   ws.send(JSON.stringify({type,...data}));
  },
  close(){try{if(ws.readyState===WebSocket.OPEN||ws.readyState===WebSocket.CONNECTING)ws.close()}catch{}}
 };
}

test('browser and server scripts parse',()=>{
 const root=path.resolve(__dirname,'..');
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const scripts=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(x=>x[1]).filter(x=>x.trim());
 assert.ok(scripts.length>0,'inline game script exists');
 for(const source of scripts)assert.doesNotThrow(()=>new Function(source));
 assert.doesNotThrow(()=>new Function(fs.readFileSync(path.join(root,'online.js'),'utf8')));
 assert.doesNotThrow(()=>new Function(fs.readFileSync(path.join(root,'server.js'),'utf8')));
 assert.match(html,/function closeOnlineOverlayOnDeath\(\)/,'online death closes open interaction overlays');
 assert.match(html,/body=>body\.netId!==actor\.netId/,'disconnect cleanup uses stable network identity');
 assert.match(html,/target\.vented=false;target\.ventId=null/,'a killed player is removed from vents');
});

test('online rooms contain humans only and enforce host authority',async t=>{
 const port=await freePort();
 const root=path.resolve(__dirname,'..');
 const child=spawn(process.execPath,[path.join(root,'server.js')],{cwd:root,env:{...process.env,PORT:String(port)},stdio:'ignore'});
 const clients=[];
 t.after(()=>{
  for(const c of clients)c.close();
  if(child.exitCode===null)child.kill('SIGTERM');
 });
 await waitForServer(port,child);

 const host=client(port),p2=client(port),p3=client(port);clients.push(host,p2,p3);
 const [hc,c2,c3]=await Promise.all([host.waitFor('connected'),p2.waitFor('connected'),p3.waitFor('connected')]);
 host.send('create_room',{name:'방장'});
 const created=await host.waitFor('room_joined');
 const code=created.room.code;
 p2.send('join_room',{name:'참가자A',code});
 await p2.waitFor('room_joined');
 p3.send('join_room',{name:'참가자B',code});
 await p3.waitFor('room_joined');
 p2.send('ready',{ready:true});
 p3.send('ready',{ready:true});
 await host.waitFor('room_state',m=>m.room.players.length===3&&m.room.players.every(p=>p.ready));

 host.send('start');
 const [hs,s2,s3]=await Promise.all([host.waitFor('game_start'),p2.waitFor('game_start'),p3.waitFor('game_start')]);
 const starts=[hs,s2,s3];
 assert.ok(starts.every(s=>s.players.length===3),'only three connected humans are in the match');
 assert.deepEqual(starts.map(s=>s.players.map(p=>p.id)).sort(),starts.map(s=>s.players.map(p=>p.id)).sort());
 assert.equal(starts.filter(s=>s.yourRole==='impostor').length,1,'one impostor assigned');
 assert.ok(Array.isArray(hs.impostorIds),'host receives authoritative role list');
 const impostor=starts.find(s=>s.yourRole==='impostor');
 assert.ok(Array.isArray(impostor.impostorIds),'impostor receives teammate identities');
 for(const s of starts){
  if(s.you!==hs.you&&s.yourRole==='crew')assert.equal(s.impostorIds,undefined,'crew client does not receive hidden roles');
 }

 const initialPositions=await host.waitFor('game_positions',m=>(m.players||[]).some(p=>p.id===c2.id));
 const initial=initialPositions.players.find(p=>p.id===c2.id);
 p2.send('game_input',{keys:['w','arrowleft','not-a-key']});
 const moved=await host.waitFor('game_positions',m=>{const p=(m.players||[]).find(v=>v.id===c2.id);return p&&p.x<initial.x-2&&p.y<initial.y-2});
 const movedPlayer=moved.players.find(p=>p.id===c2.id);
 assert.ok(movedPlayer.x<initial.x-2&&movedPlayer.y<initial.y-2,'server computes movement and broadcasts authoritative coordinates');
 p2.send('game_input',{keys:[]});

 p2.send('game_command',{command:'meeting_chat',data:{text:'동기화 확인'}});
 const forwardedCommand=await host.waitFor('game_command',m=>m.command&&m.command.playerId===c2.id);
 assert.equal(forwardedCommand.command.command,'meeting_chat');

 p3.send('game_state',{state:{tampered:true}});
 const denied=await p3.waitFor('error',m=>String(m.message||'').includes('방장 서버만'));
 assert.ok(denied.message);
 host.send('game_state',{state:{phase:'integration-test',tick:1}});
 const received=await p2.waitFor('game_state',m=>m.state?.phase==='integration-test');
 assert.equal(received.state.tick,1);
 host.send('game_event',{name:'integration-test',data:{ok:true}});
 const event=await p3.waitFor('game_event',m=>m.event?.name==='integration-test');
 assert.equal(event.event.data.ok,true);

 p3.close();
 const reduced=await host.waitFor('room_state',m=>m.room.players.length===2&&m.room.started===true);
 assert.equal(reduced.room.hostId,hs.you,'a regular participant leaving does not transfer host');

 host.close();
 const aborted=await p2.waitFor('game_aborted');
 assert.match(aborted.reason,/방장/);
});
