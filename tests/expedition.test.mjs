import assert from 'node:assert/strict';
import test from 'node:test';
import { createActor, affectedObjects } from '../src/dynamics.js';
import { checkpointData, decodeCheckpoint, objectiveFor } from '../src/expedition.js';
import { maxHealth } from '../src/body.js';
import { resolveStomp, rivalInput } from '../src/combat.js';
import { generateTerrain, heightAt, materialAt } from '../src/terrain.js';
import { advanceSession, applyPlayerCommand, createSession, seatPlayer } from '../src/session.js';

const base=generateTerrain();

test('room collision shares the base map and keeps impacts isolated',()=>{
  const first=createSession(base),second=createSession(base);
  assert.equal(first.terrain.heights,second.terrain.heights);
  assert.equal(first.terrain.materials,second.terrain.materials);
  assert.notEqual(first.terrain.deformation,second.terrain.deformation);
  const tree=first.terrain.trees[0];
  const event={kind:'stomp',x:tree.x,z:tree.z,height:80,force:1e8};
  const flat={...first.terrain,impactCells:null,trees:first.terrain.trees.map(v=>({...v})),buildings:first.terrain.buildings.map(v=>({...v})),destroyed:new Set()};
  const indexed=affectedObjects(first.terrain,event).sort();
  assert.deepEqual(indexed,affectedObjects(flat,event).sort());
  assert.ok(first.terrain.destroyed.has(tree.id));
  assert.equal(second.terrain.destroyed.size,0);
  assert.equal(second.terrain.trees[0].health,1);
  assert.equal(base.trees[0].health,1);
});

test('a new Expedition caps growth until the player walks into the shard',()=>{
  const session=createSession(base,{expedition:true}),player=seatPlayer(session,'test','Explorer');
  const events=[],emit=event=>events.push(event),command=msg=>applyPlayerCommand(session,player,msg,emit);
  command({type:'settings',active:true,mode:'grow',rate:3,height:90});
  for(let i=0;i<30;i++){
    command({type:'input',grow:true,stomp:true});
    advanceSession(session,.05,emit);
  }
  assert.equal(player.actor.height,1.8);
  assert.equal(events.length,0);
  const {point}=objectiveFor(session);
  assert.ok(Math.hypot(point.x-base.spawn.x,point.z-base.spawn.z)>=9);
  assert.ok(materialAt(base,point.x,point.z)>=4);
  for(let i=0;i<150&&session.expedition.stage===0;i++){
    const dx=point.x-player.actor.x,dz=point.z-player.actor.z,distance=Math.hypot(dx,dz)||1;
    command({type:'input',forward:-dz/distance,right:dx/distance});
    advanceSession(session,.05,emit);
  }
  assert.equal(session.expedition.stage,1);
  assert.equal(player.actor.height,4.8);
  assert.equal(player.actor.stompUnlocked,true);
  assert.deepEqual(events.filter(event=>event.type==='checkpoint'),[{type:'checkpoint',stage:1,height:4.8}]);
});

test('the seal advances only on a stomp at its own location',()=>{
  const session=createSession(base,{expedition:true,checkpoint:{version:1,stage:2}});
  const player=seatPlayer(session,'test','Explorer'),events=[],emit=event=>events.push(event);
  const command=msg=>applyPlayerCommand(session,player,msg,emit);
  const step=count=>{for(let i=0;i<count;i++)advanceSession(session,.05,emit);};
  command({type:'settings',active:true,mode:'hold'});
  command({type:'input',stomp:true});step(42);
  assert.equal(session.expedition.stage,2);
  const {x,z}=session.expedition.seal;
  Object.assign(player.actor,{x,z,y:heightAt(session.terrain,x,z),grounded:true});
  command({type:'input',stomp:false});step(2);
  assert.equal(session.expedition.stage,2);
  command({type:'input',stomp:true});step(6);
  assert.equal(session.expedition.stage,3);
  assert.equal(player.actor.height,18);
  assert.ok(events.some(event=>event.type==='impact'&&event.event.kind==='stomp'));
});

test('stomp reaches grounded rivals, respects guard and misses airborne or dodging targets',()=>{
  const actor=(id,x)=>({...createActor(id,id,{x,z:0,y:1}),height:12,active:true,invulnerable:0});
  const source=actor('source',0),open=actor('open',3),guard=actor('guard',3),air=actor('air',2),dodge=actor('dodge',2),distant=actor('distant',25);
  Object.assign(guard,{blocking:true,yaw:-Math.PI/2});
  air.grounded=false;
  dodge.dodgeTime=.2;
  const hits=[];
  resolveStomp({actor:source.id,x:0,z:0,force:9e4},[source,open,guard,air,dodge,distant],event=>hits.push(event));
  assert.deepEqual(hits.map(hit=>hit.target),['open','guard']);
  assert.equal(hits[1].blocked,true);
  assert.ok(hits[0].damage>hits[1].damage*4);
  assert.ok(open.knockX>0);
});

