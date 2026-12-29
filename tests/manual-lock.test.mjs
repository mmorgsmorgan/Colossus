import test from 'node:test';
import assert from 'node:assert/strict';
import {createActor,simulateActor} from '../src/dynamics.js';
import {resizeActor} from '../src/body.js';
import {resolveCombat} from '../src/combat.js';
import {assistPunch,commandManualLock,validateManualLock,manualLockRange} from '../src/group-combat.js';
import {SIZE} from '../src/terrain.js';
const flat={heights:new Float32Array(SIZE*SIZE).fill(2),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(6),buildings:[],trees:[],destroyed:new Set()};
const make=(id,x,z,npc=false)=>{const a=createActor(id,id,{x,z,y:2});resizeActor(a,18);return Object.assign(a,{active:true,invulnerable:0,npc,sandboxCombat:true});};
const tick=(a,input,bots,events=[])=>{simulateActor(a,assistPunch(a,input,bots,flat,1/60),1/60,flat,()=>{},0);resolveCombat([a,...bots],1/60,e=>events.push(e));};
test('manual lock stays through actual rear turn, repeated punches, cooldown and explicit switch',()=>{
 const a=make('player',0,0),rear=make('rear',0,-7,true),front=make('front',0,7,true),bots=[rear,front],events=[];
 a.yaw=0;assert.equal(commandManualLock(a,bots,'select','rear'),true);
 for(let n=0;n<2;n++){
  const before=events.length;
  for(let i=0;i<100;i++){
   let yaw=a.yaw;tick(a,{punch:i===0,punchPressed:i===0},bots,events);
   assert.ok(Math.abs(Math.atan2(Math.sin(a.yaw-yaw),Math.cos(a.yaw-yaw)))<=9/60+.00001);
   assert.equal(a.manualLockTarget,'rear');
  }
  assert.ok(events.slice(before).some(e=>e.target==='rear'));assert.ok(!events.slice(before).some(e=>e.target==='front'));
 }
 assert.ok(commandManualLock(a,bots,'next'));assert.equal(a.manualLockTarget,'front');
 assert.ok(commandManualLock(a,bots,'toggle'));assert.equal(a.manualLockTarget,null);
});
test('manual lock cannot silently target nearby opponent or attack through an obstructing wall',()=>{
 const a=make('a',0,0),far=make('far',0,25,true),near=make('near',0,-7,true);
 assert.ok(commandManualLock(a,[far,near],'select','far'));
 const events=[];
 for(let i=0;i<90;i++)tick(a,{punch:true},[far,near],events);
 assert.equal(a.manualLockTarget,'far');assert.equal(a.punchSeq,0);assert.equal(events.length,0);
 far.z=7;const wall={...flat,buildings:[{id:'wall',x:0,z:3.5,y:0,w:4,d:.08,h:20,angle:0}]};
 for(let i=0;i<60;i++){const input=assistPunch(a,{punch:true},[far,near],wall,1/60);simulateActor(a,input,1/60,wall,()=>{},0);}
 assert.equal(a.punchSeq,0);assert.equal(a.lockStatus,'approach');
});
test('lock does not tether locomotion or survive death, sanctuary or out-of-range',()=>{
 const a=make('a',0,0),b=make('b',0,7,true);commandManualLock(a,[b],'toggle');
 for(let i=0;i<60;i++)tick(a,{right:1,run:true},[b]);
 assert.ok(a.x>5);assert.ok(Math.sin(a.yaw)>.8);assert.equal(a.manualLockTarget,'b');
 b.x=a.x+manualLockRange(a,b)*1.2;assert.equal(validateManualLock(a,[b]),null);assert.equal(a.manualLockTarget,null);
 b.x=a.x;b.z=a.z+7;commandManualLock(a,[b],'toggle');b.dead=true;assert.equal(validateManualLock(a,[b]),null);
 b.dead=false;commandManualLock(a,[b],'toggle');a.sanctuaryProtected=true;assert.equal(validateManualLock(a,[b]),null);
 assert.equal(commandManualLock(a,[b],'toggle'),false);
});

test('losing a target while holding punch requires release before auto-targeting',()=>{
 const a=make('a',0,0),b=make('b',0,7,true),c=make('c',0,-7,true);
 commandManualLock(a,[b,c],'select','b');b.dead=true;
 for(let i=0;i<60;i++)tick(a,{punch:true},[b,c]);
 assert.equal(a.punchSeq,0);assert.equal(a.manualLockTarget,null);
 tick(a,{},[b,c]);
 const hits=[];for(let i=0;i<100;i++)tick(a,{punch:i===0,punchPressed:i===0},[b,c],hits);
 assert.ok(hits.some(e=>e.target==='c'));
});
