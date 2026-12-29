import test from 'node:test';
import assert from 'node:assert/strict';
import {generateAnatomy,RIG} from '../src/anatomy.js';

test('Titan skin is one connected watertight surface with normalized skeletal weights',()=>{
  const mesh=generateAnatomy(()=>{},'low'),count=mesh.positions.length/3,parent=Array.from({length:count},(_,i)=>i),edges=new Map();
  const find=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
  for(let i=0;i<mesh.indices.length;i+=3)for(let j=0;j<3;j++){
    const a=mesh.indices[i+j],b=mesh.indices[i+(j+1)%3],key=Math.min(a,b)*count+Math.max(a,b);
    parent[find(a)]=find(b);edges.set(key,(edges.get(key)||0)+1);
  }
  assert.ok(count>7000);assert.equal(new Set(parent.map((_,i)=>find(i))).size,1);
  assert.ok([...edges.values()].every(n=>n===2),'No seams or open joint gaps');
  assert.ok(mesh.positions.every(Number.isFinite));assert.ok(mesh.normals.every(Number.isFinite));
  for(let i=0;i<count;i++){
    const weights=mesh.skinWeights.slice(i*4,i*4+4);assert.ok(Math.abs(weights.reduce((a,b)=>a+b,0)-1)<1e-5);
    assert.ok(mesh.skinIndices.slice(i*4,i*4+4).every(id=>id<RIG.length));
  }
});
