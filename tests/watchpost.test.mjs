import test from 'node:test';
import assert from 'node:assert/strict';
import { checkpointData } from '../src/expedition.js';
import { advanceSession, applyPlayerCommand, createSession, seatPlayer } from '../src/session.js';
import { nearbyRock, rockState } from '../src/rocks.js';
import { resizeActor } from '../src/body.js';
import { generateTerrain, heightAt, materialAt } from '../src/terrain.js';

const base=generateTerrain(7);
const checkpoint={version:1,stage:2};
function expedition(checkpointValue=checkpoint){
  const session=createSession(base,{expedition:true,checkpoint:checkpointValue}),player=seatPlayer(session,'player','Scout');
  const events=[],emit=event=>events.push(event);
  let now=0;
  const send=message=>applyPlayerCommand(session,player,message,emit,now);
  const step=(count=1)=>{for(let i=0;i<count;i++)advanceSession(session,.05,emit,now+=50);};
  send({type:'settings',active:true,mode:'hold',rate:0});
  return {session,player,events,send,step};
}

test('the starting lane has a ward, a raider route, and basalt you can lift at Awakening size',()=>{
  assert.ok(base.watchpost);
  const {start,gate}=base.watchpost;
  assert.ok(Math.hypot(gate.x-start.x,gate.z-start.z)>=32);
  assert.ok(materialAt(base,gate.x,gate.z)>=4);
  const {session,player}=expedition({version:1,stage:1});
  const rock=nearbyRock(session.terrain,player.actor,session.rocks);
  assert.ok(rock?.supply);
  resizeActor(player.actor,1.8);
  assert.equal(nearbyRock(session.terrain,player.actor,session.rocks),undefined);
});

test('a lifted rock follows one owner, launches once, and damages the raider',()=>{
  const {session,player,events,send,step}=expedition();
  send({type:'defend'});
  assert.equal(session.defense?.status,'active');
  const yaw=player.actor.yaw;
  const press=()=>{send({type:'input',rock:true,yaw});send({type:'input',rock:false,yaw});step(2);};
  press();
  const id=player.actor.rockId;
  assert.ok(id);
  assert.equal(rockState(session).find(rock=>rock.id===id).action,'hold');
  press();
  send({type:'input',turn:1,yaw});
  step(32);
  const throws=events.filter(event=>event.type==='rock'&&event.id===id&&event.action==='throw');
  assert.equal(throws.length,1);
  assert.ok(Math.abs(Math.sin(Math.atan2(throws[0].vx,throws[0].vz)-yaw))<1e-8);
  assert.ok(throws[0].vx*Math.sin(yaw)+throws[0].vz*Math.cos(yaw)>0);
  assert.equal(player.actor.yaw,yaw);
  assert.ok(events.some(event=>event.type==='combat'&&event.attack==='rock'&&event.target==='watchpost-raider-1'));
  assert.ok(events.some(event=>event.type==='impact'&&event.event.kind==='rock'));
  assert.equal(rockState(session).find(rock=>rock.id===id).action,'break');
});

test('real raider stomps can destroy the ward and the player can retry',()=>{
  const {session,events,send,step}=expedition();
  send({type:'defend'});
  for(let i=0;i<700&&session.defense.status==='active';i++)step();
  assert.equal(session.defense.status,'failed');
  assert.equal(session.defense.health,0);
  assert.ok(events.some(e=>e.type==='impact'&&e.event.kind==='stomp'&&e.event.actor==='watchpost-raider-1'));
  assert.equal(session.expedition.watchpost,false);
  send({type:'defend'});
  assert.equal(session.defense.status,'active');
  assert.equal(session.defense.health,100);
});

test('both combat defeats earn and restore the watchpost upgrade without advancing the main story',()=>{
  const {session,player,events,send,step}=expedition();
  send({type:'defend'});
  for(const wave of [1,2]){
    const {raider}=session.defense;
    assert.equal(session.defense.wave,wave);
    const yaw=base.watchpost.yaw;
    const x=raider.x-Math.sin(yaw)*3,z=raider.z-Math.cos(yaw)*3;
    Object.assign(player.actor,{x,z,y:heightAt(session.terrain,x,z),grounded:true,stompCooldown:0,stompLatch:false,rockId:null});
    raider.health=1;
    send({type:'input',stomp:true,yaw:yaw-Math.PI});
    step(6);
    send({type:'input',stomp:false,yaw:yaw-Math.PI});
    step(60);
  }
  assert.equal(session.defense.status,'cleared');
  assert.equal(session.expedition.stage,2);
  assert.equal(player.actor.rockLeverage,1.3);
  assert.equal(events.filter(e=>e.type==='discovery'&&e.item==='watchpost').length,1);
  const restored=expedition(checkpointData(session.expedition));
  assert.equal(restored.player.actor.rockLeverage,1.3);
  restored.send({type:'defend'});
  assert.equal(restored.session.defense.status,'cleared');
});
