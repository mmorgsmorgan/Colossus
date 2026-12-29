import * as THREE from 'three';
import {heightAt,materialAt} from './terrain.js';
import {TIDE_SURFACE} from './tide-sigil.js';

/** A physical medallion with inked edges, shared two-face logo and floating ground rings. */
export class TideSigilViews{
  constructor(scene,world,items,logo){
    this.scene=scene;this.world=world;this.views=[];
    const texture=new THREE.TextureLoader().load(logo);texture.colorSpace=THREE.SRGBColorSpace;
    this.texture=texture;
    this.edge=new THREE.MeshBasicMaterial({color:'#14374d'});
    this.rim=new THREE.MeshBasicMaterial({color:'#a1ecff',toneMapped:false});
    this.face=new THREE.MeshBasicMaterial({map:texture,color:0xffffff,side:THREE.DoubleSide,toneMapped:false});
    this.glow=new THREE.MeshBasicMaterial({color:'#58d8ff',transparent:true,opacity:.48,side:THREE.DoubleSide,depthWrite:false,toneMapped:false});
    this.bodyGeometry=new THREE.CylinderGeometry(.53,.53,.13,32);this.bodyGeometry.rotateX(Math.PI/2);
    this.rimGeometry=new THREE.TorusGeometry(.48,.035,6,32);
    this.faceGeometry=new THREE.CircleGeometry(.438,32);
    this.groundGeometry=new THREE.RingGeometry(.75,.81,32);this.groundGeometry.rotateX(-Math.PI/2);
    for(const item of items){
      const root=new THREE.Group(),coin=new THREE.Group(),body=new THREE.Mesh(this.bodyGeometry,this.edge);
      coin.add(body);
      for(const sign of [-1,1]){
        const rim=new THREE.Mesh(this.rimGeometry,this.rim),face=new THREE.Mesh(this.faceGeometry,this.face);
        rim.position.z=.072*sign;face.position.z=.076*sign;
        if(sign===-1)face.rotation.y=Math.PI;
        coin.add(rim,face);
      }
      const ring=new THREE.Mesh(this.groundGeometry,this.glow);ring.position.y=.055;
      root.add(coin,ring);scene.add(root);
      this.views.push({item,root,coin,ring});
    }
    this.auraGeometry=new THREE.RingGeometry(.98,1.08,48);this.auraGeometry.rotateX(-Math.PI/2);
    this.auraMaterial=new THREE.MeshBasicMaterial({color:'#91eaff',side:THREE.DoubleSide,transparent:true,opacity:.75,depthWrite:false,toneMapped:false});
    this.aura=new THREE.Mesh(this.auraGeometry,this.auraMaterial);this.aura.visible=false;this.aura.renderOrder=2;scene.add(this.aura);
  }
  update(time,actor,visible=true){
    for(const {root,item,ring,coin} of this.views){
      root.visible=visible&&!item.found&&!!actor&&Math.hypot(item.x-actor.x,item.z-actor.z)<Math.max(90,actor.height*10);
      if(!root.visible)continue;
      root.position.set(item.x,heightAt(this.world,item.x,item.z),item.z);
      const phase=time*1.6+item.x*.13;
      coin.position.y=1.35+Math.sin(phase)*.17;coin.rotation.y=time*1.25+item.z*.07;
      ring.scale.setScalar(1+.13*Math.sin(phase));
    }
    const active=visible&&actor&&!actor.dead&&actor.tidewalkTime>0&&materialAt(this.world,actor.x,actor.z)<4&&Math.abs(actor.y-TIDE_SURFACE)<Math.max(.75,actor.height*.18);
    this.aura.visible=!!active;
    if(active){this.aura.position.set(actor.x,TIDE_SURFACE+.06,actor.z);this.aura.scale.setScalar(Math.max(.55,actor.height*.25)*(1+.09*Math.sin(time*5)));this.auraMaterial.opacity=.55+.22*Math.sin(time*5);}
  }
  dispose(){
    for(const v of this.views)this.scene.remove(v.root);
    this.scene.remove(this.aura);
    for(const item of [this.texture,this.edge,this.rim,this.face,this.glow,this.bodyGeometry,this.rimGeometry,this.faceGeometry,this.groundGeometry,this.auraGeometry,this.auraMaterial])item.dispose();
  }
}
