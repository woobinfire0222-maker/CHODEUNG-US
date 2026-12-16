'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {WebSocketServer,WebSocket}=require('ws');
const ROOT=__dirname,PORT=Number(process.env.PORT||3000),DATA=path.join(ROOT,'data'),SAVE=path.join(DATA,'rooms.json');fs.mkdirSync(DATA,{recursive:true});
const rooms=new Map(),mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
function persist(){fs.writeFileSync(SAVE,JSON.stringify([...rooms.values()].map(r=>({code:r.code,hostName:r.hostName,createdAt:r.createdAt,maxPlayers:r.maxPlayers,settings:r.settings})),null,2))}
function code6(){return crypto.randomBytes(4).toString('hex').slice(0,6).toUpperCase()}function safeName(v){return String(v||'플레이어').replace(/[<>]/g,'').trim().slice(0,12)||'플레이어'}
function selectImpostors(players,count,seed){let t=seed>>>0;const random=()=>{t+=0x6D2B79F5;let x=t;x=Math.imul(x^(x>>>15),x|1);x^=x+Math.imul(x^(x>>>7),x|61);return((x^(x>>>14))>>>0)/4294967296};const order=players.slice();for(let i=order.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[order[i],order[j]]=[order[j],order[i]]}return new Set(order.slice(0,count).map(x=>x.id))}
function send(ws,type,data={}){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type,...data}))}
const DEFAULT_SETTINGS={impostors:1,discussionTime:15,votingTime:120,voteChanges:1,emergencyMeetings:1,taskCount:5,vision:360,killCooldown:25,speed:220,difficulty:'normal',sabotage:true};
function cleanSettings(v={},humanCount=2){const n=(x,d,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(x))?Math.round(Number(x)):d));const maxImpostors=Math.min(4,Math.max(1,Math.floor(humanCount/3)));return{impostors:n(v.impostors,1,1,maxImpostors),discussionTime:n(v.discussionTime,15,0,120),votingTime:n(v.votingTime,120,15,300),voteChanges:n(v.voteChanges,1,0,10),emergencyMeetings:n(v.emergencyMeetings,1,0,5),taskCount:n(v.taskCount,5,1,10),vision:n(v.vision,360,220,480),killCooldown:n(v.killCooldown,25,10,60),speed:n(v.speed,220,140,320),difficulty:['easy','normal','hard'].includes(v.difficulty)?v.difficulty:'normal',sabotage:v.sabotage!==false};}
function snapshot(r){return{code:r.code,hostId:r.hostId,maxPlayers:r.maxPlayers,playerCount:r.players.size,settings:cleanSettings(r.settings,r.players.size),players:[...r.players.values()].map(p=>({id:p.id,name:p.name,host:p.id===r.hostId,ready:p.ready})),started:r.started}}
function broadcast(r,type='room_state',data={}){const payload={type,...data,room:snapshot(r)};for(const p of r.players.values())send(p.ws,type,payload)}
function remove(peer){
 if(!peer.roomCode)return;
 const code=peer.roomCode;peer.roomCode=null;
 const r=rooms.get(code);if(!r)return;
 const wasHost=r.hostId===peer.id;
 r.players.delete(peer.id);
 if(!r.players.size)rooms.delete(r.code);
 else{
  if(wasHost){
   if(r.started)for(const member of r.players.values())send(member.ws,'game_aborted',{reason:'방장이 연결을 종료했습니다.'});
   const next=r.players.values().next().value;
   r.hostId=next.id;r.hostName=next.name;r.started=false;
   for(const member of r.players.values())member.ready=false;
  }
  broadcast(r);
 }
 persist()
}
const server=http.createServer((req,res)=>{
 let pathname='/';
 try{pathname=new URL(req.url,'http://localhost').pathname}catch{}
 if(req.method==='GET'&&pathname==='/health'){
  res.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
  return res.end(JSON.stringify({ok:true,service:'chodeung-us-realtime',rooms:rooms.size,transport:'websocket'}));
 }
 res.writeHead(404,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
 res.end(JSON.stringify({ok:false,message:'CHODEUNG-US 실시간 통신 서버입니다. 게임 사이트는 GitHub Pages를 이용하세요.'}));
})
const wss=new WebSocketServer({server,maxPayload:65536});wss.on('connection',ws=>{const p={id:crypto.randomUUID(),ws,name:'플레이어',roomCode:null};send(ws,'connected',{id:p.id});ws.on('message',raw=>{let m;try{m=JSON.parse(raw.toString())}catch{return send(ws,'error',{message:'잘못된 요청입니다.'})}if(!m||typeof m.type!=='string')return;
if(m.type==='create_room'){if(p.roomCode)remove(p);let code;do{code=code6()}while(rooms.has(code));p.name=safeName(m.name);p.roomCode=code;const r={code,hostId:p.id,hostName:p.name,createdAt:Date.now(),maxPlayers:15,started:false,settings:{...DEFAULT_SETTINGS},players:new Map()};r.players.set(p.id,{id:p.id,name:p.name,ready:true,ws,host:true});rooms.set(code,r);persist();send(ws,'room_joined',{room:snapshot(r),you:p.id});broadcast(r);return}
if(m.type==='join_room'){const code=String(m.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6),r=rooms.get(code);if(!r)return send(ws,'error',{message:'방을 찾을 수 없습니다.'});if(r.started)return send(ws,'error',{message:'이미 게임이 시작된 방입니다.'});if(r.players.size>=15)return send(ws,'error',{message:'방 인원이 가득 찼습니다.'});if(p.roomCode)remove(p);p.name=safeName(m.name);p.roomCode=code;r.players.set(p.id,{id:p.id,name:p.name,ready:false,ws,host:false});send(ws,'room_joined',{room:snapshot(r),you:p.id});broadcast(r);return}
const r=p.roomCode&&rooms.get(p.roomCode),player=r&&r.players.get(p.id);if(!r||!player)return send(ws,'error',{message:'먼저 방에 참가해 주세요.'});
if(m.type==='settings'){if(p.id!==r.hostId)return send(ws,'error',{message:'방장만 게임 설정을 변경할 수 있습니다.'});if(r.started)return send(ws,'error',{message:'게임이 시작된 뒤에는 설정을 변경할 수 없습니다.'});r.settings=cleanSettings(m.settings,r.players.size);broadcast(r);return}if(m.type==='ready'){if(p.id!==r.hostId)player.ready=!!m.ready;broadcast(r);return}if(m.type==='chat'){const text=String(m.text||'').trim().slice(0,120);if(text)broadcast(r,'chat',{chat:{id:crypto.randomUUID(),name:p.name,text,at:Date.now()}});return}if(m.type==='leave'){remove(p);p.roomCode=null;send(ws,'left');return}if(m.type==='start'){if(p.id!==r.hostId)return send(ws,'error',{message:'방장만 시작할 수 있습니다.'});if(r.started)return send(ws,'error',{message:'이미 게임이 시작되었습니다.'});if(r.players.size<3)return send(ws,'error',{message:'온라인 플레이는 최소 3명이 필요합니다.'});if([...r.players.values()].some(x=>x.id!==r.hostId&&!x.ready))return send(ws,'error',{message:'모든 참가자가 준비해야 합니다.'});r.settings=cleanSettings(r.settings,r.players.size);r.started=true;const seed=crypto.randomBytes(4).readUInt32BE(0),roleSeed=crypto.randomBytes(4).readUInt32BE(0),players=[...r.players.values()].map(x=>({id:x.id,name:x.name})),impostors=selectImpostors(players,r.settings.impostors,roleSeed);for(const member of r.players.values())send(member.ws,'game_start',{seed,room:snapshot(r),players,you:member.id,yourRole:impostors.has(member.id)?'impostor':'crew',impostorIds:(member.id===r.hostId||impostors.has(member.id))?[...impostors]:undefined,settings:r.settings});persist();return}if(m.type==='game_input'){if(!r.started)return send(ws,'error',{message:'게임이 시작되지 않았습니다.'});if(p.id===r.hostId)return;const now=Date.now();if(now-(p.lastInputAt||0)<30)return;p.lastInputAt=now;const input={playerId:p.id,keys:Array.isArray(m.keys)?m.keys.filter(k=>['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright','e','r','q','v','m',' '].includes(k)).slice(0,16):[],at:now};const h=r.players.get(r.hostId);if(h)send(h.ws,'game_input',{input});return}if(m.type==='game_command'){if(!r.started)return send(ws,'error',{message:'게임이 시작되지 않았습니다.'});if(p.id===r.hostId)return;const command=String(m.command||'').slice(0,32),allowed=['task_done','kill','report','emergency','sabotage','repair','vent','vent_travel','meeting_chat','vote'];if(!allowed.includes(command))return send(ws,'error',{message:'허용되지 않은 게임 명령입니다.'});const data=m.data&&typeof m.data==='object'?m.data:{};if(JSON.stringify(data).length>2048)return send(ws,'error',{message:'명령 데이터가 너무 큽니다.'});const now=Date.now();if(now-(p.lastCommandAt||0)<50)return;if(command==='meeting_chat'&&now-(p.lastChatAt||0)<250)return;p.lastCommandAt=now;if(command==='meeting_chat')p.lastChatAt=now;const h=r.players.get(r.hostId);if(h)send(h.ws,'game_command',{command:{playerId:p.id,command,data,at:now}});return}if(m.type==='game_state'){if(p.id!==r.hostId)return send(ws,'error',{message:'방장 서버만 게임 상태를 배포할 수 있습니다.'});if(!r.started)return;const state=JSON.stringify(m.state||{});if(state.length>48000)return send(ws,'error',{message:'게임 상태 데이터가 너무 큽니다.'});for(const member of r.players.values())if(member.id!==r.hostId)send(member.ws,'game_state',{state:m.state,at:Date.now()});return}if(m.type==='game_event'){if(p.id!==r.hostId)return send(ws,'error',{message:'방장 서버만 게임 이벤트를 확정할 수 있습니다.'});if(!r.started)return;const event={name:String(m.name||'').slice(0,32),data:m.data&&typeof m.data==='object'?m.data:{}};for(const member of r.players.values())if(member.id!==r.hostId)send(member.ws,'game_event',{event});return}if(m.type==='ping')send(ws,'pong',{at:Date.now()})});ws.on('close',()=>remove(p));ws.on('error',()=>remove(p))});
server.listen(PORT,'0.0.0.0',()=>console.log('CHODEUNG US host server listening on 0.0.0.0:'+PORT));
