import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateTerrain,heightAt,materialAt,deformTerrain,SIZE} from '../src/terrain.js';
import {bodyMass,createActor,simulateActor,affectedObjects} from '../src/dynamics.js';

const world=generateTerrain(7);world.destroyed=new Set();
test('reference island generator retains its scale, biomes, forests and reproducible settlements',()=>{
  assert.equal(world.heights.length,SIZE*SIZE);assert.ok(world.trees.length>800);assert.ok(world.buildings.length>30);assert.ok(world.villages.length>2);assert.ok(materialAt(world,world.spawn.x,world.spawn.z)>=4);
  const signature=world.heights.slice(110000,110100);const again=generateTerrain(7);assert.deepEqual(again.heights.slice(110000,110100),signature);assert.deepEqual(again.spawn,world.spawn);assert.deepEqual(again.villages,world.villages);
});
test('mass scales by volume and larger steps deform grass more deeply',()=>{
  assert.equal(bodyMass(1.8),75);assert.equal(bodyMass(3.6),600);
  const w={...world,deformation:new Float32Array(SIZE*SIZE)},p={x:Math.round(world.spawn.x/4)*4,z:Math.round(world.spawn.z/4)*4},before=heightAt(w,p.x,p.z);
  assert.equal(deformTerrain(w,{...p,height:1.8,kind:'step'}),null);
  const small=deformTerrain(w,{...p,height:12,kind:'step',yaw:0}),afterSmall=heightAt(w,p.x,p.z);
  const large=deformTerrain(w,{...p,height:70,kind:'landing',yaw:0});assert.ok(large.depth>small.depth);assert.ok(heightAt(w,p.x,p.z)<afterSmall);assert.ok(afterSmall<before);
});
test('humanoid movement grows continuously and jumping creates a landing impulse',()=>{
  const a=createActor('test','Explorer',world.spawn),flat={...world,buildings:[]},events=[];let last=a.height;
  for(let i=0;i<60;i++){simulateActor(a,{forward:1,yaw:0},1/60,flat,e=>events.push(e));assert.ok(a.height>=last);last=a.height;}
  assert.ok(a.distance>2);assert.ok(a.height>1.8);
  simulateActor(a,{jump:true},1/60,flat,e=>events.push(e),0);assert.equal(a.grounded,false);
  for(let i=0;i<240;i++)simulateActor(a,{},1/60,flat,e=>events.push(e),0);
  assert.ok(events.some(e=>e.kind==='landing'&&e.force>0));assert.ok(a.grounded);
});
test('collision force destroys structures only after their resistance is exceeded',()=>{
  const w={...world,trees:[{id:'t-test',x:0,z:0,size:12,health:1}],buildings:[{id:'b-test',x:0,z:0,w:5,d:5,h:6,kind:'house',health:1}],destroyed:new Set()};
  assert.deepEqual(affectedObjects(w,{x:0,z:0,height:1.8,kind:'step',force:200}),[]);
  const broken=affectedObjects(w,{x:0,z:0,height:70,kind:'landing',force:bodyMass(70)*20});assert.ok(broken.includes('t-test'));assert.ok(broken.includes('b-test'));assert.equal(w.destroyed.size,2);
});
