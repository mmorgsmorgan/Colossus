import test from 'node:test';
import assert from 'node:assert/strict';
import {radialStick,releaseOwnedPointers} from '../src/mobile-input.js';
test('small thumb jitter is zero, intermediate input is continuous, full travel remains full speed',()=>{
 const r=39.2;
 for(const [x,y] of [[0,0],[3,1],[-3,-1],[0,5]]){const v=radialStick(x,y,r);assert.equal(v.forward,0);assert.equal(v.right,0);}
 const mid=radialStick(r/2,0,r);assert.ok(mid.right>.4&&mid.right<.5);assert.equal(mid.forward,0);
 const max=radialStick(100,-100,r);assert.ok(Math.abs(Math.hypot(max.right,max.forward)-1)<1e-12);assert.ok(Math.abs(Math.hypot(max.thumbX,max.thumbY)-r)<1e-12);assert.ok(max.right>0&&max.forward>0);
 const up=radialStick(0,-r,r);assert.equal(up.forward,1);assert.equal(up.right,0);
 const boundary=radialStick(r*.13001,0,r);assert.ok(boundary.right<.00002&&boundary.right>=0);
 assert.equal(radialStick(NaN,3,r).right,0);
});
test('cleanup releases only live owning pointers; map is empty before late capture loss and stale pointers are harmless',()=>{
 const owners=new Map(),released=[];owners.set(4,{hasPointerCapture:()=>true,releasePointerCapture(id){assert.equal(owners.size,0);released.push(id);}});owners.set(5,{hasPointerCapture:()=>false,releasePointerCapture(){throw Error('should not release');}});owners.set(6,{hasPointerCapture:()=>true,releasePointerCapture(){throw Error('stale target');}});
 releaseOwnedPointers(owners);assert.deepEqual(released,[4]);assert.equal(owners.size,0);releaseOwnedPointers(owners);assert.equal(owners.size,0);
});
