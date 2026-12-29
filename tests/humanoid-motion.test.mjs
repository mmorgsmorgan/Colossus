import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {generateAnatomy} from '../src/anatomy.js';
import {installAnatomy,createCharacter} from '../src/character.js';
import {createActor,simulateActor} from '../src/dynamics.js';
import {resizeActor} from '../src/body.js';
import {SIZE,generateTerrain,heightAt,deformTerrain} from '../src/terrain.js';
import {jointFurFactor} from '../src/fur.js';
const terrain={heights:new Float32Array(SIZE*SIZE).fill(2),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(6),buildings:[],trees:[],destroyed:new Set()};
test('live rendered rig holds world-space stance toe at human, medium and giant scale',()=>{
 globalThis.document={createElement:()=>({getContext:()=>({fillRect(){},beginPath(){},moveTo(){},quadraticCurveTo(){},stroke(){},createLinearGradient(){return{addColorStop(){}};}})})};
 const anatomy=generateAnatomy(()=>{},'low');installAnatomy(anatomy,anatomy);
 for(const h of [1.8,18,70])for(const run of [false,true]){
  const model=createCharacter(0,'yeti',()=>2);
  const a=createActor('a','a',{x:0,y:2,z:0});resizeActor(a,h);a.active=true;a.yaw=0;
  let prev=[],rootTravel=0,footTravel=0;
  for(let i=0;i<220;i++){
   const oldZ=a.z;
   a.walkSpeed=(run?7.4:4.4)*Math.sqrt(h/1.8);a.z+=a.walkSpeed/60;a.gait+=a.walkSpeed/60/(h*.67)*Math.PI;
   model.update(a,i/60,1/60);
   const samples=model.footTargets.map((target,index)=>({target,point:model.bones[index===0?13:16].localToWorld(new THREE.Vector3(0,-.025,.16))}));
   if(i>60)for(const [index,sample] of samples.entries()){
    const prior=prev[index],phase=sample.target.phase;
    if(prior&&!sample.target.swing&&!prior.target.swing&&phase>prior.target.phase&&phase>.08&&phase<.43){
     rootTravel+=a.z-oldZ;footTravel+=Math.hypot(sample.point.x-prior.point.x,sample.point.z-prior.point.z);
    }
   }
   prev=samples;
  }
  const ratio=footTravel/rootTravel;
  console.log(h,run?'run':'walk','stance drift',ratio.toFixed(3));
  assert.ok(rootTravel>0&&ratio<.15,'world stance foot drift must be <15% of root travel: '+ratio);
  model.dispose();
 }
 // Turning / incline / sprint stop / scale growth against actual rig.
 const ground=(x,z)=>2+.07*x+.04*z;
 const model=createCharacter(0,'yeti',ground),a=createActor('turn','turn',{x:0,z:0,y:2});a.active=true;
 let previous=null,maxTurnDrift=0,maxDepth=0;
 for(let i=0;i<260;i++){
   const walking=i<180,turning=i>=40&&i<180;
   if(i>=110&&i<150)resizeActor(a,a.height*1.008);
   if(turning)a.yaw+=.025;
   a.walkSpeed=walking?7.4*Math.sqrt(a.height/1.8):0;
   if(walking){a.x+=Math.sin(a.yaw)*a.walkSpeed/60;a.z+=Math.cos(a.yaw)*a.walkSpeed/60;}
   a.y=ground(a.x,a.z);model.update(a,i/60,1/60);
   const toes=model.footTargets.map((target,index)=>({target,point:model.bones[index?16:13].localToWorld(new THREE.Vector3(0,-.025,.16))}));
   for(const [index,sample] of toes.entries()){
     assert.ok(sample.point.toArray().every(Number.isFinite));
     if(!sample.target.swing){
       maxDepth=Math.max(maxDepth,(ground(sample.point.x,sample.point.z)-sample.point.y)/(a.height/1.8));
       if(previous&&turning&&!previous[index].target.swing&&sample.target.phase>previous[index].target.phase&&i<105){
         maxTurnDrift=Math.max(maxTurnDrift,sample.point.distanceTo(previous[index].point)/(a.height/1.8));
       }
     }
   }
   previous=toes;
 }
 console.log('turn stance max frame drift',maxTurnDrift.toFixed(3),'max toe penetration',maxDepth.toFixed(3));
 assert.ok(maxTurnDrift<.04,'turn contact must not slide or snap');assert.ok(maxDepth<.055,'terrain aware toe must not sink substantially');
 assert.ok(model.footTargets.every(t=>!t.swing&&Math.abs(t.z)<.04),'sprint stop returns flat neutral stance');model.dispose();
 // Real authority simulation -> read-only render rig -> exact touchdown.
 const authoritative=createActor('authority','authority',{x:0,z:0,y:2});resizeActor(authoritative,18);authoritative.active=true;
 const authoritativeModel=createCharacter(0,'yeti',()=>2);let contacts=0;
 for(let i=0;i<380;i++){
   const hits=[];
   simulateActor(authoritative,{forward:1,run:i>180},1/60,terrain,e=>{if(e.kind==='step')hits.push(e);},0);
   authoritativeModel.update(authoritative,i/60,1/60);
   for(const event of hits){
     const bone=authoritativeModel.bones[event.side===-1?13:16],position=bone.getWorldPosition(new THREE.Vector3());
     assert.ok(Math.hypot(position.x-event.footX,position.z-event.footZ)<.03,'actual renderer ankle follows authoritative anchor');contacts++;
   }
 }
 assert.ok(contacts>4);authoritativeModel.dispose();
 delete globalThis.document;
});
test('Solo tap buffers a scale-sensitive jump windup and preserves launch impulse and landing',()=>{
 for(const h of [1.8,18,70]){
  const a=createActor('a','a',{x:0,z:0,y:2});resizeActor(a,h);a.sandboxCombat=true;a.active=true;
  const events=[];simulateActor(a,{jump:true},1/60,terrain,e=>events.push(e),0);
  assert.equal(a.grounded,true);assert.ok(a.jumpWindup>=.09);
  let t=0;while(a.grounded&&t<1){simulateActor(a,{},1/60,terrain,e=>events.push(e),0);t+=1/60;}
  assert.ok(!a.grounded&&t>=.08&&t<.18);
  assert.ok(Math.abs(a.vy-(Math.sqrt(2*9.81*Math.max(1.15,h*.55))-9.81/60))<1e-7);
  for(let i=0;i<600&&!a.grounded;i++)simulateActor(a,{},1/60,terrain,e=>events.push(e),0);
  assert.ok(a.grounded&&events.some(e=>e.kind==='landing'));assert.equal(a.jumpWindup,0);
 }
});
test('fine joint fur reveals elbow/knee while retaining shoulder mane',()=>{
 assert.ok(jointFurFactor(.29,1.075)<.6);assert.ok(jointFurFactor(.1,.44)<.6);
 assert.ok(jointFurFactor(.20,1.39)>.99);assert.ok(jointFurFactor(.1,.85)>.99);
});

