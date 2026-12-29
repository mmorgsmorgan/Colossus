import test from 'node:test';
import assert from 'node:assert/strict';
import {createActor,simulateActor} from '../src/dynamics.js';
import {resizeActor} from '../src/body.js';
import {resolveCombat,rivalInput} from '../src/combat.js';
import {assistPunch,selectStrikeTarget,updateGroupProtection,groupAttackSlots,pacedRivalInput,fairNpcStrike} from '../src/group-combat.js';
import {SIZE} from '../src/terrain.js';
const flat={heights:new Float32Array(SIZE*SIZE).fill(2),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(6),buildings:[],trees:[],destroyed:new Set()};
const make=(id,x,z,npc=false,height=18)=>{const a=createActor(id,id,{x,z,y:2});resizeActor(a,height);return Object.assign(a,{active:true,invulnerable:0,npc,sandboxCombat:true,role:'hunter',aiClock:0,home:{x,z}});};
test('five actual rivals attacking an idle player for ten seconds never burstkill and still deal damage',()=>{
 const player=make('player',0,0),bots=Array.from({length:5},(_,i)=>{const angle=i*2*Math.PI/5;return Object.assign(make('bot'+i,7*Math.sin(angle),7*Math.cos(angle),true),{yaw:angle+Math.PI});});
 const events=[];
 for(let i=0;i<600;i++){
   updateGroupProtection(player,1/60);simulateActor(player,{},1/60,flat,()=>{},0);
   const slots=groupAttackSlots(bots,[player],i/60);
   for(const b of bots){b.aiClock+=1/60;simulateActor(b,pacedRivalInput(b,rivalInput(b,[player],flat),slots,i/60),1/60,flat,()=>{},0);}
   resolveCombat([player,...bots],1/60,e=>events.push(e));
   assert.ok(!player.dead,'survives at least 10 s under five rivals');
 }
 const hits=events.filter(e=>e.target==='player');
 console.log('five-rival result',hits.length,'hits,',player.health.toFixed(1),'/',player.maxHealth.toFixed(1),'HP, shield',player.shield.toFixed(1));
 assert.ok(hits.length>=3);assert.ok(player.health<player.maxHealth&&player.health>player.maxHealth*.3);
 assert.equal(events.some(e=>e.target.startsWith('bot')&&e.attacker.startsWith('bot')),false);
});
test('group protection never weakens player strikes or shared-mode NPC damage',()=>{
 const player=make('player',0,0),bot=make('bot',0,7,true);
 assert.deepEqual(fairNpcStrike(player,bot,100,15),{damage:100,impulse:15});
 player.sandboxCombat=false;assert.deepEqual(fairNpcStrike(bot,player,100,15),{damage:100,impulse:15});
});
test('alternating rear and front target assists turn physically before swing and land each punch',()=>{
 const player=make('player',0,0),rear=make('rear',0,-7,true),front=make('front',0,7,true);
 player.yaw=Math.PI;const bots=[rear,front],hits=[];
 // Tap, release, and let the buffered pre-turn complete; no teleport.
 for(let n=0;n<2;n++){
   const expected=n===0?rear:front;
   const before=hits.length;
   for(let i=0;i<100;i++){
     const oldYaw=player.yaw;
     const input=assistPunch(player,{punch:i===0,punchPressed:i===0},bots,flat,1/60);
     simulateActor(player,input,1/60,flat,()=>{},0);
     assert.ok(Math.abs(Math.atan2(Math.sin(player.yaw-oldYaw),Math.cos(player.yaw-oldYaw)))<=7/60+.0001);
     resolveCombat([player,...bots],1/60,e=>hits.push(e));
   }
   assert.ok(hits.slice(before).some(e=>e.target===expected.id),'selected target actually hit');
 }
 assert.equal(player.lastLockTarget,'front');
 assert.ok(!player.lockPreparing);
 // After fight normal movement aims independently again.
 simulateActor(player,{right:1},.1,flat,()=>{},0);assert.ok(Math.sin(player.yaw)>0);
});
test('assist excludes unreachable heights, far opponents and any building-hidden opponent',()=>{
 const a=make('a',0,0),near=make('near',0,7,true),far=make('far',0,100,true),tiny=make('tiny',0,4,true,1.8);
 const wall={...flat,buildings:[{id:'wall',x:0,z:3.5,y:0,w:4,d:.08,h:20,angle:0}]};
 assert.equal(selectStrikeTarget(a,[near,far,tiny],wall),null);
 assert.equal(selectStrikeTarget(a,[far,tiny],flat),null);
 assert.equal(selectStrikeTarget(a,[near],flat).id,'near');
});

 test('three reachable Titans take turns receiving actual buffered punches before repeating',()=>{
  const player=make('player',0,0),bots=Array.from({length:3},(_,i)=>{const angle=i*2*Math.PI/3;return make('bot'+i,7*Math.sin(angle),7*Math.cos(angle),true)});
  const targets=[];
  for(let n=0;n<3;n++){
    const events=[];
    for(let i=0;i<100;i++){const input=assistPunch(player,{punch:i===0,punchPressed:i===0},bots,flat,1/60);simulateActor(player,input,1/60,flat,()=>{},0);resolveCombat([player,...bots],1/60,e=>events.push(e));}
    assert.ok(events.some(e=>e.target===player.lastLockTarget));targets.push(player.lastLockTarget);
  }
  assert.equal(new Set(targets).size,3);
 });
