import test from 'node:test';
import assert from 'node:assert/strict';
import {createActor,simulateActor,bodyMass,affectedObjects} from '../src/dynamics.js';
import {resizeActor} from '../src/body.js';
import {readFootPlant} from '../src/locomotion.js';
import {impactProfile,objectImpactDamage,contactDustStyle} from '../src/impact-profile.js';
import {SIZE,heightAt,deformTerrain} from '../src/terrain.js';
const world=(material=6)=>({heights:new Float32Array(SIZE*SIZE).fill(3.5),deformation:new Float32Array(SIZE*SIZE),materials:new Uint8Array(SIZE*SIZE).fill(material),buildings:[],trees:[],destroyed:new Set()});
test('authority emits a single side-labelled contact at shared planted sole location without excess damage budget',()=>{
 const w=world(),a=createActor('test','Test',{x:0,z:0,y:3.5});resizeActor(a,18);a.yaw=0;
 const events=[];let moved=0,prior={x:a.x,z:a.z};
 for(let i=0;i<600;i++){
   const frame=[];
   simulateActor(a,{forward:i<500?1:0,run:i>=250&&i<500},1/60,w,e=>{if(e.kind==='step')frame.push(e);},0);
   moved+=Math.hypot(a.x-prior.x,a.z-prior.z);prior={x:a.x,z:a.z};
   const before=JSON.stringify(a.footPlant),visual=readFootPlant(a.footPlant,a,a.height/1.8,(x,z)=>heightAt(w,x,z));
   assert.equal(JSON.stringify(a.footPlant),before,'visual read-only');
   for(const e of frame){
    const foot=visual.targets.find(t=>t.side===e.side),c=Math.cos(a.yaw),s=Math.sin(a.yaw);
    assert.ok(foot&&!foot.swing);
    const wx=a.x+(foot.x*c+foot.z*s)*a.height/1.8,wz=a.z+(-foot.x*s+foot.z*c)*a.height/1.8;
    assert.ok(Math.hypot(wx-e.footX,wz-e.footZ)<1e-8,'actually shared planted anchor');
    assert.ok(Math.abs(Math.hypot(e.x-e.footX,e.z-e.footZ)-.065*a.height/1.8)<1e-8);
    assert.ok(e.contactWeight>=0&&e.contactWeight<=1);
    events.push(e);
   }
 }
 assert.ok(events.length>8);assert.equal(new Set(events.map(e=>e.contactSeq)).size,events.length);
 assert.ok(events.every((e,i)=>e.contactSeq===i+1));
 assert.ok(events.reduce((sum,e)=>sum+e.contactWeight,0)<=moved/(18*.67)+1e-8,'aggregate distance budget not increased');
 const walkEvents=events.filter(e=>e.contactWeight>.01);
 assert.ok(walkEvents.some(e=>e.side===1)&&walkEvents.some(e=>e.side===-1));
 console.log('actual authority contacts',events.length,'budget',events.reduce((sum,e)=>sum+e.contactWeight,0).toFixed(3),'old equivalent', (moved/(18*.67)).toFixed(3));
});
test('turn-only planted contact has no terrain/destruction budget; jump does not emit airborne footfalls',()=>{
 const w=world(),a=createActor('test','Test',{x:0,z:0,y:3.5});resizeActor(a,18);const events=[];
 for(let i=0;i<180;i++)simulateActor(a,{turn:1},1/60,w,e=>{if(e.kind==='step')events.push(e);},0);
 assert.ok(events.length>0);assert.ok(events.every(e=>e.contactWeight===0&&!impactProfile(e).destructive));
 simulateActor(a,{jump:true},1/60,w,()=>{},0);
 for(let i=0;i<90;i++)simulateActor(a,{forward:1},1/60,w,e=>{if(!a.grounded)assert.notEqual(e.kind,'step');},0);
});
test('weighted footprint projection depresses actual rendered 4m triangle even when fine mask hits no lattice vertex',()=>{
 const w=world(),clone=world(),event={kind:'step',x:2,z:2,height:5,yaw:0,force:bodyMass(5)*3,contactWeight:.5};
 const before=heightAt(w,2,2),change=deformTerrain(w,event),other=deformTerrain(clone,event);
 assert.ok(change.projected>0&&heightAt(w,2,2)<before,'coarse physics/render height changes');
 assert.deepEqual(change,other);assert.deepEqual(w.deformation,clone.deformation);
 const zero=world();assert.equal(deformTerrain(zero,{...event,contactWeight:0}),null);
 const profile=impactProfile(event),full=impactProfile({...event,contactWeight:1});
 assert.equal(profile.radius,full.radius);assert.equal(profile.pressure,full.pressure*.5);
});
test('partial structure transition emits one stable stage while existing break list is unchanged',()=>{
 const w=world(),b={id:'b1',x:0,z:0,y:3.5,w:5,d:5,h:6,kind:'house',health:1,angle:0};w.buildings=[b];
 const e={kind:'step',height:20,x:0,z:0,force:bodyMass(20)*3,contactWeight:.25};
 const stages=[];let broken=[];
 for(let i=0;i<100&&!broken.length;i++)broken=affectedObjects(w,e,stages);
 assert.ok(stages.length>=1);assert.ok(stages.every((d,i)=>d.id==='b1'&&(!i||d.stage>stages[i-1].stage)));
 assert.ok(broken.includes('b1')&&w.destroyed.has('b1'));
});

test('footfall dust is close to sole, material-colored and scales without raising authority budget',()=>{
 const e={kind:'step',height:18,contactWeight:.5},sand=contactDustStyle(e,4),stone=contactDustStyle(e,13),snow=contactDustStyle(e,15),human=contactDustStyle({...e,height:1.8},6);
 assert.notDeepEqual(sand.color,stone.color);assert.notDeepEqual(stone.color,snow.color);
 assert.ok(sand.radius<18*.12&&human.size<sand.size&&human.count<sand.count);
 assert.ok(contactDustStyle({...e,kind:'landing'},4).count>sand.count);
});
