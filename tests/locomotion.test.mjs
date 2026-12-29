import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {stepTarget,attackFootTarget,localDodgeDirection,dodgeWeight,dodgeFootTarget} from '../src/locomotion.js';
import {generateAnatomy} from '../src/anatomy.js';
import {installAnatomy,createCharacter} from '../src/character.js';
import {FIST_OFFSET} from '../src/punch.js';
import {fistAt} from '../src/body.js';

test('stance stays on ground, swing lifts and cycles join without snapping',()=>{
  for(const side of [-1,1])for(const walk of [.25,1,1.65])for(const mature of [0,1]){
    let a=stepTarget(0,side,walk,mature),foundLift=false;
    for(let i=1;i<=720;i++){const b=stepTarget(i/720*Math.PI*2,side,walk,mature);
      assert.ok(Math.abs(a.z-b.z)<.015);assert.ok(Math.abs(a.y-b.y)<.009);assert.ok(Math.abs(a.toe-b.toe)<.009);
      if(b.swing&&b.y>.081)foundLift=true;else if(!b.swing)assert.equal(b.y,.08);
      assert.ok(Object.values(b).filter(v=>typeof v==='number').every(Number.isFinite));a=b;
    }
    assert.ok(foundLift);
  }
  assert.ok(Math.abs(attackFootTarget(1,-.001,1,0).z-attackFootTarget(1,.001,1,0).z)<.001);
});

test('render model uses finite planted leg IK and exact active punch contact',()=>{
  // CanvasTexture does not need a browser when exercising only the skeleton.
  globalThis.document={createElement:()=>({getContext:()=>({
    fillRect(){},beginPath(){},moveTo(){},quadraticCurveTo(){},stroke(){},createLinearGradient(){return{addColorStop(){}};}
  })})};
  const mesh=generateAnatomy(()=>{},'low');installAnatomy(mesh,mesh);
  const model=createCharacter(),actor={height:1.8,x:0,y:0,z:0,yaw:0,walkSpeed:2.4,gait:0,grounded:true};
  for(let i=0;i<90;i++){
    actor.gait=i/90*2*Math.PI;model.update(actor,i/60,1/60);
    for(const [thigh,calf,foot] of [[11,12,13],[14,15,16]]){
      const points=[thigh,calf,foot].map(idx=>model.bones[idx].getWorldPosition(new THREE.Vector3()));
      assert.ok(Math.abs(points[0].distanceTo(points[1])-.4)<1e-6);assert.ok(Math.abs(points[1].distanceTo(points[2])-.36)<1e-6);
      assert.ok(points.every(v=>v.toArray().every(Number.isFinite)));
    }
  }
  for(const side of [-1,1]){
    const p=.38;Object.assign(actor,{punching:true,punchSide:side,punchTime:.7*p,blocking:false,punchKind:'light'});
    model.update(actor,2,1/60);
    const actual=model.bones[side===1?10:7].localToWorld(new THREE.Vector3(...FIST_OFFSET(side)));
    assert.ok(actual.distanceTo(new THREE.Vector3(...Object.values(fistAt(actor,p))))<1e-5,'IK does not alter active contact');
  }
  assert.equal(model.skin.skeleton,model.coat.skeleton);
  // The rendered thumb and palm are anatomically oriented while idle and
  // walking, and swapping the visual palette cannot change the shared rig.
  Object.assign(actor,{punching:false,blocking:false,walkSpeed:0});
  for(let i=0;i<150;i++)model.update(actor,4+i/60,1/60);
  for(const side of [-1,1]){
    const q=model.bones[side===1?10:7].getWorldQuaternion(new THREE.Quaternion());
    const palm=new THREE.Vector3(0,0,1).applyQuaternion(q),thumb=new THREE.Vector3(side,0,0).applyQuaternion(q);
    assert.ok(palm.dot(new THREE.Vector3(-side,0,0))>.62,'relaxed palm faces thigh');
    assert.ok(thumb.dot(new THREE.Vector3(0,0,1))>.60,'thumb faces forward');
  }
  // At a stationary guard, both foot toe points are world-planted.
  // Alternate punch hands without changing the stance or skating either toe.
  Object.assign(actor,{height:1.8,x:0,y:0,z:0,yaw:0,walkSpeed:0,punching:false,blocking:true,grounded:true,punchSide:1,punchKind:'light'});
  for(let i=0;i<100;i++)model.update(actor,5+i/60,1/60);
  const toePoints=()=>[13,16].map(i=>model.bones[i].localToWorld(new THREE.Vector3(0,-.025,.16)));
  const planted=toePoints();
  for(const side of [1,-1]){
    for(let i=0;i<=60;i++){
      Object.assign(actor,{punching:true,blocking:false,punchSide:side,punchTime:.7*i/60});
      model.update(actor,7+i/60,1/60);
      const toes=toePoints();
      for(let foot=0;foot<2;foot++)assert.ok(toes[foot].distanceTo(planted[foot])<.012,'rendered toe stays planted through alternating punches');
    }
  }
  Object.assign(actor,{punching:false,blocking:false});
  // Regression: focus morph previously collapsed all face features into
  // the blue skull when punching, dodging or guarding. Raycast the actual
  // posed, skinned body, coat and facial surfaces from the front at giant
  // scale, including head yaw and the active punch interval. Rays begin
  // close to the face to exclude intentional obstruction by raised fists.
  const ray=new THREE.Raycaster();
  Object.assign(actor,{height:90,yaw:1.7,walkSpeed:0,blocking:false,dodgeTime:0});
  model.setQuality('low');
  const head=model.bones[4];
  const checkpoints=[
    {punching:false,punchTime:0}, {punching:true,punchTime:.07},
    {punching:true,punchTime:.28}, {punching:true,punchTime:.56},
    {punching:false,dodgeTime:.16,knockX:1},
    {dodgeTime:0,blocking:true}
  ];
  for(const quality of ['low','high']){
    model.setQuality(quality);
    for(const state of checkpoints){
      Object.assign(actor,state);actor.yaw+=.12;
      for(let i=0;i<16;i++)model.update(actor,2+i/60,1/60);
      model.skin.skeleton.update();
      for(const point of [[-.042,.077,.131],[.042,.077,.131],[0,.001,.161]]){
        const target=head.localToWorld(new THREE.Vector3(...point));
        const origin=head.localToWorld(new THREE.Vector3(0,.077,.45));
        ray.set(origin,target.clone().sub(origin).normalize());
        const hit=ray.intersectObjects([model.skin,model.coat,model.face.root],true)[0];
        assert.ok(hit?.object.userData.referenceFace,'face remains first visible surface in combat, '+quality+' '+JSON.stringify(state));
        const depth=head.worldToLocal(hit.point.clone()).z;
        assert.ok(depth>.123,'eye/mouth remains in front of skull');
      }
    }
  }
  const playerMaterial=model.coat.material;
  const other=createCharacter(0,'bone');assert.notEqual(other.coat.material,playerMaterial);assert.equal(model.coat.material,playerMaterial);
  const counts=[],colors=[];
  for(const variant of ['bone','relic','shadow']){
    other.setVariant(variant);let count=0;other.root.traverse(part=>{if(part.name==='undying-decoration')count++;});
    counts.push(count);colors.push(other.coat.material.color.getHexString());
    assert.equal(other.skin.skeleton,other.coat.skeleton);
  }
  assert.equal(new Set(counts).size,3);assert.equal(new Set(colors).size,3);
  other.setVariant('yeti');assert.equal(other.coat.material,playerMaterial);let decor=0;other.root.traverse(part=>{if(part.name==='undying-decoration')decor++;});assert.equal(decor,0);
  other.dispose();
  model.face.setExpression(1,.5);assert.equal(model.face.eyeBlink.value,1);assert.ok(model.face.root.children.some(part=>part.morphTargetInfluences?.[0]===.5));
  model.dispose();
  delete globalThis.document;
});

