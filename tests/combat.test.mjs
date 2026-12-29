import test from 'node:test';
import assert from 'node:assert/strict';
import {createActor,simulateActor} from '../src/dynamics.js';
import {resizeActor,maxHealth} from '../src/body.js';
import {resolveCombat} from '../src/combat.js';
import {SIZE} from '../src/terrain.js';

const flat={heights:new Float32Array(SIZE*SIZE).fill(2),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(6),buildings:[],trees:[],destroyed:new Set()};
function duel(block=false,height=12,targetZ=height*.46) {
  const a=createActor('a','Attacker',{x:0,z:0,y:2}),b=createActor('b','Defender',{x:0,z:targetZ,y:2});
  for(const actor of [a,b]){resizeActor(actor,height);actor.active=true;actor.invulnerable=0;}
  a.yaw=0;b.yaw=Math.PI;const hits=[],impacts=[];
  for(let i=0;i<24;i++){
    simulateActor(a,{punch:i===0,yaw:-Math.PI},.05,flat,()=>{},0);simulateActor(b,{block,yaw:0},.05,flat,e=>impacts.push(e),0);
    resolveCombat([a,b],.05,e=>hits.push(e),e=>impacts.push(e));
  }
  return {a,b,hits,impacts};
}
test('size decreases maximum health and changing size preserves damage fraction',()=>{
  assert.ok(maxHealth(1.8)>maxHealth(18));assert.ok(maxHealth(18)>maxHealth(90));
  const a=createActor('a','A',{x:0,z:0,y:2});a.health=a.maxHealth*.4;
  resizeActor(a,90);assert.ok(Math.abs(a.health/a.maxHealth-.4)<1e-8);const largeMax=a.maxHealth;
  resizeActor(a,1.8);assert.ok(a.maxHealth>largeMax);assert.ok(Math.abs(a.health/a.maxHealth-.4)<1e-8);
  a.dead=true;resizeActor(a,20);assert.equal(a.health,0);
});
test('growth, indefinite hold and shrink are smooth and bounded',()=>{
  const a=createActor('a','A',{x:0,z:0,y:2});resizeActor(a,18);
  simulateActor(a,{},.1,flat,()=>{},1);assert.ok(a.height>18);const held=a.height;
  for(let i=0;i<100;i++)simulateActor(a,{},.1,flat,()=>{},0);assert.equal(a.height,held);
  for(let i=0;i<300;i++)simulateActor(a,{},.1,flat,()=>{},-1);assert.equal(a.height,1.8);assert.equal(a.maxHealth,600);
});
test('a punch hits once per swing; misses behind and outside reach',()=>{
  const d=duel();assert.equal(d.hits.length,1);assert.ok(d.b.health<d.b.maxHealth);assert.ok(d.hits[0].impulse>0);
  assert.equal(duel(false,12,-8).hits.length,0);assert.equal(duel(false,12,80).hits.length,0);
});
test('a frontal guard reduces damage and knockback while allowing movement',()=>{
  const open=duel(),blocked=duel(true);assert.equal(blocked.hits.length,1);assert.equal(blocked.hits[0].blocked,true);
  assert.ok(blocked.hits[0].damage<open.hits[0].damage*.3);assert.ok(blocked.hits[0].impulse<open.hits[0].impulse*.3);
  const before=blocked.b.x;simulateActor(blocked.b,{block:true,right:1,yaw:0},.1,flat,()=>{},0);assert.ok(blocked.b.x>before);
});
test('larger punches deal more damage; dodging avoids a strike',()=>{
  assert.ok(duel(false,60).hits[0].damage>duel(false,6).hits[0].damage);
  const a=createActor('a','A',{x:0,z:0,y:2}),b=createActor('b','B',{x:0,z:5,y:2});
  for(const actor of [a,b]){resizeActor(actor,12);actor.active=true;actor.invulnerable=0;}
  a.yaw=0;a.punching=true;a.punchTime=.44;b.dodgeTime=.2;
  const hits=[];resolveCombat([a,b],.05,e=>hits.push(e));assert.equal(hits.length,0);
});
test('defeat stops input and growth, emits one mass-based fall impact',()=>{
  const d=duel(false,40);d.b.health=1;d.a.punchCooldown=0;
  d.a.x=d.b.x;d.a.z=d.b.z-16;d.a.yaw=0;
  const hits=[],impacts=[];
  for(let i=0;i<120;i++){
    simulateActor(d.a,{punch:i===0,yaw:-Math.PI},.05,flat,()=>{},0);
    simulateActor(d.b,{forward:1,grow:true,punch:true},.05,flat,e=>impacts.push(e),3);
    resolveCombat([d.a,d.b],.05,e=>hits.push(e));
  }
  assert.ok(d.b.dead);assert.equal(d.b.health,0);assert.equal(impacts.filter(e=>e.kind==='fall').length,1);assert.ok(impacts.find(e=>e.kind==='fall').force>10000);
});
