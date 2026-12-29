import test from 'node:test';
import assert from 'node:assert/strict';
import {generateTerrain} from '../src/terrain.js';
import {advanceSession,applyPlayerCommand,createSession,seatPlayer} from '../src/session.js';
import {ironjawAttack,resolveStomp} from '../src/combat.js';
import {resizeActor,swingDuration} from '../src/body.js';

const base=generateTerrain(7);

function encounter(){
  const session=createSession(base,{rivalLimit:2});
  const player=seatPlayer(session,'scout','Scout');
  const rival=session.rivals[1],events=[];
  let time=0;
  const emit=event=>events.push(event);
  const send=message=>applyPlayerCommand(session,player,message,emit,time);
  send({type:'settings',active:true,height:18,mode:'hold'});
  send({type:'travel',place:'rival'});
  const {actor}=player;
  function step(input={}){
    const yaw=Math.atan2(rival.x-actor.x,rival.z-actor.z)-Math.PI;
    send({type:'input',yaw,...input});
    time+=50;
    advanceSession(session,.05,emit,time);
  }
  function until(ready,input={}){
    for(let i=0;i<100&&!ready();i++)step(input);
    assert.ok(ready(),'Encounter did not reach the expected state');
  }
  function dodge(holdPunch=false){
    until(()=>ironjawAttack(rival)==='heavy',{punch:holdPunch});
    until(()=>rival.punchTime>=swingDuration(rival)*.36,{punch:holdPunch});
    step({dodge:true,punch:holdPunch});
    until(()=>actor.counterTime>0,{punch:holdPunch});
  }
  return {actor,rival,events,session,step,until,dodge};
}

test('Ironjaw pursues the sandbox arrival, fixes his heavy heading, then recovers',()=>{
  const {actor,rival,events,until}=encounter();
  until(()=>ironjawAttack(rival)==='heavy');
  assert.ok(Math.hypot(actor.x-rival.x,actor.z-rival.z)<9);
  const yaw=rival.yaw,x=actor.x,sequence=rival.punchSeq;
  until(()=>ironjawAttack(rival)==='recovering',{right:1});
  assert.equal(rival.yaw,yaw);
  assert.ok(Math.abs(actor.x-x)>3);
  assert.ok(!events.some(e=>e.type==='combat'&&e.target===actor.id));
  until(()=>!rival.attackLock);
  assert.equal(rival.punchSeq,sequence);
});

test('a late dodge protects against the whole swing and one fresh press counters',()=>{
  const {actor,rival,events,dodge,step,until}=encounter();
  dodge();
  assert.equal(actor.counterTarget,rival.id);
  step({punch:true});
  assert.equal(actor.punchKind,'counter');
  assert.equal(actor.counterTime,0);
  until(()=>!rival.attackLock,{punch:true});
  assert.equal(actor.health,actor.maxHealth);
  const counters=events.filter(e=>e.type==='combat'&&e.attack==='counter');
  assert.equal(counters.length,1);
  assert.equal(counters[0].target,rival.id);
  assert.ok(counters[0].damage>80);
});

test('Ironjaw threatens a stationary guard with a readable grab and then shoves',()=>{
  const {actor,rival,events,until}=encounter();
  until(()=>ironjawAttack(rival)==='grab',{block:true});
  assert.ok(rival.grabWindup>=.4);
  until(()=>actor.grabbedBy===rival.id,{block:true});
  until(()=>events.some(event=>event.attack==='shove'&&event.attacker===rival.id),{block:true});
  assert.equal(actor.grabbedBy,null);
  assert.equal(ironjawAttack(rival),'recovering');
});

test('holding Punch leaves the opening available and an expired opening grants no bonus',()=>{
  const {actor,events,dodge,step,until}=encounter();
  actor.punchCooldown=3;
  dodge(true);
  actor.punchCooldown=0;
  step({punch:true});
  assert.equal(actor.punchKind,'light');
  assert.ok(actor.counterTime>0);
  until(()=>actor.counterTime===0);
  step({punch:true});
  assert.equal(actor.punchKind,'light');
  assert.ok(!events.some(e=>e.type==='combat'&&e.attack==='counter'));
});

test('a fresh counter press can wait briefly for a previous attack to recover',()=>{
  const {actor,dodge,step}=encounter();
  dodge();
  actor.punchCooldown=.12;
  step({punch:true});
  assert.equal(actor.punching,false);
  step();
  step();
  assert.equal(actor.punchKind,'counter');
  assert.equal(actor.counterTime,0);
});

test('Ironjaw rewards a dodge inside the stomp radius, with airborne and distant players safe',()=>{
  const {actor,rival}=encounter();
  Object.assign(rival,{x:0,z:0,y:2,attackLock:.7});
  Object.assign(actor,{x:0,z:7,y:2,invulnerable:0,dodgeTime:.2,grounded:true});
  const event={actor:rival.id,x:0,z:0,force:1000},hits=[];
  const stomp=()=>resolveStomp(event,[actor,rival],hit=>hits.push(hit));
  stomp();
  assert.equal(actor.counterTarget,rival.id);
  assert.ok(actor.counterTime>0);
  assert.equal(hits.length,0);
  actor.counterTime=0;
  actor.z=15;
  stomp();
  actor.z=7;
  actor.grounded=false;
  stomp();
  assert.equal(actor.counterTime,0);
  assert.equal(hits.length,0);
  actor.grounded=true;
  actor.dodgeTime=0;
  stomp();
  assert.equal(hits.length,1);
  assert.equal(hits[0].attack,'stomp');
});
