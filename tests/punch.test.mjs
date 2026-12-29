import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {RIG} from '../src/anatomy.js';
import {punchPose,punchEnvelope,FIST_OFFSET,syncPunch,strikeWrist,palmNormal} from '../src/punch.js';
import {fistAt} from '../src/body.js';

const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function skeleton(pose){
  const bones=RIG.map(()=>new THREE.Bone());
  for(let i=0;i<bones.length;i++){
    bones[i].position.fromArray(pose.positions[i]);bones[i].quaternion.fromArray(pose.rotations[i]);
    if(RIG[i][1]>=0)bones[RIG[i][1]].add(bones[i]);
  }
  bones[0].updateMatrixWorld(true);return bones;
}
test('punches keep rigid limb lengths, bent elbows and matching rendered/contact fists',()=>{
  for(const side of [-1,1])for(const low of [0,.85])for(let i=0;i<=100;i++){
    const p=i/100,pose=punchPose(p,side,low),bones=skeleton(pose);
    for(const s of [-1,1]){
      const arm=s===1?8:5,joints=pose.arms[s];
      const actualFist=bones[arm+2].localToWorld(new THREE.Vector3(...FIST_OFFSET(s))).toArray();
      assert.ok(distance(actualFist,joints.fist)<1e-10,'contact position must follow the articulated hand');
      assert.ok(Math.abs(distance(joints.shoulder,joints.elbow)-distance(RIG[arm][2],RIG[arm+1][2]))<1e-10);
      assert.ok(Math.abs(distance(joints.elbow,joints.wrist)-distance(RIG[arm+1][2],RIG[arm+2][2]))<1e-10);
      assert.ok(distance(joints.shoulder,joints.wrist)<.604,'elbow must not lock straight');
      assert.ok(joints.elbow[0]*s>.14,'elbows must not cross through the torso');
    }
    const actor={height:18,x:3,y:4,z:5,yaw:.73,punchSide:side,npc:low>0,punchLow:low};
    const expected=new THREE.Vector3(...pose.arms[side].fist).multiplyScalar(10).applyAxisAngle(new THREE.Vector3(0,1,0),actor.yaw).add(new THREE.Vector3(3,4,5));
    assert.ok(expected.distanceTo(new THREE.Vector3(...Object.values(fistAt(actor,p))))<1e-9);
  }
});
test('shoulders lead the strike, the other hand stays in guard, and both sides recover smoothly',()=>{
  assert.ok(punchEnvelope(.2).shoulder>punchEnvelope(.2).extension);
  for(const side of [-1,1]){
    const start=punchPose(0,side),end=punchPose(1,side),peak=punchPose(.4,side);
    assert.ok(distance(start.arms[side].fist,end.arms[side].fist)<1e-12);
    assert.ok(peak.arms[side].fist[2]-start.arms[side].fist[2]>.43);
    assert.ok(peak.arms[side].shoulder[2]-start.arms[side].shoulder[2]>.09);
    let previous=start;
    for(let i=1;i<=1000;i++){
      const pose=punchPose(i/1000,side);
      assert.ok(distance(pose.arms[-side].fist,start.arms[-side].fist)<.031);
      assert.ok(distance(pose.arms[side].fist,previous.arms[side].fist)<.005,'no discontinuity through the strike or recovery');
      previous=pose;
    }
    assert.ok(distance(punchPose(.999,side).arms[side].fist,end.arms[side].fist)<1e-8);
  }
});
test('snapshot updates preserve continuous swing progress and accept the next alternating punch',()=>{
  const state={punchSeq:1,punchSide:1,punching:true,punchTime:.3,punchCooldown:.4};
  syncPunch(state,{...state,punchTime:.2});assert.equal(state.punchTime,.3);
  for(let i=0;i<6;i++)state.punchTime+=1/60;
  syncPunch(state,{...state,punchTime:.35});assert.ok(state.punchTime>.39);
  syncPunch(state,{punchSeq:2,punchSide:-1,punching:true,punchTime:.05,punchCooldown:.7});
  assert.equal(state.punchTime,.05);assert.equal(state.punchSide,-1);
  syncPunch(state,{...state,punching:false,punchTime:.7});assert.equal(state.punching,false);
});
test('rivals can reach low and player contact follows the natural fist height',()=>{
  const actor={height:90,x:0,y:2,z:0,yaw:0,punchSide:1,npc:true,punchLow:.8,punchAimY:14};
  const hit=fistAt(actor,.4),pose=punchPose(.4,1,.8);
  assert.ok(Math.abs(hit.y-14)<1e-9);
  assert.ok(Math.abs(hit.x-pose.arms[1].fist[0]*50)<1e-9);
  assert.ok(Math.abs(hit.z-pose.arms[1].fist[2]*50)<1e-9);
  const unassisted=punchPose(.4,1).arms[1].fist;
  assert.deepEqual(fistAt({...actor,npc:false},.4),{x:unassisted[0]*50,y:2+unassisted[1]*50,z:unassisted[2]*50});
});


test('wrist roll is anatomical and cannot alter shared fist contact',()=>{
  for(const side of [-1,1])for(let i=0;i<=100;i++){
    const drive=i/100,dir=new THREE.Vector3(side*.04*(1-drive),.86*(1-drive)-.02*drive,.51*(1-drive)+drive).normalize();
    const q=new THREE.Quaternion().fromArray(strikeWrist(side,dir.toArray(),drive));
    const delta=new THREE.Vector3(...FIST_OFFSET(side)),target=dir.clone().multiplyScalar(delta.length());
    assert.ok(delta.applyQuaternion(q).distanceTo(target)<1e-8,'pronation does not move fist offset');
    const palm=new THREE.Vector3(...palmNormal(q.toArray()));
    if(i===0)assert.ok(palm.x*side<-.4,'guard palm inward');
    if(i===100)assert.ok(palm.y<-.95,'striking palm downward');
  }
});

test('the active strike straightens its wrist and transfers pelvis weight without changing contact targets',()=>{
  for(const side of [-1,1])for(const kind of ['light','heavy','counter']){
    const peak=kind==='heavy'?.54:.40;
    const pose=punchPose(peak,side,0,kind),arm=pose.arms[side];
    const lower=new THREE.Vector3(...arm.wrist).sub(new THREE.Vector3(...arm.elbow)).normalize();
    const hand=new THREE.Vector3(...arm.fist).sub(new THREE.Vector3(...arm.wrist)).normalize();
    assert.ok(lower.angleTo(hand)<15*Math.PI/180,'straight impact wrist: '+lower.angleTo(hand)*180/Math.PI);
    assert.ok(pose.positions[0][2]>.025,'pelvis drives forward');
    assert.ok(pose.positions[0][0]*side<-.015,'weight transfers toward lead leg');
    assert.ok(pose.positions[0][1]<.825,'knees absorb weight transfer');
    const intended=[side*.085,1.385,kind==='heavy'?.78:.73];
    assert.ok(distance(arm.fist,intended)<.004,'fist target remains fixed');
    assert.ok(distance(punchPose(0,side,0,kind).positions[0],punchPose(1,side,0,kind).positions[0])<1e-12);
  }
});
