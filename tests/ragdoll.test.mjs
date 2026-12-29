import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {RIG} from '../src/anatomy.js';
import {createRagdoll} from '../src/ragdoll.js';
import {SIZE} from '../src/terrain.js';

test('a jointed corpse collapses onto the rendered terrain and releases its physics bodies',async()=>{
  await RAPIER.init();const physics=new RAPIER.World({x:0,y:-9.81,z:0});
  try {
    const world={heights:new Float32Array(SIZE*SIZE).fill(2),deformation:new Float32Array(SIZE*SIZE)};
    const root=new THREE.Group();root.position.y=2;root.scale.setScalar(10);
    const bones=RIG.map(()=>new THREE.Bone());
    for(let i=0;i<RIG.length;i++){bones[i].position.fromArray(RIG[i][2]);const parent=RIG[i][1];if(parent>=0){bones[i].position.sub(new THREE.Vector3(...RIG[parent][2]));bones[parent].add(bones[i]);}else root.add(bones[i]);}
    root.updateMatrixWorld(true);const model={root,bones},actor={height:18,x:0,z:0,fallYaw:0,knockX:0,knockZ:7};
    const corpse=createRagdoll(model,actor,physics,RAPIER,world),before=corpse.parts[2].body.translation().y;
    assert.equal(corpse.parts.length,RIG.length);
    physics.timestep=1/60;for(let i=0;i<480;i++){physics.step();corpse.update();}
    const after=corpse.parts[2].body.translation().y;assert.ok(after<before-5,`Chest falls from ${before} to ${after}`);assert.ok(after>1,'Corpse remains above the terrain');
    const torso=bones[2].getWorldPosition(new THREE.Vector3());assert.ok(Number.isFinite(torso.y));
    corpse.refreshGround();corpse.dispose();assert.equal(model.ragdoll,null);assert.equal(physics.bodies.len(),0);
  }finally{physics.free();}
});
