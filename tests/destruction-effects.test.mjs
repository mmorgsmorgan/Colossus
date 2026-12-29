import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {bodyMass,createActor,simulateActor,affectedObjects,indexDestructibles} from '../src/dynamics.js';
import {impactProfile,objectImpactDamage} from '../src/impact-profile.js';
import {SIZE,deformTerrain,heightAt} from '../src/terrain.js';
import {ruinPieces,PersistentRuins,ImpactDust} from '../src/destruction-effects.js';

const heights=new Float32Array(SIZE*SIZE),materials=new Uint8Array(SIZE*SIZE);
heights.fill(3.5);materials.fill(6);
const house=(id,x=0,z=0,kind='house')=>({id,x,z,y:3.5,w:5,d:4.8,h:6,kind,health:1,angle:.36});
const tree=(id,x=0,z=0)=>({id,x,z,y:3.5,size:12,kind:0,health:1});
const world=(buildings=[],trees=[])=>({seed:7,heights,materials,deformation:new Float32Array(SIZE*SIZE),destroyed:new Set(),buildings,trees});
const event=(height,kind,speed,x=0,z=0)=>({id:11,x,z,height,kind,yaw:.2,force:bodyMass(height)*speed,actor:'local'});

test('impact pressure scales with mass and landing velocity; human jumps do not erode objects',()=>{
 const w=world([house('b1')],[tree('t1')]);
 for(let i=0;i<100;i++)assert.deepEqual(affectedObjects(w,event(1.8,'landing',5)),[]);
 assert.equal(w.buildings[0].health,1);assert.equal(w.trees[0].health,1);
 const giantSoft=event(40,'landing',1.1),giantHard=event(40,'landing',24);
 assert.deepEqual(affectedObjects(w,giantSoft),[]);
 assert.ok(impactProfile(giantHard).radius>impactProfile(giantSoft).radius);
 assert.ok(affectedObjects(w,giantHard).includes('b1'));
});
test('large landing affects structures nearby while the outer ring fades; towers resist more',()=>{
 const hard=event(90,'landing',31),p=impactProfile(hard);
 const outer=house('b2',p.radius+10,0),close=house('b1',0,0);
 assert.equal(objectImpactDamage(outer,p,p.radius+10),0);
 assert.ok(objectImpactDamage(close,p,0)>objectImpactDamage(house('b3',0,0,'tower'),p,0));
 const w=world([close,house('b-near',14,0),outer],[tree('t1',2,0)]);
 const clone=world(w.buildings.map(o=>({...o})),w.trees.map(o=>({...o})));
 indexDestructibles(w);
 const broken=affectedObjects(w,hard).sort();
 assert.deepEqual(broken,affectedObjects(clone,hard).sort());
 assert(broken.includes('b1')&&broken.includes('b-near')&&broken.includes('t1'));
 assert(!broken.includes('b2'));assert.equal(w.buildings[2].health,1);
 assert.deepEqual(affectedObjects(w,hard),[]);
});
test('idle overlapping giant does not produce damage; moving giant emits direct contact',()=>{
 const b=house('b-overlap'),w=world([b]),a=createActor('test','Test',{x:0,z:0,y:3.5});
 a.height=25;const hits=[];
 simulateActor(a,{},.05,w,e=>hits.push(e),0);
 assert(!hits.some(e=>e.kind==='collision'));
 for(let i=0;i<4;i++)simulateActor(a,{forward:1},.05,w,e=>hits.push(e),0);
 const contact=hits.find(e=>e.kind==='collision');
 assert(contact&&contact.objectId==='b-overlap'&&contact.force>0);
 const close=world([house('b-overlap'),house('b-next',.1,0)]);
 affectedObjects(close,{...contact,force:1e8});
 assert(close.destroyed.has('b-overlap'));assert(!close.destroyed.has('b-next'));
});
test('terrain carving uses impulse, not height alone; gentle large landing leaves no crater',()=>{
 const quiet=world(),hard=world(),soft=world();
 assert.equal(deformTerrain(quiet,event(40,'landing',1.1)),null);
 const a=deformTerrain(soft,event(40,'landing',4)),b=deformTerrain(hard,event(40,'landing',24));
 assert(a&&b&&b.depth>a.depth&&b.radius>a.radius);
 assert(heightAt(hard,0,0)<heightAt(soft,0,0));
});
test('destroyed IDs regenerate identical, persistent ruin geometry even after culling',()=>{
 const b=house('b1'),t=tree('t1');
 assert.deepEqual(ruinPieces(b,'building',7),ruinPieces(b,'building',7));
 assert(ruinPieces(b,'building').some(p=>p.shape==='block'));
 assert(ruinPieces(t,'tree').some(p=>p.shape==='wood'));
 const scene=new THREE.Scene(),ruins=new PersistentRuins(scene,world());
 assert(ruins.mark(b,'building'));assert(!ruins.mark(b,'building'));assert(ruins.mark(t,'tree'));
 const actor={x:0,z:0,height:1.8};
 ruins.update(actor,.3);const before=Object.values(ruins.meshes).map(m=>m.count);
 assert(before.every(n=>n>0));
 ruins.update({x:1000,z:1000,height:1.8},.3);
 assert(Object.values(ruins.meshes).every(m=>m.count===0));
 assert.equal(ruins.records.size,2);
 ruins.update(actor,.3);assert.deepEqual(Object.values(ruins.meshes).map(m=>m.count),before);
 ruins.dispose();assert.equal(scene.children.length,0);
});
test('white dust remains visible on low preset, respects strict budget, and expires',()=>{
 const scene=new THREE.Scene(),dust=new ImpactDust(scene),actor={x:0,z:0,height:90};
 dust.setQuality('low');dust.emitImpact(event(1.8,'landing',5),3.5);
 assert.equal(dust.puffs.length,0);
 for(let i=0;i<30;i++)dust.emitCollapse(house('b'+i),event(90,'landing',31),3.5,'building');
 dust.emitImpact(event(90,'landing',31),3.5);assert(dust.puffs.length<=112);
 dust.update(.2,actor);assert(dust.mesh.geometry.instanceCount>0&&dust.mesh.geometry.instanceCount<=112);
 for(let i=0;i<60;i++)dust.update(.2,actor);
 assert.equal(dust.mesh.geometry.instanceCount,0);
 dust.dispose();assert.equal(scene.children.length,0);
});
