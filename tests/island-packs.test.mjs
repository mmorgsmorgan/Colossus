import test from 'node:test';
import assert from 'node:assert/strict';
import {SIZE,HALF,generateTerrain} from '../src/terrain.js';
import {createSession,seatPlayer,snapshot,advanceSession} from '../src/session.js';
import {advanceIslandPacks,updateUltimate,updateIndividualAggro,FORMS} from '../src/island-packs.js';
import {createActor} from '../src/dynamics.js';
import {sanctuaryEligible,interactLandmark} from '../src/landmarks.js';
import {resizeActor} from '../src/body.js';
import {resolveRockHit,resolveStomp,hittable} from '../src/combat.js';
const heights=new Float32Array(SIZE*SIZE).fill(6),materials=new Uint8Array(SIZE*SIZE);
for(const [cx,cz] of [[0,0],[340,300],[-340,300],[340,-340]])for(let z=cz-115;z<cz+116;z++)materials.fill(6,(z+HALF)*SIZE+cx+HALF-115,(z+HALF)*SIZE+cx+HALF+116);
const world={seed:7,heights,materials,deformation:new Float32Array(SIZE*SIZE),spawn:{x:0,z:0,y:6},villages:[{x:340,z:300},{x:-340,z:300},{x:340,z:-340}],trees:[],buildings:[],rocks:[]};
const setup=(base=world)=>{const s=createSession(base,{undying:true,islandPacks:true});const p=seatPlayer(s,'player','Explorer');p.actor.active=true;resizeActor(p.actor,12);return {s,p:p.actor};};
test('only one island pack enters the simulation, all five regulars distinct from hidden boss',()=>{
 const {s,p}=setup(),events=[];
 assert.equal(snapshot(s).enemies.length,0);
 advanceSession(s,.05,e=>events.push(e));
 const initial=snapshot(s).enemies;
 assert.equal(initial.length,5);assert.ok(initial.every(a=>a.sandboxRegular));
 assert.equal(new Set(initial.map(a=>a.regularForm)).size,4);
 const first=s.islandPacks.current;
 Object.assign(p,{x:340,z:300,y:6});
 advanceSession(s,.05,e=>events.push(e));
 assert.notEqual(s.islandPacks.current,first);
 assert.equal(snapshot(s).enemies.length,5);
 assert.ok(snapshot(s).enemies.every(a=>a.islandId===s.islandPacks.current));
 Object.assign(p,{x:0,z:0,y:6});
 advanceSession(s,.05,e=>events.push(e));
 assert.deepEqual(snapshot(s).enemies.map(a=>a.id),initial.map(a=>a.id));
});
test('pack wipe permanently unlocks local boss, which never emerges on other islands',()=>{
 const {s,p}=setup(),emit=()=>{};
 advanceSession(s,.05,emit);
 const group=s.islandPacks.islands.get(s.islandPacks.current),boss=group.boss;
 Object.assign(p,{x:boss.site.x,z:boss.site.z,y:6});resizeActor(p,Math.max(20,boss.spec.minHeight));
 for(let i=0;i<55;i++)advanceSession(s,.05,emit);
 assert.equal(boss.state,'hidden');
 for(const a of group.actors){a.dead=true;a.health=0;a.ultimatePhase='spent';a.deadTime=8;}
 for(let i=0;i<55;i++)advanceSession(s,.05,emit);
 assert.equal(group.cleared,true);assert.equal(boss.state,'alive');
 assert.equal(snapshot(s).enemies.filter(a=>a.undying).length,1);
 Object.assign(p,{x:340,z:300,y:6});advanceSession(s,.05,emit);
 assert.ok(!snapshot(s).enemies.some(a=>a.id===boss.actor.id));
 Object.assign(p,{x:boss.site.x,z:boss.site.z,y:6});advanceSession(s,.05,emit);
 assert.equal(snapshot(s).enemies.filter(a=>a.sandboxRegular).length,0);
 boss.actor.dead=true;boss.actor.health=0;
 for(let i=0;i<160;i++)advanceSession(s,.05,emit);
 assert.equal(boss.state,'cleared');assert.equal(snapshot(s).enemies.length,0);
});
test('four ultimates only release once after telegraph and do not one-shot player',()=>{
 for(const spec of FORMS){
  const a=createActor(spec.id,spec.name,{x:0,z:0,y:6}),p=createActor('p','Player',{x:0,z:5,y:6});
  resizeActor(a,spec.height);a.sandboxRegular=true;a.regularForm=spec.id;a.ultimatePhase='ready';a.active=p.active=true;p.invulnerable=0;a.health=a.maxHealth*.1;a.yaw=0;
  const msgs=[],emit=e=>msgs.push(e);
  updateUltimate(a,[p],.05,emit);assert.equal(a.ultimatePhase,'warning');
  updateUltimate(a,[p],1.5,emit);assert.equal(a.ultimatePhase,'warning');
  updateUltimate(a,[p],.6,emit);assert.equal(a.ultimatePhase,'spent');
  updateUltimate(a,[p],10,emit);
  assert.deepEqual(msgs.filter(e=>e.type==='titanUltimate').map(e=>e.action),['warning','release']);
  assert.ok(p.health>p.maxHealth*.9);
  if(spec.id==='crest')assert.ok(a.height>spec.height);
  if(spec.id==='mist')assert.ok(a.dodgeTime>0);
  if(['stone','ember'].includes(spec.id))assert.ok(p.health<p.maxHealth);
 }
});
test('a lethal hit on unspent regular leaves room for warning and final ultimate, then actual death',()=>{
 const a=createActor('a','A',{x:0,z:0,y:6}),b=createActor('b','B',{x:1,z:0,y:6});
 Object.assign(b,{health:1,sandboxRegular:true,regularForm:'stone',ultimatePhase:'ready'});
 const hit=()=>resolveRockHit({thrower:a,size:10,vx:5,vz:0},b,b,()=>{});
 hit();assert.equal(b.dead,false);assert.equal(b.health,1);
 updateUltimate(b,[],.1,()=>{});updateUltimate(b,[],3,()=>{});
 hit();assert.equal(b.dead,true);
});
test('seed 7 starter island can spawn five playable regular Titans',()=>{
 const base=generateTerrain(7),{s,p}=setup(base);
 advanceSession(s,.05,()=>{});
 const regular=snapshot(s).enemies.filter(a=>a.sandboxRegular);
 assert.equal(regular.length,5);
 const distances=regular.map(a=>Math.hypot(a.home.x-p.x,a.home.z-p.z)).sort((a,b)=>a-b);
 console.log('Seed 7 starter territory distances:',distances.map(Math.round));
 assert.ok(distances[0]>=25&&distances[0]<=70);
 assert.ok(distances.at(-1)<=200);
});

