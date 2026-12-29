import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createActor,simulateActor} from '../src/dynamics.js';
import {resizeActor,fistAt,swingDuration} from '../src/body.js';
import {resolveCombat} from '../src/combat.js';
import {punchProfile,punchPose,FIST_OFFSET} from '../src/punch.js';
import {localReaction,reactionCatchFoot,strikeFollowThrough,syncReaction,dodgePresentation} from '../src/reactions.js';
import {generateAnatomy} from '../src/anatomy.js';
import {installAnatomy,createCharacter} from '../src/character.js';
import {SIZE} from '../src/terrain.js';
const flat={heights:new Float32Array(SIZE*SIZE).fill(2),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(6),buildings:[],trees:[],destroyed:new Set()};
function duel({yaw=0,block=false,heavy=false,dodge=false,height=18}={}){
 const d=height*.39,a=createActor('attacker','Attacker',{x:0,z:0,y:2}),b=createActor('target','Target',{x:Math.sin(yaw)*d,z:Math.cos(yaw)*d,y:2});
 for(const actor of [a,b]){resizeActor(actor,height);actor.active=true;actor.invulnerable=0;}
 a.yaw=yaw;b.yaw=Math.PI;const events=[];
 if(dodge)b.dodgeTime=1.5;
 for(let i=0;i<90;i++){
   simulateActor(a,{punch:i===0,block:heavy&&i===0},1/60,flat,()=>{},0);
   simulateActor(b,{block},1/60,flat,()=>{},0);
   resolveCombat([a,b],1/60,e=>events.push(e));
   if(events.length)return {a,b,events};
 }
 return {a,b,events};
}
test('actual light/heavy hits record directional force and blocked hit has compact, shorter recoil',()=>{
 const light=duel(),heavy=duel({heavy:true}),guard=duel({block:true}),side=duel({yaw:Math.PI/2});
 assert.equal(light.events.length,1);assert.equal(heavy.events.length,1);assert.equal(guard.events.length,1);assert.equal(side.events.length,1);
 assert.equal(light.b.hitReaction.blocked,false);assert.equal(guard.b.hitReaction.blocked,true);
 assert.ok(heavy.b.hitReaction.power>light.b.hitReaction.power);
 assert.ok(guard.b.hitReaction.duration<light.b.hitReaction.duration&&guard.events[0].damage<light.events[0].damage);
 const q=localReaction(light.b.hitReaction,light.b.hitReaction.duration*.75,light.b.yaw);
 const lateral=localReaction(side.b.hitReaction,side.b.hitReaction.duration*.75,side.b.yaw);
 assert.ok(q.spineX<0&&Math.abs(q.spineZ)<1e-8,'frontal hit recoils backward');
 assert.ok(Math.abs(lateral.spineZ)>.08&&Math.abs(lateral.spineX)<1e-8,'side hit rolls toward force');
 assert.equal(localReaction(light.b.hitReaction,0,light.b.yaw).active,false);
 assert.ok(Math.abs(reactionCatchFoot(1,{...q,catch:.5,p:.5}).z)>0||Math.abs(reactionCatchFoot(-1,{...q,catch:.5,p:.5}).z)>0);
 assert.equal(reactionCatchFoot(1,localReaction(guard.b.hitReaction,.1,guard.b.yaw)).z,0,'guard stays grounded');
});
test('dodge feedback records one successful avoidance with no damage or altered immunity',()=>{
 const d=duel({dodge:true});assert.equal(d.events.length,0);assert.equal(d.b.health,d.b.maxHealth);assert.equal(d.b.evadeSuccessSeq,1);assert.equal(d.a.strikeReaction.evaded,true);
 const a=createActor('d','D',{x:0,z:0,y:2});resizeActor(a,18);a.yaw=0;
 simulateActor(a,{dodge:true,forward:1},1/60,flat,()=>{},0);
 assert.ok(a.dodgeTime>0&&a.dodgeRecoveryTime>a.dodgeTime&&a.dodgeDirZ<0);
 for(let i=0;i<20;i++)simulateActor(a,{},1/60,flat,()=>{},0);
 assert.equal(a.dodgeTime,0);assert.ok(a.dodgeRecoveryTime>0);assert.ok(dodgePresentation(a).recovery>0);
});
test('reaction snapshots do not restart a confirmed hit or overwrite newer metadata',()=>{
 const state={},a=duel().b;syncReaction(state,a);const seq=state.hitReaction.seq;
 syncReaction(state,a,.1);const before=state.hitReactionTime;syncReaction(state,a);
 assert.equal(state.hitReactionTime,before);assert.equal(state.hitReaction.seq,seq);
 const newer={hitReaction:{...a.hitReaction,seq:seq+1},hitReactionTime:.20};syncReaction(state,newer);
 syncReaction(state,a);assert.equal(state.hitReaction.seq,seq+1);assert.equal(state.hitReactionTime,.20);
});
test('guard IK compresses fists inward and follow-through starts only after contact ends',()=>{
 const regular=punchPose(0,1,0,'light',null,1,0),absorb=punchPose(0,1,0,'light',null,1,.8);
 for(const side of [-1,1])assert.ok(absorb.arms[side].fist[2]<regular.arms[side].fist[2]-.04);
 for(const kind of ['light','heavy','counter']){
  const profile=punchProfile(kind),a={punching:true,punchSeq:1,strikeReaction:{seq:1,power:.8,blocked:false}};
  assert.equal(strikeFollowThrough(a,profile.contactEnd,profile.contactEnd),0);
  assert.ok(strikeFollowThrough(a,(profile.contactEnd+1)*.5,profile.contactEnd)>.5);
  assert.equal(strikeFollowThrough(a,1,profile.contactEnd),0);
 }
});
test('actual rig recoils sideways/backward, keeps planted leg lengths, and receiving impact cannot move active striking fist',()=>{
 globalThis.document={createElement:()=>({getContext:()=>({fillRect(){},beginPath(){},moveTo(){},quadraticCurveTo(){},stroke(){},createLinearGradient(){return{addColorStop(){}};}})})};
 const data=generateAnatomy(()=>{},'low');installAnatomy(data,data);
 const d=duel(),actor={...d.b,walkSpeed:0,grounded:true,punching:false,blocking:false,x:0,z:0,y:2,yaw:Math.PI,footPlant:null};
 const baseline=createCharacter(0,'yeti',()=>2),react=createCharacter(0,'yeti',()=>2);
 const neutral={...actor,hitReactionTime:0,stagger:0};actor.hitReactionTime=actor.hitReaction.duration*.75;
 for(let i=0;i<45;i++){baseline.update(neutral,i/60,1/60);react.update(actor,i/60,1/60);}
 const rootDirection=new THREE.Vector3(0,0,1),head=react.bones[4].getWorldPosition(new THREE.Vector3()).sub(baseline.bones[4].getWorldPosition(new THREE.Vector3()));
 console.log('18m actual head recoil displacement',head.toArray());
 assert.ok(head.dot(rootDirection)>.2,'frontal impact physically moves head away from attacker');
 actor.hitReaction={...actor.hitReaction,dx:1,dz:0};react.update(actor,1.5,1/60);
 const sideHead=react.bones[4].getWorldPosition(new THREE.Vector3()).sub(baseline.bones[4].getWorldPosition(new THREE.Vector3()));
 console.log('18m actual lateral head recoil displacement',sideHead.toArray());
 assert.ok(sideHead.x>.2,'side impact physically displaces head in actual hit direction');

 for(const [thigh,calf,foot] of [[11,12,13],[14,15,16]]){
  const points=[thigh,calf,foot].map(i=>react.bones[i].getWorldPosition(new THREE.Vector3()));
  assert.ok(Math.abs(points[0].distanceTo(points[1])/10-.4)<1e-7);assert.ok(Math.abs(points[1].distanceTo(points[2])/10-.36)<1e-7);
 }
 Object.assign(actor,{punching:true,punchSeq:19,punchSide:1,punchKind:'light',punchTime:swingDuration(actor)*.4,hitReactionTime:actor.hitReaction.duration*.75});
 react.update(actor,2,1/60);const actual=react.bones[10].localToWorld(new THREE.Vector3(...FIST_OFFSET(1)));
 assert.ok(actual.distanceTo(new THREE.Vector3(...Object.values(fistAt(actor,.4))))<1e-5,'receiving hit does not move active collision fist');
 baseline.dispose();react.dispose();delete globalThis.document;
});
