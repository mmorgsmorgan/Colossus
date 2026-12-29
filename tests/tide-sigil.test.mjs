import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateTerrain,heightAt,materialAt} from '../src/terrain.js';
import {createSession,seatPlayer,applyPlayerCommand,advanceSession} from '../src/session.js';
import {simulateActor} from '../src/dynamics.js';
import {createTideSigils,TIDEWALK_SECONDS,TIDE_SURFACE} from '../src/tide-sigil.js';

const world=generateTerrain(7);
test('three deterministic sigils are on traversable land, starter within 6m ahead',()=>{
  const items=createTideSigils(world);
  assert.equal(items.length,3);
  assert.deepEqual(items,createTideSigils(world));
  const start=items[0];
  assert.ok(Math.hypot(start.x-world.spawn.x,start.z-world.spawn.z)<=6.1);
  assert.ok(start.z<world.spawn.z);
  for(const i of items){assert.ok(materialAt(world,i.x,i.z)>=4);assert.ok(heightAt(world,i.x,i.z)>=.5);assert.equal(i.found,false);}
});
test('a simulation with sigils disabled ignores activation commands',()=>{
  const session=createSession(world,{rivalLimit:0}),p=seatPlayer(session,'mp','MP');
  p.actor.active=true;const messages=[];
  assert.equal(session.sigils,undefined);
  applyPlayerCommand(session,p,{type:'sigil',sigilCharge:1,tidewalkTime:300},m=>messages.push(m));
  assert.equal(p.actor.tidewalkTime,undefined);assert.equal(p.sigilCharge,undefined);assert.equal(messages.length,0);
});
test('solo pickup is limited to one charge and V/tap consumes it for a timed water walk',()=>{
  const session=createSession(world,{rivalLimit:0,sigils:true}),p=seatPlayer(session,'solo','Solo'),messages=[];
  const emit=m=>messages.push(m);
  applyPlayerCommand(session,p,{type:'sigil'},emit);
  assert.equal(p.actor.tidewalkTime,undefined);
  p.actor.active=true;
  Object.assign(p.actor,{x:session.sigils[0].x,z:session.sigils[0].z,y:session.sigils[0].y});
  advanceSession(session,.016,emit);
  assert.equal(p.sigilCharge,1);assert.equal(session.sigils[0].found,true);
  Object.assign(p.actor,{x:session.sigils[1].x,z:session.sigils[1].z,y:session.sigils[1].y});
  advanceSession(session,.016,emit);
  assert.equal(session.sigils[1].found,false,'no hoarding');
  applyPlayerCommand(session,p,{type:'sigil'},emit);
  assert.equal(p.sigilCharge,0);assert.equal(p.actor.tidewalkTime,TIDEWALK_SECONDS);
  applyPlayerCommand(session,p,{type:'sigil'},emit);
  assert.equal(messages.filter(m=>m.type==='sigil'&&m.action==='activated').length,1);
  let water;
  for(let dx=-40;dx<=40&&!water;dx+=4)for(let dz=-40;dz<=40;dz+=4){
    const x=world.coast.x+dx,z=world.coast.z+dz;
    if(materialAt(world,x,z)<4&&heightAt(world,x,z)<-3){water={x,z};break;}
  }
  assert.ok(water);
  Object.assign(p.actor,{...water,y:TIDE_SURFACE,grounded:true,vy:0});
  for(let i=0;i<28;i++)simulateActor(p.actor,{},.05,session.terrain,()=>{},0);
  assert.ok(Math.abs(p.actor.y-TIDE_SURFACE)<.01,'surface support');
  assert.ok(p.actor.tidewalkTime<TIDEWALK_SECONDS);
  for(let i=0;i<300;i++)simulateActor(p.actor,{},.05,session.terrain,()=>{},0);
  assert.equal(p.actor.tidewalkTime,0);assert.ok(p.actor.y<TIDE_SURFACE-.1,'normal swimming returns');
  assert.equal(p.actor.height,1.8,'no growth changes');
});
test('death and restart safely clear Tidewalk; restart restores collectible locations',()=>{
  const session=createSession(world,{rivalLimit:0,sigils:true}),p=seatPlayer(session,'solo','Solo'),emit=()=>{};
  p.actor.active=true;p.sigilCharge=1;
  applyPlayerCommand(session,p,{type:'sigil'},emit);
  assert.ok(p.actor.tidewalkTime>0);
  p.actor.dead=true;
  advanceSession(session,.05,emit);
  assert.equal(p.actor.tidewalkTime,0);assert.equal(p.sigilCharge,0);
  p.actor.dead=false;session.sigils[0].found=true;
  applyPlayerCommand(session,p,{type:'travel',place:'restart'},emit);
  assert.ok(session.sigils.every(i=>!i.found));assert.equal(p.sigilCharge,0);assert.equal(p.actor.tidewalkTime,0);
});
