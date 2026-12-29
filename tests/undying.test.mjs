import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SIZE,HALF} from '../src/terrain.js';
import {advanceSession,createSession,seatPlayer,snapshot} from '../src/session.js';
import {advanceUndying,createUndyingEncounters,resetUndying,encounterSpawn,OMEN_SECONDS,RETURN_SECONDS,CORPSE_SECONDS} from '../src/undying.js';

const heights=new Float32Array(SIZE*SIZE).fill(6), materials=new Uint8Array(SIZE*SIZE);
for(const [cx,cz] of [[0,0],[340,300],[-340,300],[340,-340]]){
  for(let z=cz-115;z<cz+116;z++)materials.fill(6,(z+HALF)*SIZE+cx+HALF-115,(z+HALF)*SIZE+cx+HALF+116);
}
const base={seed:7,heights,materials,deformation:new Float32Array(SIZE*SIZE),spawn:{x:0,z:0,y:6},villages:[{x:340,z:300},{x:-340,z:300},{x:340,z:-340}],trees:[],buildings:[],rocks:[]};
const create=(index,home,height,expedition,spec)=>({id:'rival-'+index,...home,height,undyingVariant:spec.variant,dead:false});
test('deterministic island selection and hidden snapshot, with legacy sandbox intact',()=>{
  const a=createUndyingEncounters(base),b=createUndyingEncounters(base);
  assert.equal(a.length,3);
  assert.equal(new Set(a.map(e=>e.site.island)).size,3);
  assert.deepEqual(a.map(e=>e.site),b.map(e=>e.site));
  const modern=createSession(base,{undying:true});
  assert.equal(snapshot(modern).enemies.length,0);
  const legacy=createSession(base);
  assert.equal(snapshot(legacy).enemies.length,3);
  assert.equal(snapshot(legacy).enemies[0].undyingVariant,'bone');
  assert.equal(seatPlayer(modern,'p','P').actor.undyingVariant,undefined);
});
test('size + island + omen are required; safe spawn and delayed return with departure',()=>{
  const session=createSession(base,{undying:true,rivalLimit:1});
  const [e]=session.undying,events=[];
  const p={x:0,z:0,height:5,active:true,dead:false};
  const step=dt=>advanceUndying(session,[p],dt,event=>events.push(event),create);
  step(3); assert.equal(e.state,'hidden');
  Object.assign(p,{x:e.site.x,z:e.site.z,height:4});step(3);assert.equal(e.state,'hidden');
  p.height=5;step(.05);assert.equal(e.state,'omen');assert.equal(snapshot(session).enemies.length,0);
  step(OMEN_SECONDS-.1);assert.equal(snapshot(session).enemies.length,0);
  step(.2);assert.equal(e.state,'alive');
  assert.ok(Math.hypot(e.actor.x-p.x,e.actor.z-p.z)>e.spec.height*.35+p.height*.28+5);
  assert.equal(snapshot(session).enemies.length,1);
  e.actor.dead=true;step(.05);assert.equal(e.state,'fallen');
  step(CORPSE_SECONDS+1);assert.equal(snapshot(session).enemies.length,0);
  step(RETURN_SECONDS+1);assert.equal(e.state,'cooldown');
  p.x+=e.spec.radius*2;step(1);assert.equal(e.state,'hidden');
  p.x=e.site.x;step(1);assert.equal(e.state,'omen');step(OMEN_SECONDS+.1);
  assert.equal(e.visits,2);
  assert.deepEqual(events.filter(x=>x.action!=='hint').map(x=>x.action),['omen','arrived','defeated','omen','arrived']);
  resetUndying(session);assert.equal(e.visits,0);assert.equal(snapshot(session).enemies.length,0);
});
test('no emergence if the encounter island is left while the omen is running',()=>{
  const session=createSession(base,{undying:true,rivalLimit:1}),[e]=session.undying;
  const p={x:e.site.x,z:e.site.z,height:10,active:true,dead:false};
  advanceUndying(session,[p],.1,()=>{},create);p.x+=e.spec.radius*2;
  advanceUndying(session,[p],OMEN_SECONDS+1,()=>{},create);
  assert.equal(e.state,'cooldown');assert.equal(snapshot(session).enemies.length,0);
});

test('authoritative solo session emits a real actor only after omen and keeps hidden rivals off snapshot',()=>{
  const session=createSession(base,{undying:true,rivalLimit:1}),[e]=session.undying;
  const p=seatPlayer(session,'player','Explorer');
  Object.assign(p.actor,{x:e.site.x,z:e.site.z,y:6,height:5,active:true,grounded:true});
  const events=[];
  for(let i=0;i<40;i++)advanceSession(session,.05,m=>events.push(m),performance.now());
  assert.equal(e.state,'omen');assert.equal(snapshot(session).enemies.length,0);
  for(let i=0;i<15;i++)advanceSession(session,.05,m=>events.push(m),performance.now());
  const [rival]=snapshot(session).enemies;
  assert.equal(rival.name,'The Bonebound');assert.equal(rival.undyingVariant,'bone');
  assert.equal(rival.npc,true);assert.ok(rival.health>0);
  assert.equal(events.filter(e=>e.type==='undying'&&e.action==='arrived').length,1);
});