test('rivals use their own tactics and checkpoints reject invalid data',()=>{
  const session=createSession(base);
  const [hunter,juggernaut,hollow]=session.rivals;
  const target={...createActor('player','Scout',{x:0,z:0,y:4}),active:true,height:6};
  Object.assign(hunter,{x:0,y:4,z:4,home:null,aiClock:1});
  Object.assign(juggernaut,{x:0,y:4,z:20,home:null});
  Object.assign(hollow,{x:0,y:4,z:14,home:null});
  assert.notEqual(rivalInput(hunter,[target]).right,0);
  assert.equal(rivalInput(juggernaut,[target]).run,true);
  assert.equal(rivalInput(hollow,[target]).stomp,true);
  assert.equal(decodeCheckpoint({version:1,stage:4}),4);
  assert.equal(decodeCheckpoint({version:1,stage:15}),0);
  assert.equal(decodeCheckpoint({version:2,stage:4}),0);
  assert.equal(decodeCheckpoint('4'),0);
});

test('later progression rewards come from actual combat outcomes',()=>{
  const session=createSession(base,{expedition:true,checkpoint:{version:1,stage:3}});
  const player=seatPlayer(session,'test','Explorer'),events=[],emit=event=>events.push(event);
  const command=msg=>applyPlayerCommand(session,player,msg,emit);
  command({type:'settings',active:true,mode:'hold'});
  for(const [rival,stage,height] of [[session.rivals[1],4,30],[session.rivals[2],5,60]]){
    const x=rival.x+2,z=rival.z;
    Object.assign(player.actor,{x,z,y:heightAt(session.terrain,x,z),stompCooldown:0,stompLatch:false,grounded:true});
    Object.assign(rival,{health:1,invulnerable:0,stompCooldown:3});
    command({type:'input',stomp:false});
    command({type:'input',stomp:true});
    for(let i=0;i<7;i++)advanceSession(session,.05,emit);
    assert.equal(session.expedition.stage,stage);
    assert.equal(player.actor.height,height);
    assert.ok(events.some(event=>event.type==='combat'&&event.target===rival.id&&event.defeated));
  }
  assert.equal(player.actor.heightCap,90);
});

test('the Heartstone rewards human-scale exploration and survives a saved checkpoint',()=>{
  const session=createSession(base,{expedition:true,rivalLimit:0,checkpoint:{version:1,stage:2}});
  const player=seatPlayer(session,'test','Explorer'),events=[],emit=event=>events.push(event);
  const {x,z}=session.expedition.heartstoneAt;
  assert.ok(Math.hypot(x-base.spawn.x,z-base.spawn.z)>=21);
  assert.ok(Math.hypot(x-session.expedition.shard.x,z-session.expedition.shard.z)>4);
  assert.ok(materialAt(base,x,z)>=4);
  Object.assign(player.actor,{x,z,y:heightAt(session.terrain,x,z),grounded:true});
  applyPlayerCommand(session,player,{type:'settings',active:true,mode:'hold'},emit,0);
  advanceSession(session,.05,emit,50);
  assert.equal(session.expedition.heartstone,false);
  applyPlayerCommand(session,player,{type:'settings',mode:'shrink'},emit,100);
  for(let i=3;i<120;i++)advanceSession(session,.05,emit,i*50);
  assert.ok(player.actor.height<4);
  assert.equal(session.expedition.heartstone,true);
  assert.equal(player.actor.maxHealth,maxHealth(player.actor.height)*1.15);
  assert.equal(events.filter(event=>event.type==='discovery').length,1);
  assert.equal(session.expedition.stage,2);

  const checkpoint=checkpointData(session.expedition);
  const restored=createSession(base,{expedition:true,checkpoint});
  assert.equal(seatPlayer(restored,'test','Explorer').actor.maxHealth,maxHealth(12)*1.15);
  assert.equal(objectiveFor(restored).heartstone,true);
  assert.equal(createSession(base,{expedition:true,checkpoint:{...checkpoint,heartstone:'true'}}).expedition.heartstone,false);
  assert.equal(createSession(base,{expedition:true,checkpoint:{...checkpoint,stage:99}}).expedition.heartstone,false);
});
