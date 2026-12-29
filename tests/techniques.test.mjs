import assert from 'node:assert/strict';
import test from 'node:test';
import { createActor, simulateActor } from '../src/dynamics.js';
import { resizeActor, swingDuration } from '../src/body.js';
import { resolveCombat, resolveGrapples } from '../src/combat.js';
import { advanceSession, applyPlayerCommand } from '../src/session.js';
import { SIZE } from '../src/terrain.js';

const terrain={heights:new Float32Array(SIZE*SIZE).fill(3),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(6),buildings:[],trees:[],destroyed:new Set()};
function fighters(height=18,targetHeight=height,targetZ=height*.40){
  const a=createActor('a','Attacker',{x:0,z:0,y:3}),b=createActor('b','Defender',{x:0,z:targetZ,y:3});
  resizeActor(a,height);resizeActor(b,targetHeight);
  Object.assign(a,{active:true,yaw:0,invulnerable:0});
  Object.assign(b,{active:true,yaw:Math.PI,invulnerable:0});
  return [a,b];
}
function step(actors,events,input={},defence={}){
  simulateActor(actors[0],input,.05,terrain,()=>{},0);
  simulateActor(actors[1],defence,.05,terrain,()=>{},0);
  const emit=event=>events.push(event);
  resolveCombat(actors,.05,emit);
  resolveGrapples(actors,.05,emit);
}
function punch(heavy,blocking){
  const actors=fighters(),events=[];
  step(actors,events,{punch:true,block:heavy},{block:blocking});
  const duration=swingDuration(actors[0]);
  let firstHit=0;
  for(let i=1;i<38;i++){
    step(actors,events,{},{block:blocking});
    if(events.length&&!firstHit)firstHit=(i+1)*.05;
  }
  assert.equal(events.length,1);
  return {event:events[0],firstHit,duration};
}
function grab(actors,events){
  step(actors,events,{block:true,stomp:true});
  for(let i=0;i<7;i++)step(actors,events);
}

test('heavy punch winds up longer, penetrates guard and hits once',()=>{
  const light=punch(false,true),heavy=punch(true,true);
  assert.equal(heavy.event.attack,'heavy');
  assert.ok(heavy.event.blocked);
  assert.ok(heavy.event.damage>light.event.damage*2);
  assert.ok(heavy.firstHit>light.firstHit+.25);
  assert.ok(heavy.duration>light.duration*1.4);
});

test('small bodies cannot use heavy punch and a stagger cancels its windup',()=>{
  const small=fighters(9),events=[];
  step(small,events,{punch:true,block:true});
  assert.equal(small[0].punching,false);
  const actors=fighters();
  step(actors,events,{punch:true,block:true});
  actors[0].stagger=.35;
  for(let i=0;i<24;i++)step(actors,events);
  assert.equal(events.length,0);
  assert.equal(actors[0].punching,false);
});

test('Titan grapple shoves while Towering grapple launches the target',()=>{
  for(const height of [18,32]){
    const actors=fighters(height),events=[];
    grab(actors,events);
    assert.equal(actors[0].grabTarget,'b');
    assert.equal(actors[1].grabbedBy,'a');
    const startingZ=actors[1].z;
    step(actors,events,{}, {forward:1,jump:true});
    assert.equal(actors[1].z,startingZ);
    step(actors,events,{punch:true});
    assert.equal(actors[0].grabTarget,null);
    assert.equal(actors[1].grabbedBy,null);
    assert.equal(events.at(-1).attack,height>=30?'throw':'shove');
    assert.ok(actors[1].knockZ>0);
    assert.equal(actors[1].grounded,height<30);
  }
});

test('grips miss behind and against a substantially larger rival',()=>{
  for(const actors of [fighters(18,18,-4),fighters(18,30,4),fighters(18,18,50)]){
    const events=[];
    grab(actors,events);
    assert.equal(actors[0].grabTarget,null);
    assert.equal(actors[1].grabbedBy,null);
  }
});

