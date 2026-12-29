import * as THREE from 'three';
import {SIZE,HALF,heightAt,materialAt,random} from './terrain.js';
import {paintedMaterial} from './environment-style.js';
import {gustAt} from './environment-response.js';

const TAU=Math.PI*2,rootPose=new THREE.Object3D(),partPose=new THREE.Object3D(),matrix=new THREE.Matrix4();
function baked(geo,sx,sy,sz){geo.scale(sx,sy,sz);return geo;}
function meshBatch(geo,mat,max){
  const out=new THREE.InstancedMesh(geo,mat,max);
  out.count=0;out.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  out.frustumCulled=false;
  return out;
}
function wing(sign){
  const p=[],colors=[],cream=new THREE.Color('#e8eff0'),ink=new THREE.Color('#4b6175');
  function tri(a,b,c,color){for(const v of [a,b,c]){p.push(sign*v[0],v[1],v[2]);colors.push(color.r,color.g,color.b);}}
  // Elbow, wrist, tapered pinions. Geometry visibly flaps rather than
  // swivelling a static V decal.
  const a=[.07,.0,.10],b=[.33,.045,.18],c=[.78,.08,.07],d=[1.12,.02,-.16],e=[.66,-.025,-.20],f=[.31,-.035,-.17],g=[.09,0,-.22];
  tri(a,b,e,cream);tri(a,e,g,cream);tri(b,c,e,cream);tri(c,d,e,ink);tri(e,f,g,cream);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.computeVertexNormals();
  return geo;
}
function tail(){
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute([0,0,-.24,-.24,.02,-.49,.23,.02,-.49],3));geo.computeVertexNormals();return geo;
}
function fishTail(){
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute([0,0,-.3,-.23,.11,-.59,0,0,-.52,0,0,-.3,0,0,-.52,.23,.11,-.59],3));geo.computeVertexNormals();return geo;
}
// Birds and fish are cosmetic, seeded local animation. They do not enter
// physics, destruction, collision, session snapshots or progression.
export class IslandWildlife{
  constructor(world,scene){
    this.world=world;this.scene=scene;this.quality='high';this.lastTime=null;
    const rng=random((world.seed||7)*671+31);
    this.birdPaths=[];
    const birdSites=[...world.villages,world.coast||world.spawn];
    for(const site of birdSites)for(let n=0;n<5;n++){
      const r=13+rng()*34;
      this.birdPaths.push({x:site.x+(rng()-.5)*16,z:site.z+(rng()-.5)*16,r,alt:n<2?3.9+rng()*5.9:9+rng()*24,lowFlight:n<2,phase:rng()*TAU,speed:(.11+rng()*.10)*(n%2?1:-1),s:.72+rng()*.42,flap:rng()*TAU});
    }
    const wingMat=paintedMaterial({vertexColors:true,side:THREE.DoubleSide}),bodyMat=paintedMaterial({color:'#e5edf0'}),dark=paintedMaterial({color:'#486073',side:THREE.DoubleSide});
    this.birdBody=meshBatch(baked(new THREE.SphereGeometry(1,8,6),.16,.12,.34),bodyMat,this.birdPaths.length);
    this.wingsL=meshBatch(wing(-1),wingMat,this.birdPaths.length);
    this.wingsR=meshBatch(wing(1),wingMat,this.birdPaths.length);
    this.birdTail=meshBatch(tail(),dark,this.birdPaths.length);
    this.birdMeshes=[this.birdBody,this.wingsL,this.wingsR,this.birdTail];
    this.fishPaths=[];
    const schools=[];
    const candidate=(x,z)=>{
      if(Math.abs(x)>HALF-25||Math.abs(z)>HALF-25||heightAt(world,x,z)>-.8||heightAt(world,x,z)<-14)return;
      // Find breathing room for circular schools without land clipping.
      let safe=true;
      for(let i=0;i<8;i++){const a=i*TAU/8;if(heightAt(world,x+Math.cos(a)*6,z+Math.sin(a)*6)>-.6){safe=false;break;}}
      if(!safe||schools.some(s=>Math.hypot(s.x-x,s.z-z)<38))return;
      schools.push({x,z});
    };
    const coast=world.coast||world.spawn;
    // Populate the shore the player can travel to, then populate other
    // shallow coasts. Keep this search bounded and deterministic.
    for(let n=0;n<360&&schools.length<8;n++){
      const a=rng()*TAU,r=9+rng()*100;
      candidate(coast.x+Math.cos(a)*r,coast.z+Math.sin(a)*r);
    }
    for(let n=0;n<3200&&schools.length<22;n++)candidate(rng()*SIZE-HALF,rng()*SIZE-HALF);
    for(const site of schools)for(let i=0;i<5;i++){
      this.fishPaths.push({...site,r:2.1+rng()*4.2,phase:rng()*TAU,speed:.21+rng()*.18,swim:rng()*TAU,s:.75+rng()*.6,depth:.14+rng()*.14});
    }
    const fishMat=paintedMaterial({color:'#244e68'}),tailMat=paintedMaterial({color:'#347d91',side:THREE.DoubleSide});
    this.fishBody=meshBatch(baked(new THREE.SphereGeometry(1,7,5),.13,.10,.33),fishMat,this.fishPaths.length);
    this.fishTail=meshBatch(fishTail(),tailMat,this.fishPaths.length);
    this.fishMeshes=[this.fishBody,this.fishTail];
    // A tiny surface ripple provides a glimpse of schooling even in deep
    // turquoise water; no giant impact ripples or network messages required.
    this.wakeMeshes=[];
    const wakeGeo=new THREE.BufferGeometry();
    wakeGeo.setAttribute('position',new THREE.Float32BufferAttribute([-.11,0,.02,0,0,-.1,.11,0,.02,.11,0,.02,0,0,-.15,.16,0,.045],3));
    wakeGeo.computeVertexNormals();
    const wakeMat=new THREE.MeshBasicMaterial({color:'#cfedf0',side:THREE.DoubleSide,transparent:true,opacity:.55,depthWrite:false});
    this.wakes=meshBatch(wakeGeo,wakeMat,this.fishPaths.length);this.wakes.renderOrder=4;
    this.meshes=[...this.birdMeshes,...this.fishMeshes,this.wakes];
    for(const mesh of this.meshes)scene.add(mesh);
  }
  setQuality(q){this.quality=q;}
  update(t,actor,gusts=[],wakes=[]){
    const dt=Math.min(.10,Math.max(0,this.lastTime===null?.016:t-this.lastTime));this.lastTime=t;
    const low=this.quality==='low',range=(low?165:310)+Math.min(180,actor.height*2);
    let count=0;
    for(let i=0;i<this.birdPaths.length;i++){
      const b=this.birdPaths[i];
      if(low&&i%5>1)continue;
      if(Math.hypot(b.x-actor.x,b.z-actor.z)>range+b.r)continue;
      const a=t*b.speed+b.phase,bx=b.x+Math.cos(a)*b.r,bz=b.z+Math.sin(a)*b.r;
      const by=Math.max(heightAt(this.world,bx,bz)+(b.lowFlight?3.1:8),b.alt+heightAt(this.world,b.x,b.z)*.78)+Math.sin(t*.8+b.flap)*1.6;
      const threat=gustAt(gusts,bx+(b.ox||0),by+(b.oy||0),bz+(b.oz||0),{bird:true}),ease=1-Math.exp(-dt*(threat.strength>0?3.6:1.1));
      b.ox=(b.ox||0)+(threat.x*23-(b.ox||0))*ease;b.oz=(b.oz||0)+(threat.z*23-(b.oz||0))*ease;b.oy=(b.oy||0)+(threat.y*18-(b.oy||0))*ease;
      const x=bx+b.ox,z=bz+b.oz,y=Math.max(heightAt(this.world,x,z)+3,by+b.oy);
      const yaw=Math.atan2(-Math.sin(a)*b.speed+threat.x*.7,Math.cos(a)*b.speed+threat.z*.7);
      const flap=Math.sin(t*(5.1+threat.strength*5)+b.flap)*(.27+.30*Math.sin(t*.38+b.phase)**2+threat.strength*.22);
      rootPose.position.set(x,y,z);rootPose.rotation.set(.025*Math.sin(t*.8+b.phase),yaw,.11*Math.sign(b.speed));rootPose.scale.setScalar(b.s);rootPose.updateMatrix();
      this.birdBody.setMatrixAt(count,rootPose.matrix);this.birdTail.setMatrixAt(count,rootPose.matrix);
      for(const [sign,mesh] of [[-1,this.wingsL],[1,this.wingsR]]){
        partPose.position.set(0,.015,.02);partPose.rotation.set(0,.08*sign,flap*sign);partPose.scale.setScalar(1);partPose.updateMatrix();
        matrix.multiplyMatrices(rootPose.matrix,partPose.matrix);mesh.setMatrixAt(count,matrix);
      }
      count++;
    }
    for(const m of this.birdMeshes){m.count=count;m.instanceMatrix.needsUpdate=true;}
    let fishCount=0;
    for(let i=0;i<this.fishPaths.length;i++){
      const f=this.fishPaths[i];
      if(low&&i%5>1)continue;
      if(Math.hypot(f.x-actor.x,f.z-actor.z)>(low?76:140)+Math.min(100,actor.height))continue;
      const a=t*f.speed+f.phase,bx=f.x+Math.cos(a)*f.r,bz=f.z+Math.sin(a)*f.r;
      let awayX=0,awayZ=0,alarm=0;
      for(const w of wakes){const dx=bx-w.x,dz=bz-w.z,d=Math.max(.1,Math.hypot(dx,dz)),range=Math.max(3,w.radius*3.4),threat=Math.max(0,1-d/range)*Math.min(1,w.amplitude+.3);awayX+=dx/d*threat;awayZ+=dz/d*threat;alarm=Math.max(alarm,threat);}
      const ease=1-Math.exp(-dt*(alarm>0?3.4:1.0));f.ox=(f.ox||0)+(awayX*8-(f.ox||0))*ease;f.oz=(f.oz||0)+(awayZ*8-(f.oz||0))*ease;f.dive=(f.dive||0)+(alarm*1.65-(f.dive||0))*ease;
      let x=bx+f.ox,z=bz+f.oz;
      // Escape velocity never pushes swimmers ashore or through a new crater wall.
      if(heightAt(this.world,x,z)>-.55){x=bx;z=bz;f.ox*=.6;f.oz*=.6;}
      if(heightAt(this.world,x,z)>-.55)continue;
      const yaw=Math.atan2(-Math.sin(a)+awayX,Math.cos(a)+awayZ),wiggle=.16*Math.sin(t*(8+alarm*8)+f.swim);
      rootPose.position.set(x,Math.max(heightAt(this.world,x,z)+.16,.36-f.depth-f.dive),z);rootPose.rotation.set(0,yaw+wiggle,0);rootPose.scale.setScalar(f.s);rootPose.updateMatrix();
      this.fishBody.setMatrixAt(fishCount,rootPose.matrix);
      partPose.position.set(0,0,-.19);partPose.rotation.set(0,wiggle*2,0);partPose.scale.setScalar(1);partPose.updateMatrix();
      matrix.multiplyMatrices(rootPose.matrix,partPose.matrix);this.fishTail.setMatrixAt(fishCount,matrix);
      rootPose.position.set(x,.49,z);rootPose.rotation.set(0,yaw,0);const wakeFade=Math.max(0,1-f.dive*2.4);rootPose.scale.set(f.s*1.55*wakeFade,wakeFade,f.s*1.9*wakeFade);rootPose.updateMatrix();this.wakes.setMatrixAt(fishCount,rootPose.matrix);
      fishCount++;
    }
    for(const m of [...this.fishMeshes,this.wakes]){m.count=fishCount;m.instanceMatrix.needsUpdate=true;}
  }
  dispose(){
    const materials=new Set();
    for(const mesh of this.meshes){this.scene.remove(mesh);mesh.geometry.dispose();materials.add(mesh.material);mesh.dispose();}
    for(const m of materials)m.dispose();
  }
}

