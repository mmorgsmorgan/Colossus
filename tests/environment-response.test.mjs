import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {SIZE,generateTerrain,heightAt} from '../src/terrain.js';
import {createActor,simulateActor} from '../src/dynamics.js';
import {resizeActor} from '../src/body.js';
import {createSession,seatPlayer,advanceSession} from '../src/session.js';
import {waterMotion,waterContactState,waterWake,airGust,gustAt,environmentSources,TemporalResponse,impactAirBurst} from '../src/environment-response.js';
import {IslandWildlife,IllustratedClouds} from '../src/wildlife.js';
import {AirDebris} from '../src/air-debris.js';
import {WATER_VERTEX,WATER_FRAGMENT} from '../src/water-visual.js';
const flat=(m,y)=>({seed:7,heights:new Float32Array(SIZE*SIZE).fill(y),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(m),trees:[],buildings:[],rocks:[],villages:[],destroyed:new Set(),spawn:{x:0,z:0,y},coast:{x:0,z:0,y}});
test('water drag is depth-relative; deep drag .48, wading intermediate, airborne and Tidewalk exempt',()=>{
 const land=flat(6,5),ocean=flat(2,-20),a=createActor('a','A',{x:0,z:0,y:-20});resizeActor(a,60);a.active=true;a.y=-20;
 const w=waterMotion(ocean,a);assert.ok(w.drag>.48&&w.drag<.9);assert.equal(w.swim,false);
 resizeActor(a,18);assert.equal(waterMotion(ocean,a).drag,.48);assert.ok(waterMotion(ocean,a).swim);
 a.y=10;assert.equal(waterMotion(ocean,a).drag,1);
 a.y=-20;a.tidewalkTime=9;assert.equal(waterMotion(ocean,a).drag,1);assert.equal(waterMotion(ocean,a).swim,false);
 assert.equal(waterMotion(land,a).drag,1);
});
test('actual 60m wade slows versus land and generates a body wake; deep swim emits only visual strokes, no land deformation or damage',()=>{
 const land=flat(6,5),ocean=flat(2,-20);
 function move(world,h){const a=createActor('p','P',world.spawn);resizeActor(a,h);a.active=true;a.y=world.spawn.y;const events=[];for(let i=0;i<200;i++)simulateActor(a,{forward:1},.05,world,e=>events.push(e),0);return {a,events,distance:Math.hypot(a.x,a.z)};}
 const dry=move(land,60),wet=move(ocean,60);assert.ok(wet.distance<dry.distance*.9&&wet.distance>dry.distance*.48);assert.equal(wet.a.waterMode,'wade');assert.ok(waterWake(wet.a)?.amplitude>.1);
 const swim=move(ocean,18);assert.equal(swim.a.swimming,true);assert.equal(swim.a.waterMode,'swim');assert.ok(swim.events.some(e=>e.kind==='water-entry'&&e.visualOnly));assert.ok(swim.events.some(e=>e.kind==='water-stroke'&&e.visualOnly));assert.ok(!swim.events.some(e=>e.kind==='step'));
 const session=createSession(ocean,{rivalLimit:0});const p=seatPlayer(session,'p','P');p.actor.active=true;p.actor.y=-20;resizeActor(p.actor,18);p.input={forward:1};const events=[];for(let i=0;i<200;i++)advanceSession(session,.05,e=>events.push(e),p.lastInput);
 assert.ok(events.some(e=>e.event?.kind==='water-stroke'));assert.equal(session.stats.footprints,0);assert.equal(session.terrain.destroyed.size,0);
});
test('actual falling Titan triggers one surface crossing before the deeper seabed landing and Tidewalk has no body wake',()=>{
 const world=flat(2,-20),a=createActor('p','P',{x:0,z:0,y:10});resizeActor(a,60);a.active=true;a.grounded=false;a.vy=-15;const events=[];
 for(let i=0;i<150;i++)simulateActor(a,{},.05,world,e=>events.push(e),0);
 assert.equal(events.filter(e=>e.kind==='water-landing').length,1);
 assert.ok(events.findIndex(e=>e.kind==='water-landing')<events.findIndex(e=>e.kind==='landing'));
 assert.ok(events.find(e=>e.kind==='water-landing').visualOnly);
 a.tidewalkTime=5;a.waterMode='tide';assert.equal(waterWake(a),null);
});
test('bounded velocity² pressure, only local altitude intersection, no stationary global cloud reaction, decaying impact wakes',()=>{
 const base={id:'a',x:0,z:0,y:0,height:60,vx:0,vz:0,vy:0,active:true};
 assert.equal(airGust(base),null);let g=airGust({...base,vx:5}),fast=airGust({...base,vx:15});assert.ok(fast.strength>g.strength);assert.ok(fast.radius>g.radius);
 assert.equal(gustAt([fast],0,180,0,{cloud:true}).strength,0);assert.equal(gustAt([fast],200,20,0,{cloud:true}).strength,0);
 assert.ok(gustAt([fast],5,45,0,{cloud:true}).strength>0);
 const sources=environmentSources(Array.from({length:9},(_,i)=>({...base,id:'a'+i,x:i,vx:15})),base);assert.equal(sources.gusts.length,4);
 const field=new TemporalResponse();for(let i=0;i<15;i++)field.update(sources,.05);const initial=field.gusts[0].strength;
 for(let i=0;i<10;i++)field.update({gusts:[],wakes:[]},.05);assert.ok(field.gusts[0].strength<initial);
 for(let i=0;i<40;i++)field.update({gusts:[],wakes:[]},.05);assert.equal(field.gusts.length,0);
 assert.equal(impactAirBurst({kind:'step',height:90,force:1e8},5),null);
 const burst=impactAirBurst({kind:'landing',height:90,force:2.9e8,id:1,x:0,z:0},5);assert.ok(burst.strength>.5);assert.ok(burst.top<25);
 assert.equal(gustAt([burst],0,150,0,{cloud:true}).strength,0);
});
test('actual instance arrays scatter birds, dive fish, locally shift lower cloud/mist and return; upper cloud untouched and mobile caps hold',()=>{
 const world=generateTerrain(7),scene=new THREE.Scene(),fauna=new IslandWildlife(world,scene),clouds=new IllustratedClouds(scene,world);fauna.setQuality('low');clouds.setQuality('low');
 const b=fauna.birdPaths[0],t=2,a=t*b.speed+b.phase,x=b.x+Math.cos(a)*b.r,z=b.z+Math.sin(a)*b.r,y=Math.max(heightAt(world,x,z)+3,b.alt+heightAt(world,b.x,b.z)*.78);
 const observer={x,z,height:60};fauna.update(t-.05,observer);const before=fauna.birdBody.instanceMatrix.array.slice(0,16);
 fauna.update(t,observer,[{x:x-2,z:z,y:y-10,top:y+10,radius:30,strength:1,dx:1,dz:0,vy:0}]);assert.ok(Math.abs(b.ox||0)+Math.abs(b.oy||0)>0);assert.notDeepEqual(fauna.birdBody.instanceMatrix.array.slice(0,16),before);
 const fish=fauna.fishPaths[0];assert.ok(fish);const fa=3*fish.speed+fish.phase,fx=fish.x+Math.cos(fa)*fish.r,fz=fish.z+Math.sin(fa)*fish.r;
 fauna.update(3,{x:fx,z:fz,height:60},[],[{x:fx-1,z:fz,radius:8,amplitude:1}]);assert.ok(fish.dive>0);
 const seed=clouds.seeds.find((s,i)=>i%3===0&&s.y<145),high=clouds.seeds.find((s,i)=>i%3===0&&s.y>150);assert.ok(seed&&high);
 const p={x:seed.x,z:seed.z,height:90};clouds.update(0,p,[]);clouds.update(.05,p,[{x:seed.x-2,z:seed.z,y:seed.y-30,top:seed.y+4,radius:40,strength:1,dx:1,dz:0,vy:0}]);
 const offset=Math.hypot(seed.ox,seed.oz,seed.oy);assert.ok(offset>.01);assert.equal(high.ox||0,0);
 for(let i=1;i<=90;i++)clouds.update(.05+i*.05,p,[]);assert.ok(Math.hypot(seed.ox,seed.oz,seed.oy)<offset*.1);
 const mist=clouds.mistSeeds[0];clouds.update(4.65,{x:mist.x,z:mist.z,height:60},[{x:mist.x-2,z:mist.z,y:mist.y-10,top:mist.y+10,radius:40,strength:1,dx:1,dz:0,vy:0}]);assert.ok(Math.hypot(mist.ox||0,mist.oy||0,mist.oz||0)>.001);
 assert.ok(clouds.mesh.count<=60&&clouds.mist.count<=12);
 const debrisWorld=flat(6,5),debris=new AirDebris(scene,debrisWorld);debris.setQuality('low');const wind={x:0,z:0,y:5,height:60,radius:18,strength:.9,speed:20,dx:1,dz:0};
 for(let i=0;i<80;i++)debris.update(.05,{x:0,z:0,height:60},[wind]);assert.ok(debris.mesh.count>0&&debris.mesh.count<=32);debris.dispose();fauna.dispose();clouds.dispose();
 assert.match(WATER_VERTEX,/world\.y\+=base\+response/);assert.match(WATER_FRAGMENT,/waterResponse\(vWorld\.xz\)\.y/);
});