test('a ready dodge breaks the grip first and disconnected actors release both sides',()=>{
  const actors=fighters(),events=[];
  grab(actors,events);
  step(actors,events,{punch:true},{dodge:true});
  assert.equal(events.at(-1).action,'escape');
  assert.equal(actors[1].health,actors[1].maxHealth);
  assert.ok(actors[1].dodgeCooldown>0);

  const [holder,target]=fighters();
  grab([holder,target],[]);
  resolveGrapples([target],.05);
  resolveGrapples([holder],.05);
  assert.equal(holder.grabTarget,null);
  assert.equal(target.grabbedBy,null);
});

test('the session retains the modifier when a chord begins and ends between snapshots',()=>{
  const [actor,other]=fighters(),a={actor,input:{},pending:{},rate:0},b={actor:other,input:{},pending:{},rate:0};
  const session={players:new Map([['a',a],['b',b]]),terrain,rivals:[],rocks:new Map(),tick:0,events:0,stats:{footprints:0,fallen:0,broken:0}};
  applyPlayerCommand(session,a,{type:'input',block:true,punch:true},()=>{},0);
  applyPlayerCommand(session,a,{type:'input'},()=>{},10);
  advanceSession(session,.05,()=>{},50);
  assert.equal(actor.punchKind,'heavy');
  assert.equal(actor.punching,true);
});

test('an input timeout releases movement and preserves the attack heading',()=>{
  const [actor,other]=fighters(),a={actor,input:{},pending:{},rate:0},b={actor:other,input:{},pending:{},rate:0};
  const session={players:new Map([['a',a],['b',b]]),terrain,rivals:[],rocks:new Map(),tick:0,events:0,stats:{footprints:0,fallen:0,broken:0}};
  const events=[],emit=event=>events.push(event);
  applyPlayerCommand(session,a,{type:'input',punch:true,block:true},emit,0);
  applyPlayerCommand(session,a,{type:'input',forward:-1,turn:-1},emit,5);
  for(let i=1;i<=24;i++)advanceSession(session,.05,emit,i*50);
  assert.equal(a.input.forward,undefined);
  assert.equal(a.input.turn,undefined);
  assert.ok(Math.abs(actor.yaw)<.05);
  assert.ok(events.some(event=>event.type==='combat'&&event.attack==='heavy'));
});

test('manual movement and turning set heading independently of a view angle',()=>{
  const [actor]=fighters();
  for(let i=0;i<17;i++)simulateActor(actor,{right:-1,yaw:i*.7},.05,terrain,()=>{},0);
  assert.ok(actor.x< -5);
  assert.equal(actor.z,0);
  assert.ok(Math.abs(actor.yaw+Math.PI/2)<.002);
  const facing=actor.yaw;
  for(let i=0;i<5;i++)simulateActor(actor,{block:true,yaw:Math.PI},.05,terrain,()=>{},0);
  assert.equal(actor.yaw,facing);
  simulateActor(actor,{turn:-1,yaw:Math.PI,block:true},.05,terrain,()=>{},0);
  assert.ok(actor.yaw>facing);
});

test('a committed player swing hits only within the manual facing through view changes',()=>{
  const [actor,front]=fighters(),[,behind]=fighters(18,18,-4);
  behind.id='behind';
  const session={players:new Map(),terrain,rivals:[],rocks:new Map(),tick:0,events:0,stats:{footprints:0,fallen:0,broken:0}};
  for(const fighter of [actor,front,behind])session.players.set(fighter.id,{actor:fighter,input:{},pending:{},rate:0,lastInput:0});
  const player=session.players.get(actor.id),events=[],emit=event=>events.push(event);
  for(let i=0;i<16;i++){
    const now=i*50;
    applyPlayerCommand(session,player,{type:'input',punch:i===0,turn:1,yaw:i*.4,faceYaw:Math.PI},emit,now);
    advanceSession(session,.05,emit,now);
    assert.equal(actor.yaw,0);
  }
  assert.deepEqual(events.filter(event=>event.type==='combat').map(event=>event.target),[front.id]);
});

test('grappling a rival off center keeps both player headings and shoves forward',()=>{
  const actors=fighters(),[holder,target]=actors,events=[];
  target.x=2;
  target.yaw=1;
  grab(actors,events);
  assert.equal(holder.grabTarget,target.id);
  assert.equal(holder.yaw,0);
  assert.equal(target.yaw,1);
  step(actors,events,{punch:true});
  assert.equal(target.knockX,0);
  assert.ok(target.knockZ>0);
});
