import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {cameraFraming,terrainCameraClearance,buildingCameraClearance} from '../src/camera-framing.js';
function projection(h,aspect,pitch=.28){
  const f=cameraFraming(h,aspect,1,pitch),t=new THREE.Vector3(0,h*f.center,0),c=new THREE.PerspectiveCamera(48,aspect,.08,6500);
  c.position.set(0,t.y+Math.sin(pitch)*f.distance,Math.cos(pitch)*f.distance);c.lookAt(t);c.updateMatrixWorld(true);
  const y=p=>.5-p.clone().project(c).y*.5;
  return {head:y(new THREE.Vector3(0,h*1.02,0)),feet:y(new THREE.Vector3(0,0,0)),f};
}
test('giant default portrait framing fits head and feet between compact HUD and bottom controls',()=>{
 const p=projection(90,390/844);console.log('90m portrait normalized fit',p.head,p.feet);
 assert.ok(p.head>.30&&p.feet<.78);assert.ok(p.feet-p.head>.28);
 const mid=projection(18,390/844);assert.ok(mid.head>.27&&mid.feet<.79);
});
test('desktop giant and human retain useful body scale without hard lock on any camera heading',()=>{
 for(const h of [1.8,18,90]){
  const p=projection(h,1000/700);assert.ok(p.head>.12&&p.feet<.9);assert.ok(p.feet-p.head>.30);
  const f=cameraFraming(h,1.5,1,.28),near=cameraFraming(h,1.5,.65,.28),far=cameraFraming(h,1.5,3.5,.28);
  assert.ok(Math.abs(near.distance/f.distance-.65)<1e-10);assert.ok(Math.abs(far.distance/f.distance-3.5)<1e-10);
 }
});
test('camera clearance lifts above actual ridge and intact building, destroyed building ignored',()=>{
 const t={x:0,y:5,z:0},p={x:0,y:4,z:10};
 const ridge=(x,z)=>z>4.5&&z<6.5?10:0;
 assert.ok(terrainCameraClearance(t,p,10,ridge)>15);
 assert.equal(terrainCameraClearance(t,{...p,y:20},10,ridge),20);
 const b={id:'house',x:0,z:10,y:1,w:4,d:4,h:8,angle:.4};
 assert.ok(buildingCameraClearance(p,[b],new Set(),10)>9);
 assert.equal(buildingCameraClearance(p,[b],new Set(['house']),10),4);
});
