import * as THREE from 'three';
import {RIG} from './anatomy.js';
import {heightAt} from './terrain.js';

export function createRagdoll(model,actor,physics,RAPIER,world) {
  model.root.updateMatrixWorld(true);
  const scale=actor.height/1.8,parts=[];
  for(let i=0;i<RIG.length;i++) {
    const bone=model.bones[i],origin=bone.getWorldPosition(new THREE.Vector3()),boneRotation=bone.getWorldQuaternion(new THREE.Quaternion());
    const direction=new THREE.Vector3(...RIG[i][3]).sub(new THREE.Vector3(...RIG[i][2])).multiplyScalar(scale).applyQuaternion(boneRotation);
    const length=direction.length(),rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction.clone().normalize()),center=origin.clone().addScaledVector(direction,.5),radius=RIG[i][4]*scale;
    const body=physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(center.x,center.y,center.z).setRotation(rotation).setLinearDamping(.5).setAngularDamping(1.6).setCanSleep(true));
    physics.createCollider(RAPIER.ColliderDesc.capsule(Math.max(.01,length*.5-radius),radius).setDensity(950).setFriction(.85).setRestitution(.03).setCollisionGroups(0x00020001),body);
    body.setLinvel({x:actor.knockX||Math.sin(actor.fallYaw)*2,y:-.5,z:actor.knockZ||Math.cos(actor.fallYaw)*2},true);
    body.setAngvel({x:Math.cos(actor.fallYaw)*.6,y:0,z:-Math.sin(actor.fallYaw)*.6},true);
    const part={body,origin,center,rotation,length,offset:rotation.clone().invert().multiply(boneRotation)};parts.push(part);
    const parent=RIG[i][1];
    if(parent>=0){const p=parts[parent],a=origin.clone().sub(p.center).applyQuaternion(p.rotation.clone().invert()),b=origin.clone().sub(center).applyQuaternion(rotation.clone().invert());const joint=physics.createImpulseJoint(RAPIER.JointData.spherical(a,b),p.body,body,true);joint.setContactsEnabled(false);}
  }
  let ground;
  const radius=Math.max(16,Math.ceil(actor.height*1.3/4)*4),cx=Math.round(actor.x/4)*4,cz=Math.round(actor.z/4)*4,n=radius/2;
  function refreshGround(){
    if(ground)physics.removeCollider(ground,true);
    const vertices=new Float32Array((n+1)*(n+1)*3),indices=new Uint32Array(n*n*6);let offset=0;
    for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){const k=(j*(n+1)+i)*3,x=cx-radius+i*4,z=cz-radius+j*4;vertices[k]=x;vertices[k+1]=heightAt(world,x,z);vertices[k+2]=z;}
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1;indices.set([a,c,b,b,c,d],offset);offset+=6;}
    ground=physics.createCollider(RAPIER.ColliderDesc.trimesh(vertices,indices).setCollisionGroups(0x00010002).setFriction(.9));
  }
  refreshGround();
  const ragdoll={parts,refreshGround,update(){
    for(let i=0;i<parts.length;i++){
      const part=parts[i],p=part.body.translation(),q=part.body.rotation(),rotation=new THREE.Quaternion(q.x,q.y,q.z,q.w);
      const origin=new THREE.Vector3(p.x,p.y,p.z).add(new THREE.Vector3(0,-part.length*.5,0).applyQuaternion(rotation)),bone=model.bones[i];
      bone.parent.updateWorldMatrix(true,false);bone.position.copy(bone.parent.worldToLocal(origin));
      bone.quaternion.copy(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(rotation).multiply(part.offset));bone.updateMatrixWorld(true);
    }
  },dispose(){for(const p of parts)physics.removeRigidBody(p.body);if(ground)physics.removeCollider(ground,true);model.ragdoll=null;}};
  model.ragdoll=ragdoll;return ragdoll;
}
