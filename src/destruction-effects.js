import * as THREE from 'three';
import {heightAt,random,clamp} from './terrain.js';
import {paintedMaterial} from './environment-style.js';
import {impactProfile} from './impact-profile.js';

const TAU=Math.PI*2,pose=new THREE.Object3D(),tint=new THREE.Color();
const dustLimit={high:360,balanced:220,low:112};
const rubbleCapacity={block:1250,chip:1800,wood:1200};
const qualityBudget={high:{block:1250,chip:1800,wood:1200},balanced:{block:900,chip:1100,wood:800},low:{block:450,chip:540,wood:400}};
function hashName(s){
  let n=2166136261;
  for(let i=0;i<String(s).length;i++)n=Math.imul(n^String(s).charCodeAt(i),16777619);
  return n>>>0;
}

// Persistent wreck geometry is regenerated from the authoritative destroyed
// ID list. Pieces are local visual scenery, never additional collisions,
// physics bodies or session state, so a late joining player sees the same ruins.
export function ruinPieces(obj,type,seed=7){
  const rng=random(hashName(obj.id)^seed*391),pieces=[];
  const yaw=-(obj.angle||0),cs=Math.cos(yaw),sn=Math.sin(yaw);
  function add(shape,localX,localZ,yOffset,sx,sy,sz,color,rx=0,ry=0,rz=0){
    pieces.push({shape,x:obj.x+localX*cs+localZ*sn,z:obj.z-localX*sn+localZ*cs,yOffset,sx,sy,sz,color,rx,ry:yaw+ry,rz});
  }
  if(type==='tree'){
    const size=obj.size||9,r=Math.max(.15,size*.052),h=.42+size*.055,
      direction=rng()*TAU,logLength=size*(.44+rng()*.18);
    add('wood',0,0,h*.5,r,h,r,0x897363);
    add('wood',0,0,h+.015,r*.93,.06,r*.93,0xdfcaa0);
    for(let i=0;i<3;i++){
      const a=direction+i*1.7;
      add('chip',Math.cos(a)*r*1.35,Math.sin(a)*r*1.35,.12,r*.55,.20+rng()*.1,r*.46,0x8d7456,.2,rng()*TAU,.12);
    }
    // A grounded snapped log survives after the temporary falling canopy
    // and simulated debris have been culled.
    const lx=Math.sin(direction)*(logLength*.5+r*2),lz=Math.cos(direction)*(logLength*.5+r*2);
    add('wood',lx,lz,r*.76,r*.7,logLength,r*.7,0x9a816a,Math.PI*.5,direction,0);
    return pieces;
  }
  const w=obj.w,d=obj.d,h=obj.h,wall=[0xc6b6a0,0xabaaa4,0xd2ccbd][hashName(obj.id)%3],
    roof=[0x975b51,0x567188,0x786d88][hashName(obj.id)%3];
  // Broken foundation, irregular surviving corners and dislodged roof tiles.
  add('block',0,0,.19,w*.96,.38,d*.96,0x8a8178,0,0,0);
  for(let i=0;i<4;i++){
    const along=i%2===0,side=i<2?1:-1,len=(along?w:d)*(.38+rng()*.28),height=h*(.11+rng()*.27),
      px=along?(rng()-.5)*(w-len):side*w*.41,pz=along?side*d*.41:(rng()-.5)*(d-len);
    add('block',px,pz,.24+height*.5,along?len:.29,height,along?.28:len,wall,0,(rng()-.5)*.14,(rng()-.5)*.12);
    add('chip',px+(rng()-.5)*.5,pz+(rng()-.5)*.5,.16,.34+rng()*.23,.23+rng()*.37,.36+rng()*.37,0x716e70,rng()*.7,rng()*TAU,rng()*.6);
  }
  for(let i=0;i<7;i++){
    const a=rng()*TAU,r=(.14+rng()*.57)*Math.max(w,d),sx=.34+rng()*w*.23,sz=.3+rng()*d*.22,sy=.23+rng()*.8;
    add('chip',Math.cos(a)*r,Math.sin(a)*r,.17+sy*.42,sx,sy,sz,i%3===0?roof:wall,rng()*.7,rng()*TAU,rng()*.8);
  }
  add('block',w*.15,-d*.16,.42,w*.34,.22,d*.38,roof,.22+rng()*.15,rng()*.8,.18);
  return pieces;
}