export class IllustratedClouds{
  constructor(scene,world){
    this.scene=scene;this.quality='high';this.lastTime=null;
    const rng=random((world.seed||7)*91+71),count=34;
    this.seeds=Array.from({length:count},(_,i)=>({x:rng()*2600-1300,z:rng()*2600-1300,y:110+rng()*95,s:15+rng()*26,speed:.7+i*.009,puffs:Array.from({length:5},(_,j)=>({x:(j-2)*.58,z:(rng()-.5)*.6,y:rng()*.15,scale:.7+rng()*.4}))}));
    this.mesh=meshBatch(new THREE.IcosahedronGeometry(1,1),paintedMaterial({color:'#eaf0f3'}),count*5);this.mesh.count=count*5;
    const shade=new THREE.Color();let i=0;
    for(const seed of this.seeds)for(const p of seed.puffs){this.mesh.setColorAt(i++,shade.set(p.y>.08?'#f5f7f5':'#dce9ef'));}
    this.mesh.instanceColor.needsUpdate=true;scene.add(this.mesh);
    // A few low terrain/coast mist banks can actually intersect Titan bodies;
    // they are not an opaque blanket across the archipelago.
    const lowSites=[world.coast||world.spawn,...world.villages.slice(0,7)];
    this.mistSeeds=lowSites.map((site,i)=>({x:site.x+(rng()-.5)*40,z:site.z+(rng()-.5)*48,y:Math.max(4,heightAt(world,site.x,site.z))+9+rng()*13,s:8+rng()*9,phase:rng()*TAU,speed:.17+i*.013,puffs:Array.from({length:3},(_,j)=>({x:(j-1)*.70,z:(rng()-.5)*.5,y:rng()*.12,scale:.75+rng()*.25}))}));
    this.mist=meshBatch(new THREE.IcosahedronGeometry(1,1),paintedMaterial({color:'#e9f3f3',transparent:true,opacity:.28,depthWrite:false}),this.mistSeeds.length*3);this.mist.renderOrder=3;scene.add(this.mist);
  }
  setQuality(q){this.quality=q;}
  update(t,actor,gusts=[]){
    const dt=Math.min(.10,Math.max(0,this.lastTime===null?.016:t-this.lastTime));this.lastTime=t;
    let count=0;
    const deform=(seed,x,y,z,max,allow)=>{
      const f=allow?gustAt(gusts,x,y-seed.s*.18,z,{cloud:true}):{x:0,y:0,z:0,strength:0};
      const ease=1-Math.exp(-dt*(f.strength>0?2.7:.85));
      seed.ox=(seed.ox||0)+(f.x*max-(seed.ox||0))*ease;seed.oz=(seed.oz||0)+(f.z*max-(seed.oz||0))*ease;seed.oy=(seed.oy||0)+(f.y*max*.32-(seed.oy||0))*ease;
    };
    for(let i=0;i<this.seeds.length;i++){
      const s=this.seeds[i];
      if(this.quality==='low'&&i%3!==0)continue;
      const x=((s.x+1400+t*s.speed)%2800+2800)%2800-1400;
      if(Math.hypot(x-actor.x,s.z-actor.z)>1250)continue;
      deform(s,x,s.y,s.z,s.s*.68,s.y<145);
      for(const p of s.puffs){
        rootPose.position.set(x+p.x*s.s+(s.ox||0),s.y+p.y*s.s+(s.oy||0),s.z+p.z*s.s+(s.oz||0));rootPose.rotation.set(0,.1,0);
        rootPose.scale.set(s.s*p.scale,s.s*.27*p.scale,s.s*.57*p.scale);rootPose.updateMatrix();this.mesh.setMatrixAt(count++,rootPose.matrix);
      }
    }
    this.mesh.count=count;this.mesh.instanceMatrix.needsUpdate=true;
    let mistCount=0;
    for(const [i,m] of this.mistSeeds.entries()){
      if(this.quality==='low'&&i%2)continue;
      const x=m.x+Math.sin(t*m.speed+m.phase)*7,z=m.z+Math.cos(t*m.speed*.8+m.phase)*4;
      if(Math.hypot(x-actor.x,z-actor.z)>240+actor.height*3)continue;
      deform(m,x,m.y,z,m.s*1.6,true);
      for(const p of m.puffs){
        rootPose.position.set(x+p.x*m.s+(m.ox||0),m.y+p.y*m.s+(m.oy||0),z+p.z*m.s+(m.oz||0));rootPose.rotation.set(0,.2,0);rootPose.scale.set(m.s*p.scale,m.s*.19*p.scale,m.s*.54*p.scale);rootPose.updateMatrix();this.mist.setMatrixAt(mistCount++,rootPose.matrix);
      }
    }
    this.mist.count=mistCount;this.mist.instanceMatrix.needsUpdate=true;
  }
  dispose(){for(const mesh of [this.mesh,this.mist]){this.scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();mesh.dispose();}}
}
