import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {generateAnatomy} from '../src/anatomy.js';

function fingerSections(data,y){
  const intervals=[],p=data.positions;
  for(let i=0;i<data.indices.length;i+=3){
    const ids=Array.from(data.indices.slice(i,i+3));if(ids.some(id=>p[id*3]<.25))continue;
    const points=[];
    for(let j=0;j<3;j++){
      const a=ids[j]*3,b=ids[(j+1)%3]*3;
      if((p[a+1]<y)===(p[b+1]<y))continue;
      const t=(y-p[a+1])/(p[b+1]-p[a+1]);points.push(p[a]+(p[b]-p[a])*t);
    }
    if(points.length===2)intervals.push([Math.min(...points),Math.max(...points)]);
  }
  intervals.sort((a,b)=>a[0]-b[0]);const joined=[];
  for(const interval of intervals){const last=joined.at(-1);if(last&&interval[0]<=last[1]+.00005)last[1]=Math.max(last[1],interval[1]);else joined.push(interval);}
  return joined;
}
for(const detail of ['low','high'])test(`${detail} detail retains distinct fingers, a medial foot arch, and rigid distal skin weights`,()=>{
  const data=generateAnatomy(()=>{},detail);
  assert.equal(fingerSections(data,.676).length,4,'Four separate finger silhouettes must survive meshing');
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(data.positions,3));geometry.setIndex(new THREE.BufferAttribute(data.indices,1));
  const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));mesh.updateMatrixWorld(true);
  const sole=(x,z)=>new THREE.Raycaster(new THREE.Vector3(x,-.02,z),new THREE.Vector3(0,1,0)).intersectObject(mesh)[0]?.point.y;
  assert.ok(Math.abs(sole(.099,-.025)-.002)<.002,'Heel rests on a level pad');
  assert.ok(Math.abs(sole(.101,.12)-.002)<.002,'Ball rests on the same level pad');
  assert.ok(sole(.067,.048)>.017,'Medial arch remains raised');
  assert.ok(sole(.12,.048)<.015,'Outer sole remains supportive');
  let digits=0,toes=0;
  for(let i=0;i<data.positions.length/3;i++){
    const x=data.positions[i*3],y=data.positions[i*3+1],z=data.positions[i*3+2];
    if(Math.abs(x)>.26&&y<.69){
      digits++;assert.equal(data.skinIndices[i*4],x>0?10:7);assert.equal(data.skinWeights[i*4],1);
      assert.ok(data.growth.slice(i*3,i*3+3).every(v=>v===0));assert.ok(data.flex.slice(i*3,i*3+3).every(v=>v===0));
    }
    if(y<.04&&z>.165){toes++;assert.equal(data.skinIndices[i*4],x>0?16:13);assert.equal(data.skinWeights[i*4],1);}
    assert.ok(data.grip.slice(i*3,i*3+3).every(Number.isFinite));
  }
  assert.ok(digits>100);assert.ok(toes>100);geometry.dispose();mesh.material.dispose();
});