export class PersistentRuins{
  constructor(scene,world){
    this.scene=scene;this.world=world;this.records=new Map();this.quality='high';this.dirty=true;this.clock=0;this.center=null;
    const material=paintedMaterial({color:'#ffffff'}),geometries={
      block:new THREE.BoxGeometry(1,1,1),chip:new THREE.DodecahedronGeometry(.58,0),wood:new THREE.CylinderGeometry(1,.87,1,9)};
    this.meshes={};
    this.material=material;
    for(const [name,geo] of Object.entries(geometries)){
      const mesh=new THREE.InstancedMesh(geo,material,rubbleCapacity[name]);
      mesh.count=0;mesh.frustumCulled=false;mesh.receiveShadow=true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0,new THREE.Color('#ffffff'));
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);this.meshes[name]=mesh;
    }
  }
  mark(obj,type){
    if(!obj||this.records.has(obj.id))return false;
    this.records.set(obj.id,{x:obj.x,z:obj.z,pieces:ruinPieces(obj,type,this.world.seed||7)});
    this.dirty=true;return true;
  }
  setQuality(q){this.quality=q;this.dirty=true;}
  invalidateTerrain(){this.dirty=true;}
  update(actor,dt){
    this.clock+=dt;
    const moved=!this.center||Math.hypot(actor.x-this.center.x,actor.z-this.center.z)>15||Math.abs(actor.height-this.center.height)>8;
    if(!this.dirty&&!moved)return;
    if(this.center&&this.clock<.24)return;
    this.clock=0;this.dirty=false;this.center={x:actor.x,z:actor.z,height:actor.height};
    const range=(this.quality==='low'?185:this.quality==='balanced'?295:440)+Math.min(330,actor.height*3);
    const visible=[];
    for(const [id,record] of this.records){
      const distance=Math.hypot(record.x-actor.x,record.z-actor.z);
      if(distance<=range)visible.push({id,record,distance});
    }
    visible.sort((a,b)=>a.distance-b.distance||a.id.localeCompare(b.id));
    const budget=qualityBudget[this.quality]||qualityBudget.high,counts={block:0,chip:0,wood:0};
    for(const {record} of visible)for(const p of record.pieces){
      const n=counts[p.shape],mesh=this.meshes[p.shape];
      if(n>=budget[p.shape])continue;
      pose.position.set(p.x,heightAt(this.world,p.x,p.z)+p.yOffset,p.z);
      pose.rotation.set(p.rx,p.ry,p.rz);pose.scale.set(p.sx,p.sy,p.sz);pose.updateMatrix();
      mesh.setMatrixAt(n,pose.matrix);mesh.setColorAt(n,tint.set(p.color));counts[p.shape]++;
    }
    for(const [shape,mesh] of Object.entries(this.meshes)){
      mesh.count=counts[shape];mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;
    }
  }
  dispose(){
    for(const mesh of Object.values(this.meshes)){this.scene.remove(mesh);mesh.geometry.dispose();mesh.dispose();}
    this.material.dispose();this.records.clear();
  }
}

