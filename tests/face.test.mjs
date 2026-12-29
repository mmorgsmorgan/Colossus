import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createFace,eyeAperture} from '../src/face.js';

test('facial surfaces stay finite, merge into five draw calls and retain outward fur at both detail levels',()=>{
  const materials=Object.fromEntries(['face','muzzle','eye','iris','pupil','dark','coat'].map(key=>[key,new THREE.MeshStandardMaterial()]));
  const face=createFace(materials);assert.ok(face.root.children.length<=5);
  for(const part of face.root.children){
    assert.ok(part.geometry.attributes.position.array.every(Number.isFinite));assert.ok(part.geometry.attributes.normal.array.every(Number.isFinite));
    assert.ok(part.geometry.index.array.every(index=>index<part.geometry.attributes.position.count));
  }
  const high=face.frame.geometry;face.setQuality('low');assert.ok(face.frame.geometry.attributes.position.count<high.attributes.position.count);
  for(const geometry of [high,face.frame.geometry]){
    const positions=geometry.attributes.position.array,index=geometry.index.array;
    for(let i=0;i<index.length;i+=3){const [a,b,c]=index.slice(i,i+3);const z=(positions[b*3]-positions[a*3])*(positions[c*3+1]-positions[a*3+1])-(positions[b*3+1]-positions[a*3+1])*(positions[c*3]-positions[a*3]);assert.ok(z>=-1e-10);}
  }
  // Blink is a uniform on one continuous eye dome, not stacked moving
  // surfaces; vertex data remains bit-for-bit stable across expression.
  const eye=face.root.children.find(part=>part.material.customProgramCacheKey()==='colossus-single-layer-eye-v2');
  assert.ok(eye);
  const before=eye.geometry.attributes.position.array.slice();
  const samples=face.root.children.map(part=>({
    part,vertices:Array.from({length:part.geometry.attributes.position.count},(_,i)=>part.getVertexPosition(i,new THREE.Vector3()))
  }));
  face.setExpression(1,.7); assert.equal(face.eyeBlink.value,1);
  assert.deepEqual(eye.geometry.attributes.position.array,before);
  assert.equal(eye.morphTargetInfluences,undefined,'unchanging eyes do not receive focus morphs');
  for(const {part,vertices} of samples){
    if(part.morphTargetInfluences)assert.equal(part.geometry.morphTargetsRelative,true);
    for(let i=0;i<vertices.length;i++){
      const moved=part.getVertexPosition(i,new THREE.Vector3()).distanceTo(vertices[i]);
      assert.ok(moved<.015,'combat face must remain in its bind location; only brows move');
    }
  }
  assert.equal(eyeAperture(0,-.1,0),1);assert.equal(eyeAperture(0,-.1,1),0);
  assert.equal(eyeAperture(0,-.1,.9),0);
  face.dispose();Object.values(materials).forEach(material=>material.dispose());
});
