import * as THREE from 'three';
import {heightAt,materialAt,random} from './terrain.js';
const pose=new THREE.Object3D(),tint=new THREE.Color(),TAU=Math.PI*2;
const caps={low:32,balanced:60,high:90};
// Small bounded instanced leaf/dust chips in the near-body gust. Cosmetic.
export class AirDebris{
 constructor(scene,world){
   this.scene=scene;this.world=world;this.items=[];this.quality='high';this.clock=0;this.seed=0;
   const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute([-.18,0,0,0,.30,0,.18,0,0,0,-.10,0,-.18,0,0,.18,0,0],3));geo.computeVertexNormals();
   this.mesh=new THREE.InstancedMesh(geo,new THREE.MeshBasicMaterial({side:THREE.DoubleSide,color:'#ffffff'}),caps.high);
   this.mesh.frustumCulled=false;this.mesh.count=0;this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.mesh.setColorAt(0,new THREE.Color('#fff'));this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);scene.add(this.mesh);
 }
 setQuality(q){this.quality=q;this.items=this.items.slice(-(caps[q]||caps.high));}
 update(dt,observer,gusts){
   const cap=caps[this.quality]||caps.high;this.clock+=dt;
   if(this.clock>.12){this.clock=0;for(const g of gusts){
     if(g.strength<.16||g.y-heightAt(this.world,g.x,g.z)>Math.max(3,g.height*.13)||Math.hypot(g.x-observer.x,g.z-observer.z)>140+observer.height*2)continue;
     const rng=random(++this.seed*7919);for(let i=0;i<Math.ceil(g.strength*3);i++){
       const theta=rng()*TAU,r=g.radius*(.25+rng()*.65),x=g.x+Math.cos(theta)*r,z=g.z+Math.sin(theta)*r,m=materialAt(this.world,x,z);if(m<4||m>11)continue;
       const scale=.70+Math.min(2.35,g.height*.024)*rng();
       this.items.push({x,z,y:heightAt(this.world,x,z)+.1,vx:(g.dx*.7+Math.cos(theta)*.7)*g.speed*.30,vz:(g.dz*.7+Math.sin(theta)*.7)*g.speed*.30,vy:1.5+g.strength*5.3,age:0,life:1.2+rng()*1.4,s:scale,phase:rng()*TAU,color:m<6?'#e5d7b0':i%2?'#537539':'#f0daa0'});
     }
   }}
   if(this.items.length>cap)this.items.splice(0,this.items.length-cap);
   let n=0;
   this.items=this.items.filter(p=>{p.age+=dt;if(p.age>=p.life)return false;p.x+=p.vx*dt;p.z+=p.vz*dt;p.y+=p.vy*dt;p.vy-=3.2*dt;p.vx*=Math.exp(-dt*1.3);p.vz*=Math.exp(-dt*1.3);p.y=Math.max(heightAt(this.world,p.x,p.z)+.04,p.y);
    if(Math.hypot(p.x-observer.x,p.z-observer.z)>180+observer.height*2)return true;
    const s=p.s*Math.min(1,(p.life-p.age)/.35);pose.position.set(p.x,p.y,p.z);pose.rotation.set(p.phase+p.age*5,p.age*6,p.phase*.7+p.age*3);pose.scale.setScalar(s);pose.updateMatrix();this.mesh.setMatrixAt(n,pose.matrix);this.mesh.setColorAt(n++,tint.set(p.color));return true;});
   this.mesh.count=n;this.mesh.instanceMatrix.needsUpdate=true;this.mesh.instanceColor.needsUpdate=true;
 }
 dispose(){this.scene.remove(this.mesh);this.mesh.geometry.dispose();this.mesh.material.dispose();this.mesh.dispose();}
}
