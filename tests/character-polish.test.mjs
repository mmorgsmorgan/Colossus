import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {generateAnatomy} from '../src/anatomy.js';
import {generateFur,coatProfile} from '../src/fur.js';
import {installAnatomy,createCharacter} from '../src/character.js';
test('coat has anatomical flow, distinct shorter flexion tufts and bounded curved geometry',()=>{
 const mantle=coatProfile(.21,1.39,-.04),belly=coatProfile(.05,1.10,.08),knee=coatProfile(.10,.44,.04),forearm=coatProfile(.30,.96,.02);
 assert.ok(mantle.length>belly.length*1.8&&mantle.density>belly.density*1.8);
 assert.ok(knee.length<forearm.length*.65);
 assert.ok(Math.abs(mantle.flow[0])>Math.abs(belly.flow[0]));
 const body=generateAnatomy(()=>{},'low'),fur=generateFur(body,'low');
 assert.ok(fur.positions.length/3<=6200&&fur.indices.length/3<=5500);
 assert.ok(fur.normals.every(Number.isFinite));
 let shoulder=0,head=0;
 for(let i=0;i<body.positions.length;i+=3){
   const x=body.positions[i],y=body.positions[i+1],grown=x+body.growth[i];
   if(y>1.34&&y<1.43)shoulder=Math.max(shoulder,Math.abs(grown));
   if(y>1.66&&y<1.72)head=Math.max(head,Math.abs(x));
 }
 assert.ok(shoulder*2>.665,'mature shoulders have visible mass');
 assert.ok(Math.abs(head*2-.219)<.006,'head silhouette unchanged');
 globalThis.document={createElement:()=>({getContext:()=>({fillRect(){},beginPath(){},moveTo(){},quadraticCurveTo(){},stroke(){},createLinearGradient(){return{addColorStop(){}};}})})};
 installAnatomy(body,body);
 const model=createCharacter(),a={height:18,x:0,y:2,z:0,yaw:0,grounded:false,walkSpeed:0,gait:0,vy:13,jumpTakeoff:.15};
 function point(i){return model.bones[i].getWorldPosition(new THREE.Vector3()).sub(model.root.position).multiplyScalar(.1);}
 model.update(a,1,1/60);assert.ok(point(7).y>1.27&&point(10).y>1.27,'takeoff arm drive');
 a.vy=0;a.jumpTakeoff=0;model.update(a,1.25,1/60);
 assert.ok(Math.abs(point(13).y-point(16).y)>.12,'asymmetric flight knee lead');
 a.vy=-12.8;model.update(a,1.7,1/60);
 assert.ok(point(13).y<.105&&point(16).y<.105,'late descent extends both legs before landing');
 model.dispose();delete globalThis.document;
});
