import test from 'node:test';
import assert from 'node:assert/strict';
import {generateAnatomy,RIG} from '../src/anatomy.js';
import {generateFur} from '../src/fur.js';

test('layered fur retains normalized rig weights and muscle morphs in both detail levels',()=>{
  const body=generateAnatomy(()=>{},'low'),before=body.positions.slice();
  const coat=generateFur(body),low=generateFur(body,'low');
  assert.ok(low.positions.length<coat.positions.length);
  for(const mesh of [coat,low]){
    const count=mesh.positions.length/3;
    assert.ok(count>3000);assert.equal(mesh.skinWeights.length,count*4);
    assert.ok(mesh.skinIndices.every(index=>index<RIG.length));
    for(let i=0;i<count;i++)assert.ok(Math.abs(mesh.skinWeights.slice(i*4,i*4+4).reduce((a,b)=>a+b,0)-1)<1e-5);
    for(const key of ['positions','normals','growth','flex','breath']){assert.equal(mesh[key].length,count*3);assert.ok(mesh[key].every(Number.isFinite));}
    assert.ok(mesh.indices.every(index=>index<count));
    for(let i=0;i<mesh.indices.length;i+=3){
      const ids=mesh.indices.slice(i,i+3),p=Array.from(ids,id=>Array.from(mesh.positions.slice(id*3,id*3+3)));
      const a=p[1].map((v,c)=>v-p[0][c]),b=p[2].map((v,c)=>v-p[0][c]);
      const n=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],normal=mesh.normals.slice(ids[0]*3,ids[0]*3+3);
      assert.ok(n.reduce((sum,v,c)=>sum+v*normal[c],0)>=-1e-9,'Tuft fronts face outward for correct fur lighting');
    }
  }
  assert.deepEqual(body.positions,before,'The coat does not replace or reshape the body');
});
