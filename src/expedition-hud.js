import * as THREE from 'three';
import { heightAt } from './terrain.js';

export function attachExpeditionHUD(engine) {
  const card=document.querySelector('#expedition-objective'),title=card.querySelector('h2');
  const hint=card.querySelector('p'),distance=card.querySelector('output'),pin=document.querySelector('#objective-pin');
  const discovery=card.querySelector('#heartstone-hint');
  const report=card.querySelector('#watchpost-progress');
  const crystal=new THREE.Mesh(new THREE.OctahedronGeometry(.63),new THREE.MeshBasicMaterial({color:0xffca77}));
  const heartstone=new THREE.Mesh(crystal.geometry,new THREE.MeshBasicMaterial({color:0x8ed4fb}));
  heartstone.scale.set(.68,.87,.68);
  const seal=new THREE.Mesh(new THREE.RingGeometry(5.65,6,44),new THREE.MeshBasicMaterial({color:0xffca77,side:THREE.DoubleSide,transparent:true,opacity:.85,depthWrite:false}));
  const ward=new THREE.Mesh(new THREE.CylinderGeometry(.56,1.1,3.9,6),new THREE.MeshStandardMaterial({color:0x82b5bd,emissive:0x528c99,emissiveIntensity:.3,roughness:.6}));
  seal.rotation.x=-Math.PI/2;
  engine.scene.add(crystal,seal,heartstone,ward);
  const projected=new THREE.Vector3(),cameraPoint=new THREE.Vector3();
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let stage=-1;
  return (objective,actor,playing)=>{
    card.hidden=!playing;
    const point=playing&&!actor.dead?objective.point:null;
    const defense=objective.defense;
    const defending=playing&&!!defense;
    ward.visible=defending;
    report.hidden=!defending;
    if(defending){
      const health=Math.ceil(defense.health);
      const progress=`Wave ${defense.wave} of 2 · Ward ${health}%`;
      if(report.textContent!==progress)report.textContent=progress;
      ward.position.set(point?.x??defense.ward.x,heightAt(engine.world,defense.ward.x,defense.ward.z)+1.95,defense.ward.z);
      ward.material.emissiveIntensity=.13+health/100*.37;
    }
    const secret=objective.heartstoneAt;
    const nearHeartstone=playing&&!actor.dead&&!objective.heartstone&&Math.hypot(actor.x-secret.x,actor.z-secret.z)<13;
    heartstone.visible=nearHeartstone;
    discovery.hidden=!nearHeartstone&&!objective.heartstone;
    const discoveryText=objective.heartstone?'Heartstone · +15% maximum vitality':actor.height>=4?'Blue glow nearby. Shrink below 4 m to reach it.':'Follow the blue glow to a Heartstone.';
    if(discovery.textContent!==discoveryText)discovery.textContent=discoveryText;
    if(nearHeartstone){
      heartstone.position.set(secret.x,heightAt(engine.world,secret.x,secret.z)+.65,secret.z);
      heartstone.rotation.y=reducedMotion.matches?0:-engine.time*.8;
    }
    crystal.visible=!!point&&!defending&&objective.stage===0;
    seal.visible=!!point&&!defending&&objective.stage===2;
    pin.hidden=!point;
    const nextStage=defending?'watchpost':objective.stage;
    if(stage!==nextStage){
      title.textContent=defending?'Defend the Watchpost':objective.name;
      hint.textContent=defending?'Stop both raiders. Keep your throws and stomps clear of the ward.':objective.hint;
      stage=nextStage;
    }
    if(!point){distance.textContent='';return;}
    const metres=Math.round(Math.hypot(actor.x-point.x,actor.z-point.z));
    const label=`${metres} m`;
    if(distance.textContent!==label)distance.textContent=label;
    const ground=heightAt(engine.world,point.x,point.z);
    if(crystal.visible){
      const sway=reducedMotion.matches?0:Math.sin(engine.time*1.9)*.16;
      crystal.position.set(point.x,ground+1.25+sway,point.z);
      crystal.rotation.y=reducedMotion.matches?0:engine.time*1.2;
    }
    if(seal.visible)seal.position.set(point.x,ground+.24,point.z);
    projected.set(point.x,ground+(defending?4.3:point.height?point.height*1.27:2.2),point.z);
    cameraPoint.copy(projected).applyMatrix4(engine.camera.matrixWorldInverse);
    projected.project(engine.camera);
    const behind=cameraPoint.z>0;
    let x=projected.x*(behind?-1:1),y=projected.y*(behind?-1:1);
    if(behind&&Math.abs(x)<.1)x=.2;
    const outside=behind||Math.abs(x)>.9||Math.abs(y)>.72;
    if(outside){const limit=Math.max(Math.abs(x)/.9,Math.abs(y)/.72,.01);x/=limit;y/=limit;}
    const screenX=(.5+x*.5)*innerWidth,screenY=(.5-y*.5)*innerHeight;
    pin.style.transform=`translate3d(${screenX}px,${screenY}px,0) translate(-50%,-50%)`;
    pin.classList.toggle('at-edge',outside);
  };
}
