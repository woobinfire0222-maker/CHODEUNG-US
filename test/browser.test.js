'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const net=require('node:net');
const path=require('node:path');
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
async function connectLobby(page,base,port,name){
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await page.locator('#onlineMenuButton').waitFor({state:'visible'});
 await page.locator('#onlineMenuButton').click();
 await page.locator('#onlineName').fill(name);
 await page.locator('#onlineAddress').fill('ws://127.0.0.1:'+port);
}
test('three real browsers can enter a room and start the same online match',{timeout:60000},async t=>{
 const port=await freePort(),root=path.resolve(__dirname,'..'),base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,[path.join(root,'server.js')],{cwd:root,env:{...process.env,PORT:String(port)},stdio:'ignore'});
 let browser;
 const pages=[],pageErrors=[];
 t.after(async()=>{
  for(const page of pages){try{await page.close()}catch{}}
  if(browser){try{await browser.close()}catch{}}
  if(child.exitCode===null)child.kill('SIGTERM');
 });
 await waitForServer(port,child);
 browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const host=await browser.newPage(),guestA=await browser.newPage(),guestB=await browser.newPage();
 pages.push(host,guestA,guestB);
 for(const [page,name] of [[host,'방장'],[guestA,'참가자A'],[guestB,'참가자B']]){
  page.on('pageerror',error=>pageErrors.push(name+': '+error.message));
 }
 await connectLobby(host,base,port,'방장');
 await host.locator('#onlineCreate').click();
 await host.waitForFunction(()=>document.querySelector('#onlineRoom')?.classList.contains('show'));
 const code=(await host.locator('#onlineCodeView').textContent()).trim();
 assert.match(code,/^[A-F0-9]{6}$/,'room code is shown');

 for(const [page,name] of [[guestA,'참가자A'],[guestB,'참가자B']]){
  await connectLobby(page,base,port,name);
  await page.locator('#onlineCode').fill(code);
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
 assert.ok(after.x<before.x-15,'guest movement must reach the host simulation');
 assert.ok(hostAfter.x>hostBefore.x+15,'host movement must update locally');
 assert.deepEqual(pageErrors,[],'browser pages have no uncaught JavaScript errors');
});
