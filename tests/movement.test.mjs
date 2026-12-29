import test from 'node:test';
import assert from 'node:assert/strict';
import {cameraRelativeInput,visibleCameraYaw,updateSprint} from '../src/movement.js';
import {createActor,simulateActor} from '../src/dynamics.js';
import {generateTerrain} from '../src/terrain.js';
import {stepTarget} from '../src/locomotion.js';
test('screen axes remain exact through full orbital yaw, diagonals and analog input',()=>{
 for(let i=0;i<=72;i++){
  const yaw=i*Math.PI/36,s=Math.sin(yaw),c=Math.cos(yaw);
  assert.ok(Math.abs(Math.sin(visibleCameraYaw({x:10+s*20,z:30+c*20},{x:10,z:30})-yaw))<1e-12);
  for(const [f,r] of [[1,0],[-1,0],[0,1],[0,-1],[.3,-.4],[1,1]]){
   const input=cameraRelativeInput({forward:f,right:r,run:true,punch:true,turn:1},yaw);
   const len=Math.max(1,Math.hypot(f,r));
   assert.ok(Math.abs(input.forward-(f*c+r*s)/len)<1e-12);
   assert.ok(Math.abs(input.right-(r*c-f*s)/len)<1e-12);
   assert.equal(input.turn,0);assert.equal(input.run,true);assert.equal(input.punch,true);
  }
 }
});
test('actual shared simulation follows transformed controls without old X spin',()=>{
 const world=generateTerrain(7);world.buildings=[];
 for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2]){
  const actor=createActor('test','Test',world.spawn),x=actor.x,z=actor.z;
  for(let i=0;i<90;i++)simulateActor(actor,cameraRelativeInput({forward:1,right:0},yaw),1/60,world,()=>{},0);
  assert.ok((actor.x-x)*-Math.sin(yaw)+(actor.z-z)*-Math.cos(yaw)>3);
  assert.ok(Math.abs((actor.x-x)*Math.cos(yaw)-(actor.z-z)*Math.sin(yaw))<.01);
  const before=actor.yaw;
  for(let i=0;i<90;i++)simulateActor(actor,cameraRelativeInput({turn:1},yaw),1/60,world,()=>{},0);
  assert.equal(actor.yaw,before);
  simulateActor(actor,{turn:1},1/60,world,()=>{},0);assert.notEqual(actor.yaw,before,'direct protocol turn remains compatible');
 }
});
test('sprint consumes and replenishes stamina, requires release after exhaustion and leaves NPC untouched',()=>{
 const a={height:90,grounded:true,stamina:100};
 for(let i=0;i<1000;i++)updateSprint(a,true,true,1/60);
 assert.ok(a.sprintExhausted);assert.equal(a.sprinting,false);
 updateSprint(a,false,false,1);assert.ok(!a.sprintExhausted);
 assert.ok(updateSprint(a,true,true,1/60));
 const human={height:1.8,grounded:true,stamina:100},giant={height:90,grounded:true,stamina:100};
 updateSprint(human,true,true,1);updateSprint(giant,true,true,1);assert.ok(giant.stamina<human.stamina);
 const npc={npc:true};assert.equal(updateSprint(npc,true,true,1),true);assert.equal(npc.stamina,undefined);
});
test('run gait gives longer stride, higher swing and continuous cycle',()=>{
 const walk=stepTarget(0, -1,1.65,1,0),run=stepTarget(0,-1,1.65,1,1);assert.ok(run.z>walk.z);
 let prev=run,peak=0;
 for(let i=1;i<=720;i++){const next=stepTarget(i/720*2*Math.PI,-1,1.65,1,1);assert.ok(Math.abs(next.z-prev.z)<.018);assert.ok(Math.abs(next.y-prev.y)<.01);peak=Math.max(peak,next.y);prev=next;}
 assert.ok(peak>.25);
});