// A single billboard batch, capped on every device. Soft scalloped procedural
// silhouettes suggest hand-drawn billowing white dust instead of opaque balls.
export class ImpactDust{
  constructor(scene){
    this.scene=scene;this.quality='high';this.puffs=[];this.max=dustLimit.high;
    const base=new THREE.PlaneGeometry(1,1),geometry=new THREE.InstancedBufferGeometry().copy(base);base.dispose();
    this.centers=new Float32Array(this.max*3);this.sizes=new Float32Array(this.max);
    this.alpha=new Float32Array(this.max);this.seeds=new Float32Array(this.max);
    for(const [name,array,size] of [['iCenter',this.centers,3],['iDiameter',this.sizes,1],['iOpacity',this.alpha,1],['iSeed',this.seeds,1]]){
      geometry.setAttribute(name,new THREE.InstancedBufferAttribute(array,size).setUsage(THREE.DynamicDrawUsage));
    }
    geometry.instanceCount=0;
    const material=new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,depthTest:true,
      vertexShader:'attribute vec3 iCenter; attribute float iDiameter; attribute float iOpacity; attribute float iSeed; varying vec2 vUV; varying float vA; varying float vSeed; varying float vDistance; void main(){vec4 center=modelViewMatrix*vec4(iCenter,1.0);center.xy+=position.xy*iDiameter;vUV=uv;vA=iOpacity;vSeed=iSeed;vDistance=-center.z;gl_Position=projectionMatrix*center;}',
      fragmentShader:'varying vec2 vUV; varying float vA; varying float vSeed; varying float vDistance; void main(){vec2 p=vUV*2.0-1.0;float ang=atan(p.y,p.x);float boundary=.76+.07*sin(ang*5.0+vSeed)+.05*sin(ang*9.0-vSeed*.75);float r=length(p);float edge=1.0-smoothstep(boundary-.25,boundary,r);float middle=1.0-smoothstep(.1,.7,r);float upper=clamp(.42+vUV.y*.65+.07*sin(vSeed+p.x*7.0),0.0,1.0);vec3 color=mix(vec3(.63,.65,.67),vec3(.99,.99,.97),upper);float fade=exp(-pow(max(0.0,vDistance)*.0013,2.0));float opacity=edge*(.60+.30*middle)*vA*fade;if(opacity<.012)discard;gl_FragColor=vec4(color,opacity);}'
    });
    this.mesh=new THREE.Mesh(geometry,material);this.mesh.frustumCulled=false;this.mesh.renderOrder=6;
    scene.add(this.mesh);
  }
  setQuality(q){
    this.quality=q;const limit=dustLimit[q]||dustLimit.high;
    if(this.puffs.length>limit)this.puffs=this.puffs.slice(-limit);
  }
  spawn({x,z,y,spread,diameter,count,speed,life,seed,opacity=.87,burst=false}){
    const rng=random(seed),limit=dustLimit[this.quality]||dustLimit.high;
    const requestedCount=Math.max(1,Math.min(limit,Math.round(count*(this.quality==='low'?.62:this.quality==='balanced'?.85:1))));
    // Retain the most recent impacts; any older offscreen smoke fades
    // naturally or is evicted only when the strict quality cap is reached.
    for(let i=0;i<requestedCount;i++){
      const a=rng()*TAU,r=spread*(burst?(.55+rng()*.45):Math.sqrt(rng())),
        size=diameter*(.54+rng()*.66),v=speed*(.35+rng()*.72);
      this.puffs.push({x:x+Math.cos(a)*r,z:z+Math.sin(a)*r,y:y+size*(.16+rng()*.23),
        vx:Math.cos(a)*v,vz:Math.sin(a)*v,vy:v*(.22+rng()*.60),diameter:size,
        opacity:opacity*(.63+rng()*.35),phase:rng()*TAU,life:life*(.68+rng()*.55),age:0});
    }
    if(this.puffs.length>limit)this.puffs.splice(0,this.puffs.length-limit);
  }
  emitImpact(event,y){
    const p=impactProfile(event),kind=event.kind;
    if(!p.destructive||kind==='collision'||(kind==='step'&&p.height<8))return;
    const h=p.height,heavy=['landing','stomp','fall','rock'].includes(kind),intensity=p.spread;
    if(h<5&&!heavy)return;
    const spread=Math.max(.35,h*(heavy?.23:.12)*intensity),
      diameter=Math.max(.6,h*(heavy?.15:.092)*intensity),
      count=clamp(h*(heavy?.62:.25)*intensity,heavy?7:4,heavy?63:20);
    this.spawn({x:event.x,z:event.z,y,spread,diameter,count,
      speed:Math.max(.6,Math.sqrt(h)*(heavy?1.56:.86)*intensity),
      life:heavy?clamp(2.5+h*.038,2.4,6.0):clamp(2.0+h*.018,2.0,3.6),
      seed:(event.id||1)*977+67,opacity:heavy?.91:.81,burst:heavy});
  }
  emitCollapse(obj,event,y,type){
    const size=type==='tree'?Math.max(2,(obj.size||9)*.4):Math.max(obj.w,obj.d),
      h=impactProfile(event).height;
    this.spawn({x:obj.x,z:obj.z,y,spread:size*.48,diameter:Math.max(1.1,size*.85),
      count:type==='tree'?5:Math.min(15,9+h*.073),speed:Math.max(.8,Math.sqrt(size)*1.12),
      life:type==='tree'?3.0:clamp(3.5+h*.025,3.6,5.7),
      seed:hashName(obj.id)^(event.id||1)*59,opacity:type==='tree'?.66:.94});
  }
  update(dt,actor,camera){
    const range=(this.quality==='low'?160:this.quality==='balanced'?265:390)+Math.min(220,actor.height*3);
    const damping=Math.exp(-dt*.9);let count=0;
    this.puffs=this.puffs.filter(p=>{
      p.age+=dt;
      if(p.age>=p.life)return false;
      p.x+=p.vx*dt;p.z+=p.vz*dt;p.y+=p.vy*dt;p.vx*=damping;p.vz*=damping;p.vy*=Math.exp(-dt*.55);
      if(Math.hypot(p.x-actor.x,p.z-actor.z)>range)return true;
      const progress=p.age/p.life;
      this.centers[count*3]=p.x;this.centers[count*3+1]=p.y;this.centers[count*3+2]=p.z;
      this.sizes[count]=p.diameter*(.45+progress*1.5+Math.sin(progress*Math.PI)*.38);
      this.alpha[count]=p.opacity*Math.min(1,.25+p.age/.16)*Math.pow(1-progress,.75);
      this.seeds[count]=p.phase;count++;
      return true;
    });
    this.mesh.geometry.instanceCount=count;
    for(const key of ['iCenter','iDiameter','iOpacity','iSeed'])this.mesh.geometry.attributes[key].needsUpdate=true;
  }
  dispose(){this.scene.remove(this.mesh);this.mesh.geometry.dispose();this.mesh.material.dispose();this.puffs.length=0;}
}
