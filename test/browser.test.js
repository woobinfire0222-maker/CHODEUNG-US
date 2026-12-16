'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const net=require('node:net');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');

function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms))}
async function freePort(){
 const server=net.createServer();
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 await new Promise(resolve=>server.close(resolve));
 return port;
}
async function health(port){
 const response=await fetch('http://127.0.0.1:'+port+'/health');
 return {status:response.status,data:await response.json()};
}
async function waitForServer(port,child){
 for(let i=0;i<100;i++){
  if(child.exitCode!==null)throw new Error('server exited before ready');
  try{const r=await health(port);if(r.status===200&&r.data.ok)return}catch{}
  await delay(100);
 }
 throw new Error('server did not become ready');
}
function startStaticSite(root,port){
 const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon'};
 const server=http.createServer((req,res)=>{
  let pathname='/';try{pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname)}catch{}
  if(pathname==='/')pathname='/index.html';
  const file=path.resolve(root,'.'+pathname);
  if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end()}
  fs.readFile(file,(err,data)=>{
   if(err){res.writeHead(404);return res.end('Not found')}
   res.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream','cache-control':'no-store'});
   res.end(data);
  });
 });
 return new Promise(resolve=>server.listen(port,'127.0.0.1',()=>resolve(server)));
}
test('three real browsers can enter a room and start the same online match',{timeout:90000},async t=>{
 const root=path.resolve(__dirname,'..');
 const wsPort=await freePort(),sitePort=await freePort();
 const base='http://127.0.0.1:'+sitePort;
 const child=spawn(process.execPath,[path.join(root,'server.js')],{cwd:root,env:{...process.env,PORT:String(wsPort)},stdio:'ignore'});
 const site=await startStaticSite(root,sitePort);
 let browser;
 const pages=[],pageErrors=[];
 t.after(async()=>{
  for(const page of pages){try{await page.close()}catch{}}
  if(browser){try{await browser.close()}catch{}}
  await new Promise(resolve=>site.close(resolve));
  if(child.exitCode===null)child.kill('SIGTERM');
 });
 await waitForServer(wsPort,child);
 browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const host=await browser.newPage(),guestA=await browser.newPage(),guestB=await browser.newPage();
 pages.push(host,guestA,guestB);
 for(const [page,name] of [[host,'방장'],[guestA,'참가자A'],[guestB,'참가자B']]){
  page.on('pageerror',error=>pageErrors.push(name+': '+error.message));
  await page.addInitScript(url=>{window.CHODEUNG_SERVER_URL=url},'ws://127.0.0.1:'+wsPort);
 }
 async function connectLobby(page,name){
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.locator('#onlineMenuButton').waitFor({state:'visible',timeout:10000});
  await page.locator('#onlineMenuButton').click();
  await page.locator('#onlineName').fill(name);
  await page.locator('#onlineStatus').waitFor({state:'visible'});
 }
 await connectLobby(host,'방장');
 await host.locator('#onlineCreate').click();
 await host.waitForFunction(()=>document.querySelector('#onlineLobby')?.classList.contains('show'));
 const code=(await host.locator('#onlineCodeView').textContent()).trim();
 assert.match(code,/^[A-F0-9]{6}$/,'room code is shown');

 for(const [page,name] of [[guestA,'참가자A'],[guestB,'참가자B']]){
  await connectLobby(page,name);
  await page.locator('#onlineJoinCode').fill(code);
  await page.locator('#onlineJoin').click();
  await page.waitForFunction(()=>document.querySelector('#onlinePlayers')?.children.length>=2);
 }
 await host.waitForFunction(()=>document.querySelector('#onlinePlayers')?.children.length===3);
 await guestA.locator('#onlineReady').click();
 await guestB.locator('#onlineReady').click();
 await host.waitForFunction(()=>document.querySelector('#onlineStart')&&!document.querySelector('#onlineStart').disabled);
 await host.locator('#onlineStart').click();

 for(const page of pages)await page.locator('#roleModal').waitFor({state:'visible',timeout:10000});
 await host.locator('#begin').click();
 for(const page of pages){
  await page.waitForFunction(()=>document.querySelector('#game')?.classList.contains('active'),{timeout:10000});
  await page.waitForFunction(()=>!document.querySelector('#roleModal')?.classList.contains('show'),{timeout:10000});
  await page.waitForFunction(()=>document.querySelector('#timer')?.textContent!=='00:00',{timeout:7000});
 }
 const hostId=await host.evaluate(()=>window.CHODEUNG_ONLINE.you);
 const guestAId=await guestA.evaluate(()=>window.CHODEUNG_ONLINE.you);
 const before=await host.evaluate(id=>window.__CHODEUNG_TEST__.players.find(player=>player.id===id),guestAId);
 const hostBefore=await host.evaluate(id=>window.__CHODEUNG_TEST__.players.find(player=>player.id===id),hostId);
 await host.keyboard.down('d');
 await guestA.keyboard.down('a');
 await delay(650);
 await host.keyboard.up('d');
 await guestA.keyboard.up('a');
 await delay(400);
 const after=await host.evaluate(id=>window.__CHODEUNG_TEST__.players.find(player=>player.id===id),guestAId);
 const hostAfter=await host.evaluate(id=>window.__CHODEUNG_TEST__.players.find(player=>player.id===id),hostId);
 assert.ok(after.x<before.x-15,'guest movement must be simulated by the online server and synchronized to host');
 assert.ok(hostAfter.x>hostBefore.x+15,'host movement must be simulated by the online server too');
 assert.deepEqual(pageErrors,[],'browser pages have no uncaught JavaScript errors');
});
