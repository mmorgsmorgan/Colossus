import assert from 'node:assert/strict';
import test from 'node:test';
import { nearbyRock, canLiftRock, updateRockInput, rockCarryPoint, dropRock } from '../src/rocks.js';
import { ROCK_WINDUP } from '../src/techniques.js';
import { punchPose } from '../src/punch.js';
import { SIZE } from '../src/terrain.js';

const terrain={heights:new Float32Array(SIZE*SIZE).fill(3),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(6),buildings:[],trees:[],destroyed:new Set(),rocks:[]};
const actor=()=>({id:'a',height:8,x:0,z:0,y:3,yaw:0,active:true,grounded:true,stagger:0});
const stone=(id,x,z,size=1)=>({id,x,z,y:3,size,kind:2});
test('lift selects a reachable eligible stone and respects growth, size, elevation and occupancy',()=>{
  const a=actor(),front=stone('front',0,2),back=stone('back',0,-2),big=stone('big',0,.3,3),far=stone('far',0,15);
  terrain.rocks=[big,far,back,front];
  assert.equal(nearbyRock(terrain,a,new Map()).id,'front');
  assert.equal(nearbyRock(terrain,a,new Map([['front',{}]])).id,'back');
  assert.equal(nearbyRock(terrain,{...a,height:3.9},new Map()),undefined);
  assert.equal(canLiftRock(a,big),false);
  assert.equal(canLiftRock({...a,rockLeverage:1.3},stone('bonus',0,0,2.5)),true);
  assert.equal(nearbyRock(terrain,{...a,y:20},new Map()),undefined);
});
test('one press acquires one rock, hold does not launch, second press commits one forward release',()=>{
  const a=actor(),events=[],emit=e=>events.push(e);
  terrain.rocks=[stone('near',0,2)];
  const s={terrain,rocks:new Map()};
  updateRockInput(s,a,{rock:true},.05,emit);
  assert.equal(a.rockId,'near');assert.ok(a.rockLift>0);assert.equal(events.length,1);
  for(let i=0;i<12;i++)updateRockInput(s,a,{rock:true},.05,emit);
  assert.equal(a.rockId,'near');assert.equal(events.length,1);
  updateRockInput(s,a,{},.05,emit);
  updateRockInput(s,a,{rock:true},.05,emit);
  assert.equal(a.rockWindup,ROCK_WINDUP);
  for(let i=0;i<16;i++)updateRockInput(s,a,{rock:true},.05,emit);
  assert.equal(events.filter(e=>e.action==='throw').length,1);
  assert.equal(a.rockId,null);assert.ok(events[1].vz>0);
  assert.equal(events[1].vx,0);
});
test('invalid airborne acquisition, oversize shrink and interruptions cannot release a held stone',()=>{
  const a=actor(),events=[],emit=e=>events.push(e),s={terrain,rocks:new Map()};
  terrain.rocks=[stone('near',0,2)];
  a.grounded=false;updateRockInput(s,a,{rock:true},.05,emit);assert.equal(s.rocks.size,0);
  a.grounded=true;updateRockInput(s,a,{},.05,emit);updateRockInput(s,a,{rock:true},.05,emit);
  a.height=3;updateRockInput(s,a,{},.05,emit);
  assert.equal(s.rocks.size,0);assert.equal(a.rockId,null);assert.equal(events.at(-1).action,'return');
  a.height=8;updateRockInput(s,a,{rock:true},.05,emit);dropRock(s,a,emit);
  assert.equal(a.rockSize,0);assert.equal(s.rocks.size,0);
});
test('rock pose pulls the loaded stone toward the chest, with finite articulated arms and opposing grips',()=>{
  const a=actor(),held=rockCarryPoint(a,1);
  const loaded=rockCarryPoint({...a,rockWindup:ROCK_WINDUP},1);
  assert.ok(loaded.z<held.z);assert.ok(loaded.y>held.y);
  for (const radius of [.10,.25,.45]){
    const pose=punchPose(.4,1,0,'grapple',{radius,load:.5,lift:.1,release:0,y:1.28,z:.5});
    assert.ok(pose.rotations.flat().every(Number.isFinite));
    assert.ok(pose.arms[-1].fist[0]<pose.arms[1].fist[0]);
  }
});