test('planted combat anchors, rear heel pivot and direction-specific dodge mechanics',()=>{
  for(const side of [-1,1])for(const lead of [-1,1]){
    const rest=attackFootTarget(side,lead,0,0);
    for(let i=0;i<=100;i++){
      const next=attackFootTarget(side,lead,i/100,1-i/100);
      assert.equal(next.x,rest.x);
      // A pivot's ankle moves slightly, but its toe point remains fixed.
      const toeY=next.y-.025*Math.cos(next.toe)-.16*Math.sin(next.toe);
      const toeZ=next.z-.025*Math.sin(next.toe)+.16*Math.cos(next.toe);
      assert.ok(Math.abs(toeY-(rest.y-.025))<1e-9);
      assert.ok(Math.abs(toeZ-(rest.z+.16))<1e-9);
      if(side!==lead)assert.equal(next.toe,0);
    }
  }
  const lateral=localDodgeDirection(6,0,0),front=localDodgeDirection(0,6,0),back=localDodgeDirection(0,-6,0);
  assert.ok(dodgeWeight(lateral,1).leanZ<-.2);
  assert.equal(dodgeWeight(lateral,1).leanX,0);
  assert.ok(dodgeWeight(front,1).leanX>.2);
  assert.ok(dodgeWeight(back,1).leanX<-.2);
  assert.ok(dodgeFootTarget(1,lateral,1,.5).x>.1);
  assert.ok(dodgeFootTarget(1,front,1,.5).z>.1);
  assert.ok(dodgeFootTarget(-1,back,1,.5).z<-.1);
  assert.ok(Math.abs(localDodgeDirection(6,0,Math.PI/2).z-1)<1e-8);
});
