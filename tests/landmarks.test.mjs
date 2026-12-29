import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateTerrain,heightAt} from '../src/terrain.js';
import {createSession,seatPlayer,applyPlayerCommand} from '../src/session.js';
import {createLandmarks,landmarkPrompt,interactLandmark,advanceLandmarks,REST_RECHARGE} from '../src/landmarks.js';
const terrain=generateTerrain(7);
function setup(){
 const session=createSession(terrain,{rivalLimit:0,landmarks:true});
 const player=seatPlayer(session,'test','Test');
 const [refuge,lookout]=session.landmarks;
 function move(site){Object.assign(player.actor,{active:true,dead:false,grounded:true,height:1.8,x:site.x,z:site.z,y:heightAt(session.terrain,site.x,site.z),health:100,maxHealth:600,vx:0,vz:0,lastHit:0});}
 return {session,player,refuge,lookout,move};
}
test('seeded sites are distinct, deterministic, avoid original buildings/trees and preserve seed terrain',()=>{
 const sites=createLandmarks(terrain);assert.equal(sites.length,2);assert.deepEqual(sites,createLandmarks(terrain));assert.equal(sites[0].kind,'rest');assert.equal(sites[1].kind,'signal');
 for(const s of sites){assert.ok(!terrain.buildings.some(b=>Math.hypot(s.x-b.x,s.z-b.z)<Math.max(b.w,b.d)*.75+3));assert.equal(s.y,heightAt(terrain,s.x,s.z));}
 assert.ok(Math.hypot(sites[0].x-terrain.spawn.x,sites[0].z-terrain.spawn.z)<=44.1);
 assert.ok(Math.hypot(sites[1].x-terrain.spawn.x,sites[1].z-terrain.spawn.z)>120);
 assert.equal(createSession(terrain,{rivalLimit:0}).landmarks,undefined);
});
test('refuge size, grounding, movement, healing and cooldown bounds',()=>{
 const {session,player,refuge,move}=setup(); const emit=()=>{};move(refuge);player.actor.height=6;assert.equal(interactLandmark(session,player,emit),false);player.actor.height=1.8;player.actor.grounded=false;assert.equal(interactLandmark(session,player,emit),false);player.actor.grounded=true;
 assert.ok(interactLandmark(session,player,emit));advanceLandmarks(session,2,emit);assert.equal(player.actor.health,100);player.input={forward:1};advanceLandmarks(session,.05,emit);assert.equal(player.rest,null);assert.equal(player.actor.health,100);
 player.input={};assert.ok(interactLandmark(session,player,emit));advanceLandmarks(session,4,emit);assert.equal(player.actor.health,340);assert.equal(refuge.cooldown,REST_RECHARGE);assert.equal(interactLandmark(session,player,emit),false);advanceLandmarks(session,90,emit);assert.ok(interactLandmark(session,player,emit));player.actor.health-=10;advanceLandmarks(session,.05,emit);assert.equal(player.rest,null);assert.equal(player.actor.health,330);
});
test('observatory requires actual visit at 6m, one-time recovery and validated return',()=>{
 const {session,player,lookout,move}=setup(); const emit=()=>{};let x=player.actor.x;player.actor.active=true;applyPlayerCommand(session,player,{type:'return-lookout'},emit);assert.equal(player.actor.x,x);move(lookout);assert.equal(interactLandmark(session,player,emit),false);player.actor.height=6;assert.ok(interactLandmark(session,player,emit));assert.equal(player.actor.health,220);assert.equal(interactLandmark(session,player,emit),false);player.actor.x+=100;assert.equal(landmarkPrompt(session,player),null);applyPlayerCommand(session,player,{type:'return-lookout'},emit);assert.equal(player.actor.x,lookout.x);assert.equal(player.actor.z,lookout.z);
});
