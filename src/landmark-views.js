import * as THREE from 'three';
import {heightAt} from './terrain.js';
/** Real painted stone, brass and crystal geometry; no texture or physics allocations per frame. */
export class LandmarkViews {
  constructor(scene,world,sites){
    this.scene=scene;this.world=world;this.views=[];
    this.geometries=[new THREE.CylinderGeometry(2.4,2.65,.34,12),new THREE.BoxGeometry(.46,2.7,.46),new THREE.CylinderGeometry(.93,1.36,.42,8),new THREE.OctahedronGeometry(.65),new THREE.TorusGeometry(1.12,.07,5,20),new THREE.CylinderGeometry(.41,.66,2,8)];
    this.materials=['#6c827e','#e9dab5','#293c49','#eb9b45','#83decd'].map(color=>new THREE.MeshToonMaterial({color}));
    for(const site of sites){
      const root=new THREE.Group();
      const mesh=(g,m,x,y,z)=>{const object=new THREE.Mesh(this.geometries[g],this.materials[m]);object.position.set(x,y,z);root.add(object);return object;};
      mesh(0,0,0,.1,0);
      let crystal;
      if(site.kind==='rest'){
        for(const x of [-1.55,1.55])for(const z of [-1.55,1.55]){mesh(1,1,x,1.45,z);mesh(2,2,x,3,z);}
        mesh(2,2,0,3.45,0).scale.set(2.1,1,2.1);
        crystal=mesh(3,3,0,1.8,0);mesh(5,1,0,.7,0).scale.y=.5;
      }else{
        mesh(5,0,0,1,0).scale.set(1.5,1.2,1.5);
        mesh(5,1,0,3.2,0).scale.set(1.1,1.75,1.1);
        mesh(2,2,0,5.05,0);
        crystal=mesh(3,3,0,5.8,0);crystal.scale.setScalar(1.25);
      }
      const ring=mesh(4,4,0,.36,0);ring.rotation.x=-Math.PI/2;ring.scale.setScalar(1.6);
      scene.add(root);this.views.push({site,root,crystal,ring});
    }
  }
  update(t,actor,visible){
    for(const {site,root,crystal,ring} of this.views){
      root.visible=visible&&!!actor&&Math.hypot(site.x-actor.x,site.z-actor.z)<Math.max(150,actor.height*10);
      if(!root.visible)continue;
      root.position.set(site.x,heightAt(this.world,site.x,site.z),site.z);
      crystal.rotation.y=t*.5;crystal.material=this.materials[site.visited&&site.kind==='signal'||site.cooldown>0?4:3];
      ring.scale.setScalar(1.6+.08*Math.sin(t*2));
    }
  }
  dispose(){for(const view of this.views)this.scene.remove(view.root);for(const resource of [...this.geometries,...this.materials])resource.dispose();}
}