test('five regular territories are spaced at entry and proximity activates only nearby individuals',()=>{
 const {s,p}=setup();advanceSession(s,.05,()=>{});
 const group=s.islandPacks.islands.get(s.islandPacks.current),bots=group.actors;
 assert.equal(bots.length,5);
 assert.ok(bots.every(a=>!a.packThreatened&&Math.hypot(a.x-p.x,a.z-p.z)>=20));
 for(let i=0;i<bots.length;i++)for(let j=i+1;j<bots.length;j++)assert.ok(Math.hypot(bots[i].x-bots[j].x,bots[i].z-bots[j].z)>=14);
 const target=bots[0];Object.assign(p,{x:target.x+6,z:target.z,y:target.y});
 advanceSession(s,.05,()=>{});
 assert.ok(target.packThreatened);assert.ok(bots.filter(a=>a.packThreatened).length<5);
 Object.assign(p,{x:0,z:0,y:6});advanceSession(s,.05,()=>{});
 assert.ok(!target.packThreatened);
 Object.assign(p,{x:target.x+6,z:target.z,y:target.y});advanceSession(s,.05,()=>{});
 assert.ok(target.packThreatened);
 // All five may engage if all genuinely overlap the player's local sphere.
 for(const a of bots){a.x=p.x+3;a.z=p.z;updateIndividualAggro(a,p,.05);}
 assert.ok(bots.every(a=>a.packThreatened));
});
test('actual refuge safely interrupts active regular and boss attacks, even with full health after healing',()=>{
 const {s,p}=setup(); const player=s.players.get('player');
 s.landmarks=[{id:'refuge',kind:'rest',x:0,z:0,y:6,cooldown:0}];
 resizeActor(p,4);p.health=p.maxHealth*.3;p.invulnerable=0;
 // Put player outside refuge initially and deploy a local five.
 Object.assign(p,{x:20,z:0,y:6});advanceSession(s,.05,()=>{});
 const group=s.islandPacks.islands.get(s.islandPacks.current),regular=group.actors[0];
 const boss=group.boss;
 const guardian=createActor('guardian','Guardian',{x:3,z:0,y:6});resizeActor(guardian,10);
 Object.assign(guardian,{npc:true,active:true,role:'juggernaut',home:{x:35,z:0,y:6},undying:true,aiClock:0});
 boss.actor=guardian;boss.state='alive';
 Object.assign(regular,{x:3,z:0,y:6,packThreatened:true,punching:true,stompWindup:.1,attackLock:.5});
 Object.assign(guardian,{punching:true,stompWindup:.1,attackLock:1});
 Object.assign(p,{x:0,z:0,y:6,grounded:true,vy:0,vx:0,vz:0,lastHit:0});
 const health=p.health,events=[];
 advanceSession(s,.05,e=>events.push(e));
 assert.ok(p.sanctuaryProtected);
 assert.ok(!regular.packThreatened&&!regular.punching&&!guardian.punching);
 assert.equal(regular.stompWindup,0);assert.equal(guardian.stompWindup,0);
 assert.equal(p.health,health);
 const rock={thrower:guardian,size:7,vx:7,vz:0};
 assert.equal(hittable(p,guardian),false);
 resolveRockHit(rock,p,p,e=>events.push(e));
 resolveStomp({actor:guardian.id,x:p.x,z:p.z,force:9000},[guardian,p],e=>events.push(e));
 assert.equal(p.health,health);
 assert.ok(interactLandmark(s,player,()=>{}));
 for(let i=0;i<85;i++)advanceSession(s,.05,()=>{});
 assert.ok(p.health>health);assert.ok(p.sanctuaryProtected);
 p.health=p.maxHealth;advanceSession(s,.05,()=>{});assert.ok(p.sanctuaryProtected);
 assert.equal(hittable(p,guardian),false);
 Object.assign(p,{x:10,z:0,y:6});advanceSession(s,.05,()=>{});
 assert.equal(p.sanctuaryProtected,false);assert.equal(hittable(p,guardian),true);
 resolveRockHit(rock,p,p,()=>{});assert.ok(p.health<p.maxHealth);
 // Offensive action or overgrowth is ineligible even inside the refuge.
 Object.assign(p,{x:0,z:0,y:6});assert.equal(sanctuaryEligible(s,player,{punch:true}),false);
 resizeActor(p,6);assert.equal(sanctuaryEligible(s,player),false);
});
