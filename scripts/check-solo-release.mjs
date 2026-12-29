import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve('dist'),origin='http://127.0.0.1:4173',deployed=process.env.COLOSSUS_RELEASE_URL;
const base=deployed||origin;const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']});
const errors=[],sockets=[],external=[],requests=[];
const mime={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.webp':'image/webp','.mp3':'audio/mpeg','.wav':'audio/wav','.wasm':'application/wasm','.json':'application/json'};
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==new URL(base).origin){external.push(u.origin);return r.abort();}requests.push(u.pathname);if(deployed)return r.continue();const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));if(!file.startsWith(root+path.sep))return r.fulfill({status:404,body:'Not found'});try{const bytes=await readFile(file);return r.fulfill({status:200,body:bytes,contentType:mime[path.extname(file)]||'application/octet-stream'});}catch{return r.fulfill({status:404,body:'Not found'});}});
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('websocket',ws=>sockets.push(ws.url()));page.on('console',m=>{if(m.type()==='error'&&/THREE.WebGLProgram|Shader Error|INVALID_OPERATION/.test(m.text()))errors.push(m.text());});
 await page.goto(base+'/?mode=multiplayer&room=legacy&quality=low&debug=1',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.__colossus?.actor&&document.querySelector('#loading').hidden,null,{timeout:180000});
 assert.match(await page.locator('.edition').innerText(),/SINGLE PLAYER/);assert.equal(await page.getByText('Multiplayer Sandbox',{exact:true}).count(),0);assert.equal(await page.locator('#find-rival').count(),0);
 await page.locator('#begin').tap();await page.locator('#size-hold').tap();
 await page.evaluate(()=>{const g=window.__colossus,e=g.engine;e.renderer.render=()=>{};});
 const initial=await page.evaluate(()=>({x:window.__colossus.actor.x,z:window.__colossus.actor.z,players:window.__colossus.players.length}));assert.equal(initial.players,1);
 const hit=await page.evaluate(()=>['#joystick','#touch-punch','#touch-block','#touch-dodge','#touch-jump','#size-grow','#size-hold','#size-shrink','#target-lock'].map(s=>{const n=document.querySelector(s),b=n.getBoundingClientRect(),t=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return {s,h:b.height,hit:t===n||n.contains(t)};}));
 assert.ok(hit.every(r=>r.h>=44&&r.hit));
 const cdp=await ctx.newCDPSession(page),joy=await page.locator('#joystick').boundingBox(),p={x:joy.x+joy.width/2,y:joy.y+joy.height*.5,id:1,radiusX:7,radiusY:7,force:1};
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...p,y:p.y-39}]});await page.waitForTimeout(700);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 const moved=await page.evaluate(()=>({x:window.__colossus.actor.x,z:window.__colossus.actor.z,punchSeq:window.__colossus.actor.punchSeq}));assert.ok(Math.hypot(moved.x-initial.x,moved.z-initial.z)>.5);
 await page.locator('#touch-punch').tap();await page.waitForFunction(n=>window.__colossus.actor.punchSeq>n,moved.punchSeq);
 assert.ok(requests.every(p=>p!=='/world'&&p!=='/api/room'));assert.deepEqual(sockets,[]);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({mode:'solo',legacyQueryIgnored:true,players:initial.players,moveDistance:Math.hypot(moved.x-initial.x,moved.z-initial.z),punch:true,hit,sockets,errors,externalOrigins:[...new Set(external)]}));
 await ctx.close();
}finally{await browser.close()}
