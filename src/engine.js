import {cameraFraming,terrainCameraClearance,buildingCameraClearance} from './camera-framing.js';
import {syncReaction} from './reactions.js';
import * as THREE from 'three';
let RAPIER;
import {SIZE,HALF,GRID,heightAt,materialAt,mapPixels,deformTerrain,clamp,random,indexAt} from './terrain.js';
import {TITAN_FORMS,titanVariantFor} from './titan-form-appearance.js';
import {createCharacter} from './character.js';
import {WorldAudio} from './audio.js';
import {createRagdoll} from './ragdoll.js';
import {syncPunch} from './punch.js';
import {GRAPPLE_STATE,ROCK_STATE} from './techniques.js';
import {rockCarryPoint,stepRockFlight,throwable,nearbyRock} from './rocks.js';
import {locksFacing} from './dynamics.js';
import {paintedMaterial,illustratedTerrainPixels,gabledRoof,createHomeDetails,AdaptiveResolution} from './environment-style.js';
import {IslandWildlife,IllustratedClouds} from './wildlife.js';
import {PersistentRuins,ImpactDust} from './destruction-effects.js';
import {contactDustStyle,impactProfile} from './impact-profile.js';
import {LandmarkViews} from './landmark-views.js';
import {TideSigilViews} from './tide-sigil-views.js';
import {environmentSources,TemporalResponse,gustAt,impactAirBurst} from './environment-response.js';
import {WATER_VERTEX,WATER_FRAGMENT} from './water-visual.js';
import {AirDebris} from './air-debris.js';

