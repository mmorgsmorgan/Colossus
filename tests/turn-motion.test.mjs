import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {generateAnatomy} from '../src/anatomy.js';
import {installAnatomy,createCharacter} from '../src/character.js';
import {createActor,simulateActor} from '../src/dynamics.js';
import {resizeActor} from '../src/body.js';
import {SIZE} from '../src/terrain.js';
import {readFootPlant} from '../src/locomotion.js';
const world={heights:new Float32Array(SIZE*SIZE).fill(3.5),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(6),buildings:[],trees:[],destroyed:new Set()};
globalThis.document={createElement:()=>({getContext:()=>({fillRect(){},beginPath(){},moveTo(){},quadraticCurveTo(){},stroke(){},createLinearGradient(){return{addColorStop(){}};}})})};
const anatomy=generateAnatomy(()=>{},'low');installAnatomy(anatomy,anatomy);
test('rapid repeated camera-relative turns reposition feet, preserve single contact and do not move stance anchors',()=>{
 for(const height of [1.8,18,70])for(const mode of ['walk','run','npc','lock']){
   const m=createCharacter(0,'yeti',()=>3.5),a=createActor('a','a',{x:0,z:0,y:3.5});resizeActor(a,height);a.active=true;a.sandboxCombat=true;a.yaw=0;a.npc=mode==='npc';
   let prior=[],crossed=0,crossedStance=0,deepCrossed=0,n=0,maxTwist=0,maxError=0,swingCount=0,maxStanceDrift=0,events=0,turnLeans=[];
   for(let i=0;i<240;i++){
      const desired=i<60?0:i<95?Math.PI/2:i<130?-Math.PI/2:i<165?Math.PI:i<210?0:0;
      const input=mode==='npc'?{forward:i<210?1:0,yaw:desired-Math.PI,faceYaw:desired}:{forward:i<210?-Math.cos(desired):0,right:i<210?Math.sin(desired):0,run:mode==='run'};
      if(mode==='lock'&&i>=60&&i<210){input.forward=0;input.right=0;input.assistTurning=true;a.lockPreparing=true;a.yaw+=Math.max(-.15,Math.min(.15,Math.atan2(Math.sin(desired-a.yaw),Math.cos(desired-a.yaw))));}else a.lockPreparing=false;
      const hits=[];simulateActor(a,input,1/60,world,e=>{if(e.kind==='step')hits.push(e)},0);
      m.update(a,i/60,1/60);
      const targets=readFootPlant(a.footPlant,a,height/1.8,()=>3.5).targets;
      if(i===68||i===103)turnLeans.push(m.bones[0].rotation.z);
      if(i>=60&&i<210){
        for(const [index,t] of targets.entries()){
          const ankle=m.bones[index?16:13].getWorldPosition(new THREE.Vector3()),v=m.root.worldToLocal(ankle.clone());
          const point=m.bones[index?16:13].localToWorld(new THREE.Vector3(0,-.025,.16));
          if(t.x*t.side<-.015){crossed++;if(!t.swing)crossedStance++;if(t.x*t.side<-.08)deepCrossed++;}n++;
          maxTwist=Math.max(maxTwist,Math.abs(t.yaw));maxError=Math.max(maxError,Math.hypot(v.x-t.x,v.z-t.z));
          if(t.swing)swingCount++;
          if(prior[index]&&!t.swing&&!prior[index].swing)maxStanceDrift=Math.max(maxStanceDrift,Math.hypot(point.x-prior[index].point.x,point.z-prior[index].point.z)/(height/1.8));
          prior[index]={swing:t.swing,point};
        }
      }
      for(const e of hits){assert.equal(e.contactSeq,++events);assert.equal(targets.find(t=>t.side===e.side)?.swing,false);}
   }
   console.log(height,mode,{crossed,crossedStance,deepCrossed,n,maxTwist:+maxTwist.toFixed(2),maxError:+maxError.toFixed(2),maxStanceDrift:+maxStanceDrift.toFixed(2),swingCount,events,turnLeans});
   assert.ok(swingCount>20);
   assert.ok(maxTwist<.90,'planted ankle cannot remain facing behind pelvis');
   assert.ok(crossed/n<.08,'feet remain on own side during nearly all frames');
   assert.ok(crossedStance/n<.045,'extended planted crossing');
   assert.ok(maxError<.045,'actual IK ankle tracks anchor');
   assert.ok(maxStanceDrift<.05,'support does not skate');
   
   
   
   
   m.dispose();
 }
});

test('mirrored lateral acceleration produces opposite torso banking, not a fixed lean',()=>{
 const lean=[];
 for(const sign of [-1,1]){
  const m=createCharacter(0,'yeti',()=>3.5),a=createActor('lean','lean',{x:0,z:0,y:3.5});a.yaw=0;a.active=true;
  for(let i=0;i<20;i++){a.vz=4.4;a.walkSpeed=4.4;a.z+=4.4/60;m.update(a,i/60,1/60);}
  for(let i=20;i<35;i++){a.vx=sign*(i-19)*.18;a.x+=a.vx/60;a.z+=4.4/60;a.walkSpeed=Math.hypot(a.vx,a.vz);m.update(a,i/60,1/60);}
  lean.push(m.motionLean);m.dispose();
 }
 assert.ok(lean[0]<-.09&&lean[1]>.09,JSON.stringify(lean));
});
