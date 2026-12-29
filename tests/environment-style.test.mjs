import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {SIZE} from '../src/terrain.js';
import {paintedMaterial,illustratedTerrainPixels,gabledRoof,createHomeDetails,AdaptiveResolution} from '../src/environment-style.js';
import {IslandWildlife,IllustratedClouds} from '../src/wildlife.js';

const n=SIZE*SIZE,heights=new Float32Array(n),materials=new Uint8Array(n),deformation=new Float32Array(n);
heights.fill(-4);materials.fill(2);
const world={seed:7,heights,materials,deformation,villages:[{x:8,z:12}],coast:{x:0,z:0},spawn:{x:8,z:12}};
test('illustrated terrain is deterministic, opaque and does not mutate world inputs',()=>{
  const a=illustratedTerrainPixels(world,32),b=illustratedTerrainPixels(world,32);
  assert.deepEqual(a,b);
  assert.equal(a.length,32*32*4);
  for(let i=3;i<a.length;i+=4)assert.equal(a[i],255);
  assert.equal(heights[480],-4);assert.equal(materials[480],2);assert.equal(deformation[480],0);
});
test('actual gable geometry and batched home details have finite positions',()=>{
  const b={w:4.8,d:5.4,h:6},wall=new THREE.Mesh(new THREE.BoxGeometry(b.w,b.h,b.d),paintedMaterial()),roof=new THREE.Mesh(gabledRoof(b.w,b.d,b.h*.31),paintedMaterial());
  wall.position.y=b.h*.5;roof.position.y=b.h;
  const {facade,outline}=createHomeDetails(b,wall,roof);
  for(const geo of [wall.geometry,roof.geometry,facade.geometry,outline.geometry]){
    assert(geo.attributes.position.count>0);
    for(const number of geo.attributes.position.array)assert(Number.isFinite(number));
  }
});
test('wildlife uses bounded, finite instanced motion; quality reduces nearby counts',()=>{
  const scene=new THREE.Scene(),wild=new IslandWildlife(world,scene);
  assert(wild.birdPaths.length>0);assert(wild.fishPaths.length>0);
  const actor={x:0,z:0,height:1.8},t=.3;
  wild.update(t,actor);
  const count=wild.birdBody.count,fishCount=wild.fishBody.count;
  assert(count>0&&fishCount>0);
  const mat=new THREE.Matrix4();wild.wingsL.getMatrixAt(0,mat);
  assert(mat.elements.every(Number.isFinite));
  const previous=mat.clone();wild.update(t+.5,actor);wild.wingsL.getMatrixAt(0,mat);
  assert.notDeepEqual(mat.elements,previous.elements);
  wild.setQuality('low');wild.update(t+1,actor);
  assert(wild.birdBody.count<count&&wild.fishBody.count<fishCount);
  assert(wild.meshes.length<=8);
  wild.dispose();assert.equal(scene.children.length,0);
});
test('cloud batches are bounded and animated',()=>{
 const scene=new THREE.Scene(),clouds=new IllustratedClouds(scene,world),actor={x:0,z:0,height:1.8};
 clouds.update(0,actor);const count=clouds.mesh.count;assert(count>0&&count<=170);const mat=new THREE.Matrix4();
 clouds.mesh.getMatrixAt(0,mat);const before=mat.clone();clouds.update(2,actor);clouds.mesh.getMatrixAt(0,mat);assert.notDeepEqual(mat.elements,before.elements);
 clouds.setQuality('low');clouds.update(2,actor);assert(clouds.mesh.count<count);clouds.dispose();assert.equal(scene.children.length,0);
});
test('adaptive render resolution reacts slowly to load, respects preset caps',()=>{
 globalThis.window={innerWidth:1280,innerHeight:720,devicePixelRatio:2};
 const renderer={setPixelRatio(v){this.ratio=v;},setSize(w,h){this.size=[w,h];}};
 const adaptive=new AdaptiveResolution(renderer,'balanced');assert.equal(renderer.ratio,1);
 for(let i=0;i<50;i++)adaptive.sample(.085);
 assert(renderer.ratio<1&&renderer.ratio>=.67);
 adaptive.configure('low');assert(renderer.ratio<=.76);
 assert.deepEqual(renderer.size,[1280,720]);delete globalThis.window;
});