const UP=new THREE.Vector3(0,1,0),dummy=new THREE.Object3D(),vec=new THREE.Vector3();
const COMBAT_STATE=[...GRAPPLE_STATE,...ROCK_STATE];
const TAU=Math.PI*2;
export class Engine {
  constructor(canvas,world){
    this.canvas=canvas;this.world=world;this.models=new Map();this.actor=null;this.time=0;this.shake=0;this.shakeEnabled=true;this.intro=true;this.paused=false;this.cameraYaw=0;this.pitch=.36;this.zoom=1;this.ripples=[];this.rings=[];this.ringPool=[];this.decals=[];this.rigid=[];this.fallen=new Set();this.pendingPhysics=false;this.physicsClock=0;this.audio=new WorldAudio();
    this.renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});this.quality='high';this.adaptive=new AdaptiveResolution(this.renderer,'high');this.renderer.outputColorSpace=THREE.SRGBColorSpace;this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.07;this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#b8d9e9');this.scene.fog=new THREE.FogExp2('#b8d9e9',.00130);
    this.camera=new THREE.PerspectiveCamera(48,window.innerWidth/window.innerHeight,.1,6500);this.camera.position.set(100,85,150);this.cameraTarget=new THREE.Vector3();this.cameraReady=false;
    this.scene.add(new THREE.HemisphereLight('#ebf6fe','#8a9d70',1.9));
    this.sun=new THREE.DirectionalLight('#fff2ce',2.65);this.sun.position.set(-120,220,100);this.sun.castShadow=true;this.sun.shadow.mapSize.set(2048,2048);this.sun.shadow.camera.near=1;this.sun.shadow.camera.far=900;this.sun.shadow.normalBias=.035;this.sun.shadow.bias=-.0002;this.sun.shadow.radius=3;this.scene.add(this.sun,this.sun.target);
    this.environmentField=new TemporalResponse();this.gustUniforms={uGust:{value:Array.from({length:4},()=>new THREE.Vector4())},uGustDir:{value:Array.from({length:4},()=>new THREE.Vector4())}};this.airDebris=new AirDebris(this.scene,this.world);this.lastWaterSplash=new Map();this.nextWaterRipple=0;this.impactGusts=[];
    this.buildTerrain();this.buildWater();this.buildTrees();this.buildBuildings();this.buildRocks();this.buildGrass();this.cloudLayer=new IllustratedClouds(this.scene,this.world);this.wildlife=new IslandWildlife(this.world,this.scene);this.ruins=new PersistentRuins(this.scene,this.world);this.impactDust=new ImpactDust(this.scene);this.buildParticles();this.labelOcclusions=[];this.labelLayoutTime=-1;
    this.demo={id:'demo',name:'',x:world.spawn.x+27,z:world.spawn.z+7,y:heightAt(world,world.spawn.x+27,world.spawn.z+7),yaw:.5,height:48,walkSpeed:0,gait:0,grounded:true,phase:0};
    this.demoModel=createCharacter(0,'yeti',(x,z)=>heightAt(this.world,x,z));this.scene.add(this.demoModel.root);this.demoModel.update(this.demo,0,1);this.currentTarget=new THREE.Vector3(this.demo.x,this.demo.y+28,this.demo.z);
    this.resize=()=>{this.camera.aspect=window.innerWidth/window.innerHeight;this.camera.updateProjectionMatrix();this.adaptive.resize();this.particleMaterial.uniforms.uRatio.value=this.renderer.getPixelRatio();this.labelLayoutTime=-1;};window.addEventListener('resize',this.resize);
  }
  setLandmarks(sites){this.landmarkViews?.dispose();this.landmarkViews=new LandmarkViews(this.scene,this.world,sites);}
  setTideSigils(items,logo){this.tideSigilViews?.dispose();this.tideSigilViews=new TideSigilViews(this.scene,this.world,items,logo);}
  async initPhysics(){const module=await import('@dimforge/rapier3d-compat');RAPIER=module.default;await RAPIER.init();this.physics=new RAPIER.World({x:0,y:-9.81,z:0});this.rebuildCollider();}
  buildTerrain(){
    this.colorData=illustratedTerrainPixels(this.world,1024);this.baseColorData=this.colorData.slice();this.colorTexture=new THREE.DataTexture(this.colorData,1024,1024,THREE.RGBAFormat);this.colorTexture.colorSpace=THREE.SRGBColorSpace;this.colorTexture.magFilter=THREE.LinearFilter;this.colorTexture.minFilter=THREE.LinearMipmapLinearFilter;this.colorTexture.generateMipmaps=true;this.colorTexture.flipY=true;this.colorTexture.needsUpdate=true;
    this.terrainGeo=new THREE.PlaneGeometry(SIZE,SIZE,GRID,GRID);this.terrainGeo.rotateX(-Math.PI/2);
    const p=this.terrainGeo.attributes.position;
    for(let i=0;i<p.count;i++)p.setY(i,heightAt(this.world,p.getX(i),p.getZ(i)));
    this.terrainGeo.computeVertexNormals();
    const mat=paintedMaterial({map:this.colorTexture});
    this.terrain=new THREE.Mesh(this.terrainGeo,mat);this.terrain.receiveShadow=true;this.scene.add(this.terrain);
    // The sea floor supports convincing shallows and broad sandy coastlines.
    const depthData=new Uint8Array(512*512*4);
    for(let j=0;j<512;j++)for(let i=0;i<512;i++){const h=heightAt(this.world,i*4-HALF,j*4-HALF);depthData[(j*512+i)*4]=clamp(Math.round((h+100)/200*255),0,255);depthData[(j*512+i)*4+3]=255;}
    this.depthTexture=new THREE.DataTexture(depthData,512,512,THREE.RGBAFormat);this.depthTexture.magFilter=THREE.LinearFilter;this.depthTexture.minFilter=THREE.LinearFilter;this.depthTexture.needsUpdate=true;
  }
  buildWater(){
    this.waterUniforms={uTime:{value:0},uDepth:{value:this.depthTexture},uRipples:{value:Array.from({length:24},()=>new THREE.Vector4(1e5,1e5,-100,0))},uWake:{value:Array.from({length:4},()=>new THREE.Vector4())},uWakeDir:{value:Array.from({length:4},()=>new THREE.Vector4())},uPatch:{value:new THREE.Vector4(0,0,0,0)},uPatchMask:{value:1}};
    const shader=uniforms=>new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,vertexShader:WATER_VERTEX,fragmentShader:WATER_FRAGMENT});
    this.waterGeometry=new THREE.PlaneGeometry(9000,9000,150,150);
    this.lowWaterGeometry=new THREE.PlaneGeometry(9000,9000,64,64);
    this.water=new THREE.Mesh(this.waterGeometry,shader(this.waterUniforms));this.water.rotation.x=-Math.PI/2;this.water.position.y=.45;this.scene.add(this.water);
    this.waterPatchHigh=new THREE.PlaneGeometry(1,1,64,64);this.waterPatchLow=new THREE.PlaneGeometry(1,1,40,40);
    this.waterPatch=new THREE.Mesh(this.waterPatchHigh,shader({...this.waterUniforms,uPatchMask:{value:0}}));this.waterPatch.rotation.x=-Math.PI/2;this.waterPatch.position.y=.45;this.waterPatch.visible=false;this.waterPatch.frustumCulled=false;this.scene.add(this.waterPatch);
  }
  windMaterial(color){
    const m=paintedMaterial({color});m.onBeforeCompile=shader=>{shader.uniforms.uWind={value:0};Object.assign(shader.uniforms,this.gustUniforms);shader.vertexShader='uniform float uWind; uniform vec4 uGust[4],uGustDir[4];\n'+shader.vertexShader;shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    #ifdef USE_INSTANCING
    vec3 base=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz;float sway=sin(uWind*.7+base.x*.06+base.z*.03)*.025;float localHeight=max(0.,position.y+.5);transformed.x+=sway*localHeight*localHeight;
    vec2 deflect=vec2(0.);
    for(int i=0;i<4;i++){vec4 g=uGust[i],dir=uGustDir[i];if(g.w<.002||dir.z<.1)continue;
      vec2 diff=base.xz-g.xy;float d=length(diff),rad=dir.z,behind=-dot(diff,dir.xy),side=abs(diff.x*dir.y-diff.y*dir.x);
      float near=max(0.,1.-d/rad),wake=behind>0.?max(0.,1.-behind/(rad*1.7))*max(0.,1.-side/(rad*.55))*.55:0.;
      deflect+=(normalize(diff+vec2(.01))*.55+dir.xy*.8)*max(near,wake)*g.w;
    }
    transformed.xz+=clamp(deflect,vec2(-.32),vec2(.32))*localHeight*localHeight;
    #endif`);m.userData.shader=shader;};m.customProgramCacheKey=()=> 'titan-directional-gust-v1';return m;
  }
  updateEnvironment(dt,observer){
    const actors=this.paused?[]:this.intro?[observer]:[observer,...[...this.models.values()].map(m=>m.state).filter(a=>a.id!==observer.id)];
    const f=this.environmentField.update(environmentSources(actors,observer),dt);
    for(const g of this.impactGusts){g.age+=dt;g.strength=g.startStrength*Math.exp(-g.age*2.2);}
    this.impactGusts=this.impactGusts.filter(g=>g.age<1.8&&g.strength>.012);
    f.gusts=[...this.impactGusts,...f.gusts].sort((a,b)=>b.strength-a.strength).slice(0,4);this.environmentState=f;
    this.waterUniforms.uTime.value=this.time;
    for(let i=0;i<4;i++){
      const g=f.gusts[i],w=f.wakes[i];
      this.gustUniforms.uGust.value[i].set(g?.x||0,g?.z||0,g?.height||0,g?.strength||0);
      this.gustUniforms.uGustDir.value[i].set(g?.dx||0,g?.dz||0,g?.radius||0,g?.vy||0);
      this.waterUniforms.uWake.value[i].set(w?.x||0,w?.z||0,w?.radius||0,w?.amplitude||0);
      this.waterUniforms.uWakeDir.value[i].set(w?.dx||0,w?.dz||0,w?.submerged||0,w?.strength||0);
    }
    const span=clamp(observer.height*4.4,100,440),cx=Math.round(observer.x/12)*12,cz=Math.round(observer.z/12)*12;
    const active=!!f.wakes.length||this.waterUniforms.uRipples.value.some(r=>this.time-r.z<7&&this.time>=r.z&&Math.hypot(observer.x-r.x,observer.z-r.y)<span*.65);
    this.waterPatch.visible=active;this.waterPatch.position.set(cx,.45,cz);this.waterPatch.scale.set(span,span,1);this.waterUniforms.uPatch.value.set(cx,cz,span*.5,active?1:0);
    for(const mat of [this.trunkMat,this.leafMat,this.leafLight,this.grassMat])if(mat.userData.shader)mat.userData.shader.uniforms.uWind.value=this.time;
    this.airDebris.update(dt,observer,f.gusts);return f;
  }
  burstAir(event,near){
    if(!near)return;const g=impactAirBurst(event,event.visualOnly?.45:heightAt(this.world,event.x,event.z));if(!g)return;
    this.impactGusts.push({...g,age:0,startStrength:g.strength});if(this.impactGusts.length>4)this.impactGusts.shift();
  }
  waterSplash(event,near){
    const h=event.height,kind=event.kind,speed=event.waterSpeed||Math.max(1,(event.force||0)/(75*Math.pow(Math.max(1.8,h)/1.8,3))),power=clamp(speed/10,.22,2.4);
    const scale=h*(kind==='water-exit'?.5:kind==='step'||kind==='water-stroke'?.65:1)*Math.sqrt(power);
    this.waterUniforms.uRipples.value[this.nextWaterRipple++%24].set(event.x,event.z,this.time,Math.max(1,Math.min(90,scale)));
    if(!near)return;
    const n=Math.floor(clamp(scale*.65+5,5,this.quality==='low'?28:this.quality==='balanced'?48:76)),rng=random(event.id||Math.floor(this.time*100)),radius=Math.max(.3,h*.075)*Math.sqrt(power);
    for(let k=0;k<n;k++){
      const i=this.nextParticle++%this.particleCount,o=i*3,a=rng()*TAU,r=radius*(.35+rng()*.65),velocity=Math.sqrt(h)*power*(.48+rng()*.55);
      this.particlePos[o]=event.x+Math.cos(a)*r;this.particlePos[o+1]=.53;this.particlePos[o+2]=event.z+Math.sin(a)*r;
      this.particleVelocity[o]=Math.cos(a)*velocity;this.particleVelocity[o+1]=velocity*(.48+rng()*.55);this.particleVelocity[o+2]=Math.sin(a)*velocity;
      this.particleAge[i]=0;this.particleLife[i]=.65+Math.sqrt(h)*.07;this.particleSize[i]=Math.max(.13,h*.018)*(1+rng()*.8);this.particleColor[o]=.78;this.particleColor[o+1]=.94;this.particleColor[o+2]=1;
    }
    this.lastWaterSplash.set(event.actor,this.time);if(this.lastWaterSplash.size>64)this.lastWaterSplash.delete(this.lastWaterSplash.keys().next().value);
  }
  buildTrees(){
    const cells=new Map();
    this.treeLookup=new Map();
    for(const tree of this.world.trees){
      const key=`${Math.floor(tree.x/192)},${Math.floor(tree.z/192)}`;
      let cell=cells.get(key);
      if(!cell){cell=[];cells.set(key,cell);}
      cell.push(tree);
      this.treeLookup.set(tree.id,{tree,instances:[]});
    }
    this.trunkMat=this.windMaterial('#827061');this.leafMat=this.windMaterial('#4e8164');this.leafLight=this.windMaterial('#83a86a');
    const trunkGeometry=new THREE.CylinderGeometry(.04,.07,1,6),coneGeometry=new THREE.ConeGeometry(1,2,7);
    this.highLeafGeometry=new THREE.IcosahedronGeometry(1,1);
    this.lowLeafGeometry=new THREE.IcosahedronGeometry(1,0);
    this.treeCrowns=[];
    const addBatch=(trees,geometry,material,offset,scale)=>{
      if(!trees.length)return null;
      const mesh=new THREE.InstancedMesh(geometry,material,trees.length);
      mesh.castShadow=mesh.receiveShadow=true;
      for(const [index,tree] of trees.entries()){
        const s=tree.size;
        dummy.rotation.set(0,tree.kind*.7,0);
        dummy.position.set(tree.x+s*offset[0],tree.y+s*offset[1],tree.z+s*offset[2]);
        dummy.scale.set(s*scale[0],s*scale[1],s*scale[2]);
        dummy.updateMatrix();
        mesh.setMatrixAt(index,dummy.matrix);
        this.treeLookup.get(tree.id).instances.push({mesh,index});
      }
      mesh.computeBoundingSphere();
      mesh.boundingSphere.radius+=4;
      mesh.instanceMatrix.needsUpdate=true;
      this.scene.add(mesh);
      return mesh;
    };
    for(const trees of cells.values()){
      const broad=trees.filter(tree=>tree.kind!==0),conifers=trees.filter(tree=>tree.kind===0);
      addBatch(trees,trunkGeometry,this.trunkMat,[0,.4,0],[1,.8,1]);
      const crowns=addBatch(broad,this.highLeafGeometry,this.leafMat,[0,.72,0],[.31,.28,.3]);
      if(crowns)this.treeCrowns.push(crowns);
      addBatch(broad,this.lowLeafGeometry,this.leafLight,[.14,.88,.04],[.23,.19,.23]);
      addBatch(conifers,coneGeometry,this.leafMat,[0,.69,0],[.26,.37,.26]);
    }
  }
  hideTree({tree,instances}){
    dummy.position.set(tree.x,tree.y,tree.z);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    for(const {mesh,index} of instances){mesh.setMatrixAt(index,dummy.matrix);mesh.instanceMatrix.needsUpdate=true;}
  }
  buildBuildings(){
    this.buildingGroups=new Map();this.buildingDetails=[];this.buildingDamageMarks=new Map();this.wallMaterials=['#dbcfb6','#e6decb','#b9c9be','#c9b7a2'].map(color=>paintedMaterial({color}));this.roofMaterials=['#ad6855','#516d86','#7b6a88'].map(color=>paintedMaterial({color}));this.woodMat=paintedMaterial({color:'#63727c'});
    for(let i=0;i<this.world.buildings.length;i++) {
      const b=this.world.buildings[i],g=new THREE.Group();g.position.set(b.x,b.y,b.z);g.rotation.y=-b.angle;
      const wall=new THREE.Mesh(new THREE.BoxGeometry(b.w,b.h,b.d),this.wallMaterials[i%4]);wall.position.y=b.h*.5;wall.castShadow=wall.receiveShadow=true;g.add(wall);
      const roof=new THREE.Mesh(gabledRoof(b.w,b.d,b.h*.31),this.roofMaterials[i%3]);roof.position.y=b.h;roof.castShadow=roof.receiveShadow=true;g.add(roof);
      const detail=createHomeDetails(b,wall,roof);g.add(detail.facade,detail.outline);this.buildingDetails.push({b,g,...detail});
      const chimney=new THREE.Mesh(new THREE.BoxGeometry(.5,b.h*.35,.6),this.wallMaterials[(i+1)%4]);chimney.position.set(b.w*.25,b.h*1.13,-b.d*.2);chimney.castShadow=true;g.add(chimney);
      if(b.kind==='tower'){const tower=new THREE.Mesh(new THREE.CylinderGeometry(b.w*.36,b.w*.48,b.h*.8,9),this.wallMaterials[i%4]);tower.position.y=b.h*1.05;tower.castShadow=true;g.add(tower);}
      this.scene.add(g);this.buildingGroups.set(b.id,g);
    }
    // Footpaths and a central fountain make the human-scale settlements legible.
    const roadMat=paintedMaterial({color:'#ccb794',polygonOffset:true,polygonOffsetFactor:-2});
    const fountainMat=paintedMaterial({color:'#6abcc8'});
    for(const v of this.world.villages) {
      const plaza=new THREE.Mesh(new THREE.CircleGeometry(12,32),roadMat);plaza.rotation.x=-Math.PI/2;plaza.position.set(v.x,v.y+.055,v.z);plaza.receiveShadow=true;this.scene.add(plaza);
      const rim=new THREE.Mesh(new THREE.TorusGeometry(1.3,.25,7,16),this.wallMaterials[1]);rim.rotation.x=Math.PI/2;rim.position.set(v.x,v.y+.45,v.z);rim.castShadow=true;this.scene.add(rim);const pool=new THREE.Mesh(new THREE.CircleGeometry(1.08,24),fountainMat);pool.rotation.x=-Math.PI/2;pool.position.set(v.x,v.y+.47,v.z);this.scene.add(pool);
      for(const b of this.world.buildings.filter(b=>Math.hypot(b.x-v.x,b.z-v.z)<65)) {
        const d=Math.hypot(b.x-v.x,b.z-v.z),steps=Math.ceil(d/4),points=[];
        for(let i=0;i<=steps;i++){const t=i/steps,x=v.x+(b.x-v.x)*t,z=v.z+(b.z-v.z)*t;points.push(new THREE.Vector3(x,heightAt(this.world,x,z)+.06,z));}
        const geo=new THREE.BufferGeometry(),pos=[];const perp=new THREE.Vector3(-(b.z-v.z)/d,0,(b.x-v.x)/d);
        for(let i=0;i<points.length-1;i++){const a=points[i],c=points[i+1];for(const [p,s] of [[a,-1],[a,1],[c,-1],[c,-1],[a,1],[c,1]])pos.push(p.x+perp.x*s,p.y,p.z+perp.z*s);}
        geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.computeVertexNormals();const mesh=new THREE.Mesh(geo,roadMat);mesh.receiveShadow=true;this.scene.add(mesh);
      }
    }
  }
  buildRocks(){
    this.rockMeshes=new Map();this.rockViews=new Map();this.rockSources=new Map();
    this.rockMarker=new THREE.Mesh(new THREE.RingGeometry(.85,1,32),new THREE.MeshBasicMaterial({color:'#fbd28b',side:THREE.DoubleSide,transparent:true,opacity:.8,depthWrite:false}));
    this.rockMarker.rotation.x=-Math.PI/2;this.rockMarker.visible=false;this.scene.add(this.rockMarker);
    this.rockAim=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]),new THREE.LineBasicMaterial({color:'#fbd28b',transparent:true,opacity:.85}));
    this.rockAim.visible=false;this.scene.add(this.rockAim);
    const mat=paintedMaterial({color:'#a39b91'});
    const basalt=paintedMaterial({color:'#5f6c81'});
    const geo=new THREE.IcosahedronGeometry(1,0);
    for(const r of this.world.rocks){
      const mesh=new THREE.Mesh(geo,throwable(r)?basalt:mat);
      mesh.position.set(r.x,r.y+r.size*.45,r.z);mesh.scale.set(r.size,r.size*.7,r.size*.83);mesh.rotation.set(r.kind*.3,r.kind,0);
      mesh.castShadow=mesh.receiveShadow=true;this.scene.add(mesh);this.rockMeshes.set(r.id,mesh);this.rockSources.set(r.id,r);
    }
  }
  loadRockViews(states){
    for(const id of this.rockViews.keys())this.applyRockView({id,action:'return'});
    for(const state of states)this.applyRockView(state);
  }
  applyRockView(state){
    const mesh=this.rockMeshes.get(state.id);
    if(!mesh)return;
    if(state.action==='return'){
      const source=this.rockSources.get(state.id);
      mesh.visible=true;
      mesh.position.set(source.x,heightAt(this.world,source.x,source.z)+source.size*.45,source.z);
      mesh.rotation.set(source.kind*.3,source.kind,0);
      this.rockViews.delete(state.id);
      return;
    }
    this.rockViews.set(state.id,{...state});
    mesh.visible=state.action==='throw';
    if(mesh.visible)mesh.position.set(state.x,state.y,state.z);
  }
  updateRocks(dt){
    const local=this.models.get(this.localId)?.state;
    const usable=local&&!local.dead&&local.grounded&&!this.intro&&!this.paused;
    const source=usable&&!local.rockId?nearbyRock(this.world,local,this.rockViews):null;
    this.rockMarker.visible=!!source;
    if(source){this.rockMarker.position.set(source.x,heightAt(this.world,source.x,source.z)+.10,source.z);this.rockMarker.scale.setScalar(Math.max(.65,source.size*1.25));}
    this.rockAim.visible=!!(usable&&local.rockId);
    if(this.rockAim.visible){
      const a=this.rockAim.geometry.attributes.position,r=local.height*.48;
      a.setXYZ(0,local.x+Math.sin(local.yaw)*r,local.y+local.height*.16,local.z+Math.cos(local.yaw)*r);
      a.setXYZ(1,local.x+Math.sin(local.yaw)*(r+local.height*.85),local.y+local.height*.16,local.z+Math.cos(local.yaw)*(r+local.height*.85));
      a.needsUpdate=true;this.rockAim.frustumCulled=false;
    }
    for(const [id,state] of this.rockViews){
      if(state.action==='break')continue;
      const mesh=this.rockMeshes.get(id);
      if(state.action==='hold'){
        const holder=this.models.get(state.owner)?.state;
        mesh.visible=!!holder&&!holder.dead&&!this.intro;
        if(mesh.visible){const {x,y,z}=rockCarryPoint(holder,state.size);const source=this.rockSources.get(id);const f=THREE.MathUtils.smoothstep(1-(holder.rockLift||0)/.40,0,1);mesh.position.set(THREE.MathUtils.lerp(state.x??source.x,x,f),THREE.MathUtils.lerp(state.y??source.y+source.size*.45,y,f),THREE.MathUtils.lerp(state.z??source.z,z,f));mesh.rotation.y=holder.yaw;}
      }else{
        Object.assign(state,stepRockFlight(state,dt));
        mesh.position.set(state.x,state.y,state.z);
        mesh.rotation.x+=dt*6;mesh.rotation.z+=dt*2;
      }
    }
  }
  buildGrass(){
    const rng=random(29),positions=[];
    for(let i=0;i<42000;i++){const x=rng()*SIZE-HALF,z=rng()*SIZE-HALF,m=materialAt(this.world,x,z);if(m>=6&&m<=8)positions.push({x,z,y:heightAt(this.world,x,z),s:.5+rng()*.65,a:rng()*TAU});}
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute([-.25,0,0,0,.85,0,.25,0,0,0,0,-.25,0,.7,0,0,0,.25],3));geo.computeVertexNormals();
    this.grassMat=this.windMaterial('#7b914e');this.grassMat.side=THREE.DoubleSide;this.grass=new THREE.InstancedMesh(geo,this.grassMat,positions.length);
    for(let i=0;i<positions.length;i++){const p=positions[i];dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(0,p.a,0);dummy.scale.setScalar(p.s);dummy.updateMatrix();this.grass.setMatrixAt(i,dummy.matrix);}this.grass.receiveShadow=true;this.scene.add(this.grass);
  }
  buildParticles(){
    this.particleCount=2800;this.nextParticle=0;this.particlePos=new Float32Array(this.particleCount*3);this.particleVelocity=new Float32Array(this.particleCount*3);this.particleAge=new Float32Array(this.particleCount);this.particleLife=new Float32Array(this.particleCount);this.particleSize=new Float32Array(this.particleCount);this.particleColor=new Float32Array(this.particleCount*3);
    this.particlePos.fill(1e5);const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(this.particlePos,3));geo.setAttribute('aSize',new THREE.BufferAttribute(this.particleSize,1));geo.setAttribute('aColor',new THREE.BufferAttribute(this.particleColor,3));geo.setAttribute('aAge',new THREE.BufferAttribute(this.particleAge,1));geo.setAttribute('aLife',new THREE.BufferAttribute(this.particleLife,1));
    this.particleMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uRatio:{value:this.renderer.getPixelRatio()}},vertexShader:`attribute float aSize;attribute vec3 aColor;attribute float aAge;attribute float aLife;uniform float uRatio;varying vec3 vColor;varying float vAlpha;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(aSize*uRatio*660./max(1.,-mv.z),1.5,140.);vColor=aColor;vAlpha=max(0.,1.-aAge/max(.001,aLife));}`,fragmentShader:`varying vec3 vColor;varying float vAlpha;void main(){float d=length(gl_PointCoord-.5);if(d>.5)discard;float a=smoothstep(.5,.08,d)*vAlpha*.62;gl_FragColor=vec4(vColor,a);}`});
    this.particles=new THREE.Points(geo,this.particleMaterial);this.particles.frustumCulled=false;this.scene.add(this.particles);
  }
  addParticles(event,water=false){const h=event.height,rng=random(event.id||Math.floor(this.time*100)),dust=contactDustStyle(event,materialAt(this.world,event.x,event.z)),n=water?Math.floor(clamp(h*(event.kind==='landing'?9:4),8,380)):dust.count,radius=(event.kind==='punch'||event.kind==='guard')?h*.025:water?h*.12:dust.radius,cy=Number.isFinite(event.y)?event.y:water?.5:heightAt(this.world,event.x,event.z);
    for(let k=0;k<n;k++){const i=this.nextParticle++%this.particleCount,o=i*3,a=rng()*TAU,r=radius*rng(),force=Math.sqrt(h)*(event.kind==='step'?.65:1.6);this.particlePos[o]=event.x+Math.cos(a)*r;this.particlePos[o+1]=cy+.15;this.particlePos[o+2]=event.z+Math.sin(a)*r;this.particleVelocity[o]=Math.cos(a)*force*(.4+rng());this.particleVelocity[o+1]=force*(.4+rng());this.particleVelocity[o+2]=Math.sin(a)*force*(.4+rng());this.particleAge[i]=0;this.particleLife[i]=water?1.4+Math.sqrt(h)*.08:2+rng()*3;this.particleSize[i]=water?Math.max(.18,h*.015):dust.size*(1+rng());this.particleColor[o]=water?.7:dust.color[0];this.particleColor[o+1]=water?.85:dust.color[1];this.particleColor[o+2]=water?.87:dust.color[2];}
  }
  footprint(event){
    if(event.height<4||materialAt(this.world,event.x,event.z)<4)return;
    const landing=event.kind!=='step',h=event.height,f=impactProfile(event).terrainSpread;
    const actualFoot=!landing&&event.side!==undefined;
    const rx=actualFoot?Math.max(.10,h*.030):Math.max(.7,h*.06*f),rz=actualFoot?Math.max(.18,h*.077):Math.max(1,h*.145*f);
    const cs=Math.cos(event.yaw),sn=Math.sin(event.yaw),positions=[],indices=[],colors=[],segments=28,rings=5;
    const material=materialAt(this.world,event.x,event.z),shade=material>=12?[.42,.44,.39]:material<6?[.62,.46,.32]:[.43,.40,.26];
    const append=(x,z,r)=>{const wx=event.x+x*cs+z*sn,wz=event.z-x*sn+z*cs;positions.push(wx,heightAt(this.world,wx,wz)+.035,wz);const v=.70+.3*r;colors.push(...shade.map(c=>c*v));};
    append(0,0,0);
    for(let ring=1;ring<=rings;ring++)for(let i=0;i<segments;i++){
      const a=i/segments*TAU,r=ring/rings,z=Math.sin(a)*rz*r;
      const narrow=actualFoot?.82+.18*Math.sin(a):1;
      append(Math.cos(a)*rx*r*narrow,z,r);
      const next=(i+1)%segments;
      if(ring===1)indices.push(0,1+next,1+i);
      else{const A=1+(ring-2)*segments+i,B=1+(ring-1)*segments+i,C=1+(ring-2)*segments+next,D=1+(ring-1)*segments+next;indices.push(A,C,B,B,C,D);}
    }
    const geo=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(positions,3)).setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.setIndex(indices);geo.computeVertexNormals();
    const mat=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:landing?.48:.38,side:THREE.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3});const mesh=new THREE.Mesh(geo,mat);this.scene.add(mesh);this.decals.push(mesh);
    if(h>15&&(landing||(event.contactWeight??1)>.45)){const rng=random(event.id),verts=[];for(let j=0;j<5;j++){let x=event.x,z=event.z,a=rng()*TAU;for(let i=0;i<4;i++){const px=x,pz=z;x+=Math.cos(a)*h*.05;z+=Math.sin(a)*h*.05;a+=(rng()-.5)*.7;verts.push(px,heightAt(this.world,px,pz)+.06,pz,x,heightAt(this.world,x,z)+.06,z);}}const cracks=new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(verts,3)),new THREE.LineBasicMaterial({color:'#434d3a',transparent:true,opacity:.5}));this.scene.add(cracks);this.decals.push(cracks);}
    while(this.decals.length>360){const old=this.decals.shift();this.scene.remove(old);old.geometry.dispose();old.material.dispose();}
  }
  updateTerrain(change){
    if(!change)return;const p=this.terrainGeo.attributes.position,step=SIZE/GRID,r=change.radius+step;
    const minX=clamp(Math.floor((change.x-r+HALF)/step),0,GRID),maxX=clamp(Math.ceil((change.x+r+HALF)/step),0,GRID),minZ=clamp(Math.floor((change.z-r+HALF)/step),0,GRID),maxZ=clamp(Math.ceil((change.z+r+HALF)/step),0,GRID);
    for(let j=minZ;j<=maxZ;j++)for(let i=minX;i<=maxX;i++){const k=j*(GRID+1)+i;p.setY(k,heightAt(this.world,p.getX(k),p.getZ(k)));}p.needsUpdate=true;this.normalDirty=true;this.pendingPhysics=true;
    const cx=(change.x+HALF)/2|0,cz=(change.z+HALF)/2|0,rad=Math.ceil(change.radius/2);
    for(let dz=-rad;dz<=rad;dz++)for(let dx=-rad;dx<=rad;dx++){const x=cx+dx,z=cz+dz;if(x<0||z<0||x>=1024||z>=1024)continue;const wx=x*2-HALF,wz=z*2-HALF,ix=indexAt(wx,wz),deform=this.world.deformation[ix];const k=(z*1024+x)*4,f=clamp(1+deform*.085,.54,1.05);for(let c=0;c<3;c++)this.colorData[k+c]=this.baseColorData[k+c]*f;}
    this.colorTexture.needsUpdate=true;
    // Update coast sampling too, allowing newly submerged craters to fill with water.
    const data=this.depthTexture.image.data;
    for(let j=Math.max(0,minZ);j<=Math.min(511,maxZ);j++)for(let i=Math.max(0,minX);i<=Math.min(511,maxX);i++)data[(j*512+i)*4]=clamp(Math.round((heightAt(this.world,i*4-HALF,j*4-HALF)+100)/200*255),0,255);
    this.depthTexture.needsUpdate=true;this.ruins.invalidateTerrain();
    this.lowDirty=true;
  }
  rebuildCollider(){if(!this.physics)return;if(this.groundCollider)this.physics.removeCollider(this.groundCollider,true);const n=128,heights=new Float32Array((n+1)*(n+1));for(let i=0;i<=n;i++)for(let j=0;j<=n;j++)heights[i*(n+1)+j]=heightAt(this.world,i*SIZE/n-HALF,j*SIZE/n-HALF);this.groundCollider=this.physics.createCollider(RAPIER.ColliderDesc.heightfield(n,n,heights,{x:SIZE,y:1,z:SIZE}).setCollisionGroups(0x00010001));for(const model of this.models.values())model.ragdoll?.refreshGround();this.pendingPhysics=false;}
  rigidPiece(mesh,position,size,velocity,life=20){
    if(!this.physics)return;const cap=this.quality==='low'?72:this.quality==='balanced'?108:150;
    while(this.rigid.length>=cap){const old=this.rigid.shift();this.physics.removeRigidBody(old.body);this.scene.remove(old.mesh);if(old.dispose)old.mesh.traverse(o=>{if(o.isMesh)o.geometry.dispose();});}
    const desc=RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x,position.y,position.z).setLinearDamping(.12).setAngularDamping(.5);
    const body=this.physics.createRigidBody(desc);this.physics.createCollider(RAPIER.ColliderDesc.cuboid(Math.max(.1,size.x/2),Math.max(.1,size.y/2),Math.max(.1,size.z/2)).setDensity(350).setFriction(.8).setRestitution(.12).setCollisionGroups(0x00010003),body);body.setLinvel(velocity,true);body.setAngvel({x:velocity.z*.1,y:velocity.x*.1,z:-velocity.x*.14},true);this.scene.add(mesh);this.rigid.push({mesh,body,life,dispose:true});
  }
  markStructureDamage(id,stage){
    const group=this.buildingGroups.get(id),b=this.world.buildings.find(o=>o.id===id);
    if(!group||!b||this.fallen.has(id)||!(stage>0))return;
    const old=this.buildingDamageMarks.get(id);
    if(old?.userData.stage>=stage)return;
    if(old){old.removeFromParent();old.geometry.dispose();old.material.dispose();}
    const verts=[],rng=random(id.length*193+Math.round(b.x)*31+Math.round(b.z)*17);
    // Deterministic fracture strokes, slightly above front and side walls.
    for(const face of [0,1])for(let branch=0;branch<stage;branch++){
      let u=(rng()-.5)*.55,v=.78-rng()*.14;
      for(let i=0;i<5;i++){
        const nu=clamp(u+(rng()-.5)*.20,-.46,.46),nv=Math.max(.10,v-.105-rng()*.04);
        const point=(x,y)=>face===0?[x*b.w,y*b.h,b.d*.5+.022]:[b.w*.5+.022,y*b.h,x*b.d];
        verts.push(...point(u,v),...point(nu,nv));u=nu;v=nv;
      }
    }
    const marks=new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(verts,3)),new THREE.LineBasicMaterial({color:'#4f4a40',transparent:true,opacity:.42+.12*stage,depthWrite:false}));
    marks.userData.stage=stage;group.add(marks);this.buildingDamageMarks.set(id,marks);
  }
  breakObject(id,event,instant=false){
    if(this.fallen.has(id))return;
    const tree=this.treeLookup.get(id),b=tree?null:this.world.buildings.find(o=>o.id===id),building=tree?null:this.buildingGroups.get(id);
    if(!tree&&(!b||!building))return;
    this.fallen.add(id);
    // Every authoritative break creates a lasting deterministic scar, even
    // when hydrated or offscreen. Only transient dust/physics are culled.
    const obj=tree?tree.tree:b,type=tree?'tree':'building';
    this.ruins.mark(obj,type);
    if(tree)this.hideTree(tree);else building.visible=false;
    if(instant)return;
    const y=heightAt(this.world,obj.x,obj.z);
    this.impactDust.emitCollapse(obj,event,y,type);
    this.addParticles({...event,x:obj.x,z:obj.z,height:tree?Math.max(6,obj.size):Math.max(10,obj.h*2)},false);
    const rng=random((event.id||1)*29+id.length+Math.round(obj.x)*17+Math.round(obj.z)*23),profile=impactProfile(event);
    // Physical debris is a short-lived local embellishment. Once the budget
    // is occupied, permanent wreck geometry still remains for every object.
    const cap=this.quality==='low'?72:this.quality==='balanced'?108:150;
    if(!this.physics||this.rigid.length>=cap)return;
    if(tree){
      const t=obj,g=new THREE.Group(),trunk=new THREE.Mesh(new THREE.CylinderGeometry(t.size*.035,t.size*.055,t.size*.8,6),this.trunkMat);trunk.position.y=0;trunk.castShadow=true;g.add(trunk);
      const canopy=new THREE.Mesh(new THREE.IcosahedronGeometry(t.size*.31,1),this.leafMat);canopy.position.y=t.size*.3;canopy.scale.y=.8;canopy.castShadow=true;g.add(canopy);
      const dx=t.x-event.x,dz=t.z-event.z,d=Math.max(.1,Math.hypot(dx,dz)),force=Math.min(18,Math.sqrt(profile.height)*.88*profile.spread);
      this.rigidPiece(g,new THREE.Vector3(t.x,y+t.size*.4,t.z),new THREE.Vector3(t.size*.1,t.size*.8,t.size*.1),{x:dx/d*force+(rng()-.5)*1.5,y:force*.15,z:dz/d*force+(rng()-.5)*1.5},15);
    }else{
      const fragments=Math.min(cap-this.rigid.length,this.quality==='low'?7:this.quality==='balanced'?11:16);
      for(let i=0;i<fragments;i++){
        const sx=.4+rng()*b.w*.34,sy=.3+rng()*b.h*.25,sz=.4+rng()*b.d*.3,pos=new THREE.Vector3(b.x+(rng()-.5)*b.w,y+.4+rng()*b.h*.83,b.z+(rng()-.5)*b.d);
        // Some pieces have pitched/hewn geometry instead of uniform blocks.
        const geo=i%3===0?new THREE.DodecahedronGeometry(.57,0).scale(sx,sy,sz):new THREE.BoxGeometry(sx,sy,sz);
        const mesh=new THREE.Mesh(geo,i%3?this.wallMaterials[i%4]:this.roofMaterials[i%3]);mesh.castShadow=mesh.receiveShadow=true;
        const dx=pos.x-event.x,dz=pos.z-event.z,d=Math.max(1,Math.hypot(dx,dz)),v=Math.min(25,Math.sqrt(profile.height)*1.6*profile.spread);
        this.rigidPiece(mesh,pos,new THREE.Vector3(sx,sy,sz),{x:dx/d*v+(rng()-.5)*v*.26,y:v*(.15+rng()*.44),z:dz/d*v+(rng()-.5)*v*.26},14+rng()*5);
      }
    }
  }
  shockwave(event){
    if((!event.combatRadius&&event.height<(event.kind==='stomp'?4:8))||event.kind==='step'||event.kind==='collision')return;
    const cap=this.quality==='low'?10:24;
    const reuse=this.rings.length>=cap;
    let ring=reuse?this.rings.shift():this.ringPool.pop();
    if(!ring){
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(96*3),3));
      const line=new THREE.LineLoop(geometry,new THREE.LineBasicMaterial({color:'#e9dfb6',transparent:true,opacity:.6,depthWrite:false}));
      line.frustumCulled=false;
      ring={line};
    }
    Object.assign(ring,{x:event.x,z:event.z,height:event.height,age:0,omen:event.kind==='omen',telegraph:event.telegraph||null,radius:event.radius||0,combatRadius:event.combatRadius||0,yaw:event.yaw||0,form:event.form||null});ring.line.material.color.set(ring.telegraph?TITAN_FORMS[ring.form]?.signal||'#ffc276':ring.omen?'#543362':ring.combatRadius?'#f7c27b':'#eee2bf');
    this.scene.add(ring.line);this.rings.push(ring);
  }
  titanUltimate(event){
    if(!TITAN_FORMS[event.form]||!['warning','release'].includes(event.action)||![event.x,event.z,event.radius].every(Number.isFinite)||event.radius<=0)return;
    const observer=this.actor||this.demo;
    if(observer&&Math.hypot(observer.x-event.x,observer.z-event.z)>Math.max(120,observer.height*5))return;
    this.shockwave({kind:'omen',height:Math.max(8,event.height||8),x:event.x,z:event.z,radius:Math.min(100,event.radius),yaw:event.yaw||0,form:event.form,telegraph:event.action});
  }
  undyingOmen(actor){if(!actor||!Number.isFinite(actor.x)||!Number.isFinite(actor.z))return;this.shockwave({kind:'omen',x:actor.x,z:actor.z,height:Math.max(8,Math.min(18,actor.height*.35||8))});this.shake=Math.min(.5,this.shake+.17);}
  impact(event){
    const local=this.actor||this.demo,d=Math.hypot(local.x-event.x,local.z-event.z),near=d<Math.max(100,local.height*4,event.height*3);
    if(event.visualOnly){this.waterSplash(event,near);if(near){
      if(event.kind==='water-landing'){this.burstAir(event,near);this.shake=Math.min(.7,this.shake+event.height*.005);}
      if(event.kind!=='water-exit')this.audio.impact({...event,kind:event.kind==='water-landing'?'landing':'step'},d,true,2);
    }return;}
    const hadRecentWaterSplash=this.time-(this.lastWaterSplash.get(event.actor)??-100)<.45;
    const profile=impactProfile(event),water=materialAt(this.world,event.x,event.z)<4||heightAt(this.world,event.x,event.z)<.36,change=event.kind==='collision'?null:deformTerrain(this.world,event);this.updateTerrain(change);if(near&&event.kind!=='collision'){if(!water)this.addParticles(event,false);if(change)this.footprint(event);if(profile.destructive&&!water&&event.kind!=='step')this.shockwave(event);}
    if(water&&event.kind!=='collision'&&!(event.kind==='landing'&&(hadRecentWaterSplash||heightAt(this.world,event.x,event.z)<-.2-event.height*.10)))this.waterSplash(event,near);
    for(const d of event.damaged||[])this.markStructureDamage(d.id,d.stage);
    if(!water&&profile.destructive)this.burstAir(event,near);
    for(const id of event.broken||[]){this.world.destroyed.add(id);this.breakObject(id,event,!near);}
    if(near&&profile.destructive&&!water&&event.kind!=='collision')this.impactDust.emitImpact(event,heightAt(this.world,event.x,event.z));
    const strength=Math.min(1.75,(event.height/30)**1.25*profile.spread)*(event.kind==='step'?.35:1)/(1+d/Math.max(1,event.height*4));this.shake=Math.min(2,this.shake+strength);if(!(water&&event.kind==='landing'&&(heightAt(this.world,event.x,event.z)<-.2-event.height*.10||hadRecentWaterSplash)))this.audio.impact(event,d,water,materialAt(this.world,event.x,event.z));
    // Push stones with impulses instead of simply removing them.
    if(!near||!profile.destructive)return;
    const rad=profile.radius*.62;
    for(const rock of this.world.rocks){const m=this.rockMeshes.get(rock.id);if(throwable(rock)||!m||!m.visible)continue;const d=Math.hypot(rock.x-event.x,rock.z-event.z);if(d>rad+rock.size||event.height<2.5)continue;m.visible=false;const v=Math.min(18,event.height*.22),dx=(rock.x-event.x)/Math.max(.1,d),dz=(rock.z-event.z)/Math.max(.1,d),copy=new THREE.Mesh(m.geometry.clone(),m.material);copy.scale.copy(m.scale);copy.castShadow=true;this.rigidPiece(copy,m.position.clone(),new THREE.Vector3(rock.size*2,rock.size*1.4,rock.size*1.6),{x:dx*v,y:v*.3,z:dz*v},45);}
  }
  setActors(actors,localId){
    const ids=new Set(actors.map(a=>a.id));for(const [id,model] of this.models)if(!ids.has(id)){model.ragdoll?.dispose();this.scene.remove(model.root);model.label?.remove();model.dispose();this.models.delete(id);}
    for(const actor of actors){if(!this.models.has(actor.id)){const model=createCharacter(actor.color,titanVariantFor(actor),(x,z)=>heightAt(this.world,x,z));model.undyingVariant=titanVariantFor(actor);this.scene.add(model.root);const label=document.createElement('div');label.className='player-name';const name=document.createElement('span'),bar=document.createElement('div'),fill=document.createElement('i'),numbers=document.createElement('small');bar.className='opponent-health';bar.append(fill);label.append(name,bar,numbers);document.getElementById('app').append(label);model.label=label;model.nameLabel=name;model.healthFill=fill;model.healthNumbers=numbers;model.state={...actor};model.target={...actor};this.models.set(actor.id,model);}else{const model=this.models.get(actor.id),variant=titanVariantFor(actor);if(model.undyingVariant!==variant){model.setVariant?.(variant);model.undyingVariant=variant;}if((model.target.dead&&!actor.dead)||(!actor.hitReaction&&model.target.hitReaction&&Math.hypot(actor.x-model.target.x,actor.z-model.target.z)>Math.max(8,actor.height*.7))){model.state.hitReaction=null;model.state.hitReactionTime=0;model.state.strikeReaction=null;model.state.evadeSuccessSeq=0;model.state.evadeSuccessTime=0;}model.target={...actor};if(actor.id!==localId){syncPunch(model.state,actor);model.state.stompWindup=actor.stompWindup||0;}}}
    this.localId=localId;
    for(const model of this.models.values())model.setQuality(this.quality);
  }
  enter(actor){this.intro=false;this.actor=actor;this.labelLayoutTime=-1;this.demoModel.root.visible=false;this.cameraReady=false;this.pitch=.28;this.zoom=1;this.cameraYaw=0;this.currentTarget.set(actor.x,actor.y+actor.height*.6,actor.z);}
  combatImpact(event){
    if(event.attack!=='stomp')this.addParticles({...event,height:event.attack==='landing'?Math.min(event.height,12):event.height,kind:event.blocked?'guard':'punch',id:Math.floor(this.time*1000)},false);
    const strong=event.attack==='heavy'||event.attack==='throw';
    this.shake=Math.min(1.6,this.shake+(event.target===this.localId?(event.blocked?.12:strong?.5:.37):.08));
    const model=this.models.get(event.target);if(model){model.target.health=event.health;model.target.maxHealth=event.maxHealth;const hit={hitReaction:event.hitReaction,hitReactionTime:event.hitReactionTime};syncReaction(model.state,hit);syncReaction(model.target,hit);}
    const striker=this.models.get(event.attacker);if(striker&&event.strikeReaction){striker.state.strikeReaction={...event.strikeReaction};striker.target.strikeReaction={...event.strikeReaction};}
    const local=this.actor||this.demo;
    if(event.attack!=='stomp'&&(event.attack!=='landing'||event.blocked)&&(event.attack!=='rock'||event.blocked||event.shieldDamage>0))this.audio.impact({...event,kind:event.blocked?'guard':event.shieldDamage>0?'shield':strong||event.attack==='counter'?'heavy':'punch'},Math.hypot(local.x-event.x,local.z-event.z),false);
  }
  setQuality(q){this.quality=q;this.adaptive.configure(q);this.renderer.shadowMap.enabled=q!=='low';this.grass.visible=q!=='low';this.cloudLayer.setQuality(q);this.wildlife.setQuality(q);this.airDebris.setQuality(q);this.ruins.setQuality(q);this.impactDust.setQuality(q);this.particleMaterial.uniforms.uRatio.value=this.renderer.getPixelRatio();
    if(q==='low'&&!this.lowFar){
      const geo=new THREE.PlaneGeometry(SIZE,SIZE,128,128);geo.rotateX(-Math.PI/2);this.lowPatchUniform={value:new THREE.Vector2(0,0)};
      const material=this.terrain.material.clone();material.onBeforeCompile=shader=>{shader.uniforms.uPatch=this.lowPatchUniform;shader.vertexShader='varying vec3 vTerrainWorld;\n'+shader.vertexShader;shader.vertexShader=shader.vertexShader.replace('#include <worldpos_vertex>','#include <worldpos_vertex>\nvTerrainWorld=(modelMatrix*vec4(transformed,1.)).xyz;');shader.fragmentShader='uniform vec2 uPatch;varying vec3 vTerrainWorld;\n'+shader.fragmentShader;shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nif(abs(vTerrainWorld.x-uPatch.x)<128. && abs(vTerrainWorld.z-uPatch.y)<128.) discard;');};
      this.lowFar=new THREE.Mesh(geo,material);this.scene.add(this.lowFar);
      const closeGeo=new THREE.PlaneGeometry(256,256,64,64);closeGeo.rotateX(-Math.PI/2);this.lowNear=new THREE.Mesh(closeGeo,this.terrain.material);this.scene.add(this.lowNear);
      this.refreshLowTerrain(true);
    }
    this.terrain.visible=q!=='low';if(this.lowFar)this.lowFar.visible=this.lowNear.visible=q==='low';
    this.water.geometry=q==='low'?this.lowWaterGeometry:this.waterGeometry;this.waterPatch.geometry=q==='low'?this.waterPatchLow:this.waterPatchHigh;
    const crownGeometry=q==='low'?this.lowLeafGeometry:this.highLeafGeometry;
    for(const crown of this.treeCrowns)crown.geometry=crownGeometry;
    this.demoModel.setQuality(q);for(const model of this.models.values())model.setQuality(q);
  }
  refreshLowTerrain(full=false){if(!this.lowFar)return;if(full)this.lowDirty=false;const a=this.intro?this.demo:this.actor||this.demo,cx=Math.round(a.x/32)*32,cz=Math.round(a.z/32)*32;
    if(full){const p=this.lowFar.geometry.attributes.position;for(let i=0;i<p.count;i++)p.setY(i,heightAt(this.world,p.getX(i),p.getZ(i)));p.needsUpdate=true;this.lowFar.geometry.computeVertexNormals();}
    if(!full&&this.lowCenterX===cx&&this.lowCenterZ===cz)return;this.lowCenterX=cx;this.lowCenterZ=cz;this.lowPatchUniform.value.set(cx,cz);
    const p=this.lowNear.geometry.attributes.position,uv=this.lowNear.geometry.attributes.uv;
    for(let j=0;j<=64;j++)for(let i=0;i<=64;i++){const k=j*65+i,x=cx-128+i*4,z=cz-128+j*4;p.setXYZ(k,x,heightAt(this.world,x,z)+.004,z);uv.setXY(k,(x+HALF)/SIZE,1-(z+HALF)/SIZE);}p.needsUpdate=true;uv.needsUpdate=true;this.lowNear.geometry.computeVertexNormals();this.lowNear.geometry.computeBoundingSphere();
  }
  update(dt,actor,elapsed=dt){
    this.time+=dt;this.actor=actor||this.actor;const t=this.time;
    const observer=this.intro?this.demo:actor||this.actor||this.demo;const response=this.updateEnvironment(dt,observer);this.cloudLayer.update(t,observer,response.gusts);this.wildlife.update(t,observer,response.gusts,response.wakes);this.ruins.update(observer,dt);this.impactDust.update(dt,observer,this.camera);this.tideSigilViews?.update(t,observer,!this.intro);this.landmarkViews?.update(t,observer,!this.intro);
    const detailRange=(this.quality==='low'?65:this.quality==='balanced'?180:260)+Math.min(100,observer.height*1.25);for(const d of this.buildingDetails){const near=Math.hypot(d.b.x-observer.x,d.b.z-observer.z)<detailRange;d.outline.visible=near;d.facade.visible=near||this.quality!=='low';if(near&&d.g.visible){const g=gustAt(response.gusts,d.b.x,d.b.y+d.b.h,d.b.z),roof=d.g.children[1];if(roof){roof.rotation.x=clamp(g.z*.024,-.025,.025);roof.rotation.z=clamp(-g.x*.024,-.025,.025);}}}
    if(t-this.labelLayoutTime>.25){this.cacheLabelOcclusions();this.labelLayoutTime=t;}
    if(this.intro)this.demoModel.update(this.demo,t,dt);
    for(const [id,model] of this.models){
      const state=model.state,target=model.target;
      if(id===this.localId&&actor){Object.assign(state,actor);}
      else{
        const blend=1-Math.exp(-dt*12);
        for(const key of ['x','y','z','height','walkSpeed'])state[key]+=(target[key]-state[key])*blend;
        const diff=Math.atan2(Math.sin(target.yaw-state.yaw),Math.cos(target.yaw-state.yaw));
        state.yaw=!target.npc&&locksFacing(target)?target.yaw:state.yaw+diff*blend;
        state.gait+=(target.gait-state.gait)*(1-Math.exp(-dt*15));state.footPlant=target.footPlant;
        for(const key of ['grounded','phase','health','maxHealth','dead','deadTime','fallYaw','fallTime','stagger','lastHit','guardHit','blocking','dodgeTime','dodgeRecoveryTime','dodgeDirX','dodgeDirZ','knockX','knockZ','npc','vx','vz','vy','waterMode','waterDepth','waterSubmerged','waterSpeed','waterDrag','swimming','swimPhase'])state[key]=target[key];
        syncReaction(state,target,dt);
        if(state.punching)state.punchTime+=dt;
        state.punchCooldown=Math.max(0,(state.punchCooldown||0)-dt);
      }
      if(state.npc)state.punchLow=target.punchLow;
      if(id!==this.localId)for(const key of COMBAT_STATE)state[key]=target[key];
      if(id!==this.localId)state.stompWindup=Math.max(0,(state.stompWindup||0)-dt);
      if(model.ragdoll&&!state.dead)model.ragdoll.dispose();
      state.name=target.name;model.root.visible=!this.intro;model.update(state,t,dt);
      if(state.dead&&state.deadTime>.38&&!model.ragdoll&&this.physics)createRagdoll(model,state,this.physics,RAPIER,this.world);

    }
    this.audio.update(observer,{cameraYaw:this.cameraYaw,material:materialAt(this.world,observer.x,observer.z),actors:[...this.models.values()].map(m=>m.state),paused:this.paused,active:!this.intro});
    this.updateRocks(elapsed);
    this.physicsClock+=dt;
    if(this.physics){this.physics.timestep=Math.max(.001,Math.min(1/30,dt));this.physics.step();for(let i=this.rigid.length-1;i>=0;i--){const r=this.rigid[i];r.life-=dt;const p=r.body.translation(),q=r.body.rotation();r.mesh.position.set(p.x,p.y,p.z);r.mesh.quaternion.set(q.x,q.y,q.z,q.w);if(r.life<0){this.physics.removeRigidBody(r.body);this.scene.remove(r.mesh);r.mesh.traverse(o=>{if(o.isMesh&&r.dispose)o.geometry.dispose();});this.rigid.splice(i,1);}}for(const model of this.models.values())model.ragdoll?.update();}
    if(this.physicsClock>.7){if(this.normalDirty){this.terrainGeo.computeVertexNormals();this.normalDirty=false;}if(this.pendingPhysics)this.rebuildCollider();this.physicsClock=0;}
    for(let i=0;i<this.particleCount;i++){if(this.particleLife[i]===0||this.particleAge[i]>this.particleLife[i])continue;const o=i*3;this.particleAge[i]+=dt;this.particlePos[o]+=this.particleVelocity[o]*dt;this.particlePos[o+1]+=this.particleVelocity[o+1]*dt;this.particlePos[o+2]+=this.particleVelocity[o+2]*dt;this.particleVelocity[o+1]-=dt*2.3;this.particleVelocity[o]*=1-dt*.15;this.particleVelocity[o+2]*=1-dt*.15;this.particleSize[i]+=dt*.3;}
    for(const name of ['position','aAge','aSize','aLife','aColor'])this.particles.geometry.attributes[name].needsUpdate=true;
    for(let i=this.rings.length-1;i>=0;i--){const r=this.rings[i];r.age+=dt;const ttl=r.combatRadius?1.35:r.telegraph==='warning'?2:r.telegraph==='release'?.75:2.6,rad=r.combatRadius?r.combatRadius*Math.min(1,r.age/.28):r.telegraph==='warning'?r.radius:r.telegraph==='release'?r.radius*Math.min(1,r.age/.55):r.omen?1+r.age*r.height*.9:r.age*Math.sqrt(r.height)*9,pos=r.line.geometry.attributes.position;for(let j=0;j<pos.count;j++){const sector=r.telegraph&&r.form==='ember',a=sector?r.yaw-Math.acos(.6)+(j-1)/(pos.count-2)*Math.acos(.6)*2:j/pos.count*TAU,x=sector?(j===0?r.x:r.x+Math.sin(a)*rad):r.x+Math.cos(a)*rad,z=sector?(j===0?r.z:r.z+Math.cos(a)*rad):r.z+Math.sin(a)*rad;pos.setXYZ(j,x,Math.max(.65,heightAt(this.world,x,z)+.13),z);}pos.needsUpdate=true;r.line.material.opacity=r.telegraph==='warning'?.66+.2*Math.sin(r.age*12):Math.max(0,1-r.age/ttl)*(r.telegraph?.95:r.combatRadius?.95:r.omen?.8:.5);if(r.age>=ttl){this.scene.remove(r.line);this.rings.splice(i,1);this.ringPool.push(r);}}
    if(this.quality==='low')this.refreshLowTerrain(this.lowDirty);
    this.updateCamera(dt,actor);this.updateOpponentLabels();
    if(!this.intro&&this.adaptive.sample(elapsed))this.particleMaterial.uniforms.uRatio.value=this.renderer.getPixelRatio();
    this.renderer.render(this.scene,this.camera);
  }
  cacheLabelOcclusions(){
    const hud=document.getElementById('hud');
    this.labelsHidden=!hud||hud.hidden||this.intro;
    const nodes=hud?.querySelectorAll('.growth-panel,.health-panel,.game-brand,.header-actions,.size-controls,.combat-controls,.touch-actions,#joystick,#minimap,#expedition-objective,#fight-cue,#rock-action,#sigil-action,#landmark-action,#island-journey,#target-lock-controls,#impact-feed,#landmark-action')||[];
    this.labelOcclusions=[];
    if(!this.labelsHidden)for(const n of nodes){if(n.hidden||getComputedStyle(n).display==='none')continue;const rect=n.getBoundingClientRect();if(rect.width>0&&rect.height>0)this.labelOcclusions.push(rect);}
  }
  updateOpponentLabels(){
    const hud=document.getElementById('hud'),w=window.innerWidth,h=window.innerHeight;
    const reticle=document.getElementById('locked-reticle');if(reticle)reticle.hidden=true;
    const observer=this.actor,compact=w<700||window.matchMedia('(pointer:coarse)').matches;
    const visibleRivals=new Set([...this.models.entries()].filter(([id,m])=>id!==this.localId&&!m.state.dead&&m.state.npc&&observer&&Math.hypot(m.state.x-observer.x,m.state.z-observer.z)<Math.max(20,observer.height*1.2+m.state.height*.25)).sort((a,b)=>Math.hypot(a[1].state.x-observer.x,a[1].state.z-observer.z)-Math.hypot(b[1].state.x-observer.x,b[1].state.z-observer.z)).slice(0,compact?1:3).map(([id])=>id));
    const occupied=[];
    const ordered=[...this.models.entries()].sort(([idA],[idB])=>Number(idB===observer?.manualLockTarget)-Number(idA===observer?.manualLockTarget));
    for(const [id,model] of ordered){
      if(!model.label)continue;
      const state=model.state;vec.set(state.x,state.y+state.height*(state.dead?.25:1.07),state.z).project(this.camera);
      const x=(vec.x*.5+.5)*w,y=(-vec.y*.5+.5)*h;
      const locked=id===this.actor?.manualLockTarget&&!state.dead;
      model.label.classList.toggle('manual-target',locked);
      if(locked&&reticle&&!this.intro&&!hud?.hidden){
        const chest=new THREE.Vector3(state.x,state.y+state.height*.64,state.z).project(this.camera);
        const rx=(chest.x*.5+.5)*w,ry=(-chest.y*.5+.5)*h;
        if(chest.z>0&&chest.z<1&&rx>16&&rx<w-16&&ry>16&&ry<h-16&&!this.labelOcclusions.some(r=>rx>r.left-15&&rx<r.right+15&&ry>r.top-15&&ry<r.bottom+15)){
          reticle.hidden=false;reticle.style.left=rx+'px';reticle.style.top=ry+'px';
        }
      }
      const title=`${locked?'◆ LOCKED · ':state.npc?'RIVAL · ':''}${state.name} · ${state.height.toFixed(1)} m`;
      const halfWidth=Math.max(46,title.length*3.5+10),top=y-42;
      const clear=![...this.labelOcclusions,...occupied].some(r=>x+halfWidth>r.left-5&&x-halfWidth<r.right+5&&y>r.top-5&&top<r.bottom+5);
      const visible=!this.intro&&!hud?.hidden&&id!==this.localId&&(!state.npc||locked||visibleRivals.has(id))&&vec.z<1&&vec.z>0&&x>halfWidth+6&&x<w-halfWidth-6&&y<h-8&&top>8&&clear;
      model.label.style.display=visible?'block':'none';
      if(!visible)continue;
      occupied.push({left:x-halfWidth,right:x+halfWidth,top,bottom:y});
      model.label.style.left=`${x}px`;model.label.style.top=`${y}px`;model.nameLabel.textContent=title;
      model.healthFill.style.width=`${clamp(state.health/Math.max(.01,state.maxHealth),0,1)*100}%`;
      const maximum=Math.max(0,Math.round(state.maxHealth)),current=clamp(Math.ceil(state.health-1e-6),0,maximum);
      model.healthNumbers.textContent=state.dead?'DEFEATED':`${current} / ${maximum}`;
      model.label.classList.toggle('enemy',!!state.npc);
    }
  }
  updateCamera(dt,actor){
    const a=this.intro?this.demo:actor||this.actor;if(!a)return;const h=a.height;
    let position,target;
    if(this.intro){const orbit=Math.sin(this.time*.045)*.15;position=new THREE.Vector3(a.x+95+Math.sin(orbit)*35,a.y+82,a.z+125);target=new THREE.Vector3(a.x-18,a.y+26,a.z-7);}
    else{
      const framing=cameraFraming(h,this.camera.aspect,this.zoom,this.pitch),{distance,pitch,center}=framing;
      const groundTarget=a.swimming?Math.max(.45,a.y+h*.35):a.y+h*center;
      target=new THREE.Vector3(a.x,groundTarget,a.z);
      position=new THREE.Vector3(a.x+Math.sin(this.cameraYaw)*distance*Math.cos(pitch),target.y+Math.sin(pitch)*distance,a.z+Math.cos(this.cameraYaw)*distance*Math.cos(pitch));
      position.y=terrainCameraClearance(target,position,h,(x,z)=>heightAt(this.world,x,z));
      position.y=buildingCameraClearance(position,this.world.buildings,this.world.destroyed,h);
    }
    if(!this.cameraReady){this.camera.position.copy(position);this.cameraTarget.copy(target);this.cameraReady=true;}else{this.camera.position.lerp(position,1-Math.exp(-dt*(this.intro?.8:6)));this.cameraTarget.lerp(target,1-Math.exp(-dt*7));}
    if(!this.intro){this.camera.position.y=Math.max(this.camera.position.y,heightAt(this.world,this.camera.position.x,this.camera.position.z)+Math.max(.75,h*.045),.9);this.camera.position.y=buildingCameraClearance(this.camera.position,this.world.buildings,this.world.destroyed,h);}
    this.shake*=Math.exp(-dt*7);const motion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(this.shakeEnabled&&!motion&&this.shake>.005){const shake=this.shake*Math.max(.03,h*.007);this.camera.position.x+=Math.sin(this.time*73)*shake;this.camera.position.y+=Math.cos(this.time*87)*shake;}
    this.camera.near=Math.max(.08,h*.005);this.camera.updateProjectionMatrix();this.camera.lookAt(this.cameraTarget);this.camera.updateMatrixWorld(true);
    const range=clamp(h*4,65,310);this.sun.position.set(a.x-140,a.y+260,a.z+120);this.sun.target.position.set(a.x,a.y,a.z);const c=this.sun.shadow.camera;if(c.right!==range){c.left=-range;c.right=range;c.top=range;c.bottom=-range;c.updateProjectionMatrix();}
  }
  destroy(){window.removeEventListener('resize',this.resize);this.wildlife?.dispose();this.cloudLayer?.dispose();this.airDebris?.dispose();this.waterPatch?.material.dispose();this.waterPatchHigh?.dispose();this.waterPatchLow?.dispose();this.ruins?.dispose();this.impactDust?.dispose();this.tideSigilViews?.dispose();this.landmarkViews?.dispose();this.renderer.dispose();this.physics?.free();}
}