test('18m landing crater does not bury actual skinned feet in settled guard or strike',()=>{
 globalThis.document={createElement:()=>({getContext:()=>({fillRect(){},beginPath(){},moveTo(){},quadraticCurveTo(){},stroke(){},createLinearGradient(){return{addColorStop(){}};}})})};
 const anatomy=generateAnatomy(()=>{},'low');installAnatomy(anatomy,anatomy);
 const world=generateTerrain(7);world.destroyed=new Set();world.buildings=[];
 const a=createActor('test','test',world.spawn);resizeActor(a,18);a.active=true;a.sandboxCombat=true;a.yaw=Math.PI;
 const model=createCharacter(0,'yeti',(x,z)=>heightAt(world,x,z));model.setQuality('low');
 const step=(command,i)=>{simulateActor(a,command,1/60,world,e=>{if(e.kind==='landing')deformTerrain(world,e);},0);model.update(a,i/60,1/60);};
 for(let i=0;i<60;i++)step({},i);
 step({jump:true},60);
 for(let i=61;i<400;i++)step({},i);
 function measure(label){
   const skin=model.skin,attrs=skin.geometry.attributes;model.root.updateMatrixWorld(true);skin.skeleton.update();
   for(const i of [13,16]){
     let min=Infinity,count=0,buried=0;const v=new THREE.Vector3();
     for(let j=0;j<attrs.position.count;j++){if(attrs.skinIndex.getX(j)!==i||attrs.skinWeight.getX(j)<.68)continue;
       skin.getVertexPosition(j,v);skin.localToWorld(v);const gap=v.y-heightAt(world,v.x,v.z);
       min=Math.min(min,gap);count++;if(gap<-.05)buried++;
     }
     console.log(label,i,'minGap',min.toFixed(3),'buried',buried/count);
     assert.ok(buried/count<.025,label+' foot buried '+buried/count);
   }
 }
 measure('settled crater');
 for(let i=400;i<440;i++)step({block:true},i);measure('guard crater');
 step({punch:true},440);for(let i=441;i<460;i++)step({},i);measure('contact crater');
 model.dispose();delete globalThis.document;
});
