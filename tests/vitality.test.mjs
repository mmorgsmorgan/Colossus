import test from 'node:test';
import assert from 'node:assert/strict';
import {createActor,simulateActor} from '../src/dynamics.js';
import {resizeActor} from '../src/body.js';
import {createSession,seatPlayer,applyPlayerCommand,snapshot} from '../src/session.js';
import {resolveCombat,resolveRockHit} from '../src/combat.js';
import {SIZE} from '../src/terrain.js';
import {vitalityCapacity,shieldCapacity,defenseFactor,punchStrength,absorbDamage,rechargeShield,SHIELD_DELAY} from '../src/vitality.js';
const make=h=>{const a=createActor('p','P',{x:0,z:0,y:1});resizeActor(a,h);a.active=true;return a;};
const hit=(a,b,heavy=false)=>absorbDamage(b,punchStrength(a.height)*(heavy?1.62:1),heavy?'heavy':'punch',false);
function count(attackerHeight,targetHeight,heavy=false){
 const a=make(attackerHeight),b=make(targetHeight);let hits=0;
 while(b.health>0&&hits<100){hit(a,b,heavy);hits++;}
 return hits;
}
test('all size brackets scale attack, defense, vitality and shield smoothly with bounded vitality loss',()=>{
 const heights=[1.8,4,12,30,60,90];
 for(let i=1;i<heights.length;i++){
  const a=heights[i-1],b=heights[i];
  assert.ok(punchStrength(b)>punchStrength(a));
  assert.ok(vitalityCapacity(b)<vitalityCapacity(a));
  assert.ok(shieldCapacity(b)<shieldCapacity(a));
  assert.ok(defenseFactor(b)>defenseFactor(a));
 }
 assert.equal(vitalityCapacity(1.8),600);
 assert.equal(vitalityCapacity(90),468);
 assert.equal(shieldCapacity(90),95);
});
test('large giants survive more than three consecutive landed punches/heavies while attacks remain meaningfully stronger',()=>{
 assert.ok(count(90,90)>=6);
 assert.ok(count(90,90,true)>=4);
 assert.ok(count(90,12)<count(12,12));
 assert.ok(count(90,12)>count(90,90));
 assert.ok(count(12,90)>count(90,90));
 console.log('Landed-hit TTK: 90v90 light',count(90,90),'heavy',count(90,90,true),'90v12 light',count(90,12),'12v90 light',count(12,90));
});
test('shield absorbs finite damage and cannot infinitely regenerate in a fight',()=>{
 const a=make(45),b=make(45);
 const h=b.health,s=b.shield;
 const first=hit(a,b);
 assert.ok(first.shieldDamage>0&&first.healthDamage>0);
 assert.equal(b.health,h-first.healthDamage);
 assert.equal(b.shield,s-first.shieldDamage);
 for(let i=0;i<4;i++){rechargeShield(b,1);hit(a,b);}
 assert.ok(b.shield<s);
 assert.equal(b.shieldDelay,SHIELD_DELAY);
 const old=b.shield;rechargeShield(b,SHIELD_DELAY-1);assert.equal(b.shield,old);
 // Recharge is slow and cannot restore life, even after a long rest.
 const health=b.health;rechargeShield(b,2);assert.ok(b.shield>old);
 rechargeShield(b,100);assert.equal(b.shield,b.maxShield);assert.equal(b.health,health);
 b.shield=0;b.blocking=true;rechargeShield(b,20);assert.equal(b.shield,0);
});
test('resizing keeps vitality and shield damage fractions, including a broken shield',()=>{
 const a=make(8);a.health*=.3;a.shield*=.2;a.shieldDelay=9;
 resizeActor(a,90);resizeActor(a,1.8);
 assert.ok(Math.abs(a.health/a.maxHealth-.3)<1e-10);
 assert.ok(Math.abs(a.shield/a.maxShield-.2)<1e-10);
 assert.equal(a.shieldDelay,9);
 a.shield=0;resizeActor(a,90);resizeActor(a,1.8);assert.equal(a.shield,0);
});

const flat={heights:new Float32Array(SIZE*SIZE).fill(2),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(6),buildings:[],trees:[],destroyed:new Set(),villages:[],rocks:[],spawn:{x:0,z:0,y:2},coast:{x:90,z:30,y:2}};
test('real consecutive simulated punch swings cannot instantly kill a giant',()=>{
  const a=make(60),b=make(60);a.id='attacker';b.id='defender';a.yaw=0;b.yaw=Math.PI;
  const hits=[];
  for(let swing=0;swing<12&&!b.dead;swing++){
    // Reset spacing between landed blows, but never HP/shield/resources.
    Object.assign(a,{x:0,z:0,y:2,yaw:0,punchLatch:false,punchCooldown:0,punching:false});
    Object.assign(b,{x:0,z:60*.46,y:2,yaw:Math.PI,knockX:0,knockZ:0,stagger:0,fallTime:0,invulnerable:0});
    for(let i=0;i<35;i++){
      simulateActor(a,{punch:i===0,yaw:-Math.PI},.05,flat,()=>{},0);
      simulateActor(b,{yaw:0},.05,flat,()=>{},0);
      resolveCombat([a,b],.05,e=>hits.push(e));
    }
  }
  assert.ok(b.dead);
  assert.ok(hits.length>=6&&hits.length<=12);
  assert.ok(hits[0].shieldDamage>0&&hits[0].healthDamage>0);
  console.log('Real 60m vs 60m landed punches to defeat:',hits.length);
});
test('rock impact uses shield and same maximum hit cap even with extreme projectile size',()=>{
  const b=make(90),a=make(90);a.id='thrower';
  let event;
  resolveRockHit({thrower:a,size:100,vx:10,vz:1},b,{x:b.x,y:b.y,z:b.z},e=>event=e);
  assert.equal(event.attack,'rock');assert.ok(event.shieldDamage>0);
  assert.ok(event.damage<=b.maxHealth*.22);
  assert.ok(b.health>b.maxHealth*.78);
});
test('ordinary travel preserves shield fraction and recharge delay instead of refilling it',()=>{
  const session=createSession(flat,{rivalLimit:0}),p=seatPlayer(session,'p','P');
  resizeActor(p.actor,18);p.actor.active=true;p.actor.shield*=.2;p.actor.shieldDelay=7;
  applyPlayerCommand(session,p,{type:'travel',place:'coast'},()=>{});
  const a=snapshot(session).players[0];
  assert.ok(Math.abs(a.shield/a.maxShield-.2)<1e-9);
  assert.equal(a.shieldDelay,7);
});
