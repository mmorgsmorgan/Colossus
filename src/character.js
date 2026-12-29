import {localReaction,reactionCatchFoot,strikeFollowThrough,dodgePresentation} from './reactions.js';
import * as THREE from 'three';
import {clamp,random} from './terrain.js';
import {RIG,generateAnatomy} from './anatomy.js';
import {swingDuration} from './body.js';
import {punchPose,punchProfile} from './punch.js';
import {stepTarget,attackFootTarget,mix,localDodgeDirection,dodgeWeight,dodgeFootTarget,createFootPlant,advanceFootPlant,readFootPlant,footprintGroundSupport,footprintSlope} from './locomotion.js';
import {grappleWindupTime,stompWindupTime,ROCK_WINDUP,ROCK_FOLLOW_THROUGH,ROCK_LIFT} from './techniques.js';
import {surfaceAppearance} from './appearance.js';
import {generateFur} from './fur.js';
import {createFace} from './face.js';
import {TITAN_FORMS,visualTitanVariant} from './titan-form-appearance.js';

let geometry,lowGeometry,furGeometry,lowFurGeometry,materials;
const palettes=new Map();
function makeGeometry(data) {
  const geometry=new THREE.BufferGeometry();
  for(const [name,key,size,Type] of [['position','positions',3,THREE.Float32BufferAttribute],['normal','normals',3,THREE.Float32BufferAttribute],['color','colors',3,THREE.Float32BufferAttribute],['skinIndex','skinIndices',4,THREE.Uint16BufferAttribute],['skinWeight','skinWeights',4,THREE.Float32BufferAttribute]])geometry.setAttribute(name,new Type(data[key],size));
  geometry.setIndex(new THREE.Uint32BufferAttribute(data.indices,1));
  const appearance=surfaceAppearance(data.positions);geometry.setAttribute('color',new THREE.Float32BufferAttribute(appearance.colors,3));geometry.setAttribute('aFur',new THREE.Float32BufferAttribute(appearance.fur,1));
  geometry.morphTargetsRelative=true;geometry.morphAttributes.position=['growth','flex','breath','grip'].map(key=>new THREE.Float32BufferAttribute(data[key],3));
  const closed=new THREE.BufferGeometry(),closedPositions=data.positions.map((v,i)=>v+data.grip[i]);
  closed.setAttribute('position',new THREE.Float32BufferAttribute(closedPositions,3));closed.setIndex(geometry.index);closed.computeVertexNormals();
  const closedNormals=closed.attributes.normal.array;
  geometry.morphAttributes.normal=[0,1,2].map(()=>new THREE.Float32BufferAttribute(new Float32Array(data.normals.length),3));
  geometry.morphAttributes.normal.push(new THREE.Float32BufferAttribute(closedNormals.map((v,i)=>v-data.normals[i]),3));closed.dispose();
  const uv=new Float32Array(data.positions.length/3*2);for(let i=0;i<uv.length/2;i++){uv[i*2]=data.positions[i*3]*3;uv[i*2+1]=data.positions[i*3+1]*3;}geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  geometry.computeBoundingSphere();
  return geometry;
}
function makeFurGeometry(data,detail){
  const coat=generateFur(data,detail),geometry=new THREE.BufferGeometry();
  for(const [name,key,size,Type] of [['position','positions',3,THREE.Float32BufferAttribute],['normal','normals',3,THREE.Float32BufferAttribute],['color','colors',3,THREE.Float32BufferAttribute],['uv','uv',2,THREE.Float32BufferAttribute],['skinIndex','skinIndices',4,THREE.Uint16BufferAttribute],['skinWeight','skinWeights',4,THREE.Float32BufferAttribute]])geometry.setAttribute(name,new Type(coat[key],size));
  geometry.setIndex(new THREE.Uint32BufferAttribute(coat.indices,1));geometry.morphTargetsRelative=true;
  geometry.morphAttributes.position=['growth','flex','breath','grip'].map(key=>new THREE.Float32BufferAttribute(coat[key],3));geometry.computeBoundingSphere();return geometry;
}
export function installAnatomy(data,low){geometry=makeGeometry(data);lowGeometry=low?makeGeometry(low):geometry;furGeometry=makeFurGeometry(data,'high');lowFurGeometry=makeFurGeometry(low||data,'low');}
function getMaterials(variant='yeti') {
  variant=visualTitanVariant(variant);
  if(palettes.has(variant))return palettes.get(variant);
  // Drawn, two-tone clumps and banded lighting rather than noisy photographic fur.
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const ctx=canvas.getContext('2d'),rng=random(157);
  ctx.fillStyle='#f5f7fa';ctx.fillRect(0,0,256,256);
  for(let i=0;i<340;i++){
    const x=rng()*256,y=rng()*256,length=12+rng()*28,bend=(rng()-.5)*11;
    ctx.strokeStyle=i%5===0?'rgba(112,137,161,.21)':'rgba(155,176,194,.11)';ctx.lineWidth=.6+rng()*.9;
    ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+bend,y+length*.62,x+bend*.45,y+length);ctx.stroke();
  }
  const furMap=new THREE.CanvasTexture(canvas);furMap.wrapS=furMap.wrapT=THREE.RepeatWrapping;furMap.colorSpace=THREE.SRGBColorSpace;
  const tuft=document.createElement('canvas');tuft.width=64;tuft.height=128;const tc=tuft.getContext('2d');
  // UV follows each actual tapered clump, leaving soft cool roots and a bright tip.
  const wash=tc.createLinearGradient(0,128,0,0);wash.addColorStop(0,'#b7cadb');wash.addColorStop(.32,'#dfe9f0');wash.addColorStop(.78,'#f2f6f8');wash.addColorStop(1,'#f7fafb');tc.fillStyle=wash;tc.fillRect(0,0,64,128);
  for(const [x,bend,end] of [[13,10,41],[19,7,27],[26,3,17],[32,-2,12],[39,-5,21],[46,-7,37],[51,-8,51]]){
    tc.lineWidth=x===32?.95:.65;tc.strokeStyle=x===32?'rgba(112,137,160,.16)':'rgba(143,164,182,.11)';
    tc.beginPath();tc.moveTo(x,111);tc.quadraticCurveTo(x+bend,66,32+((x-32)*.3),end);tc.stroke();
  }
  const tuftMap=new THREE.CanvasTexture(tuft);tuftMap.colorSpace=THREE.SRGBColorSpace;
  const ramp=new THREE.DataTexture(new Uint8Array([46,82,135,195,250]),5,1,THREE.RedFormat);ramp.minFilter=ramp.magFilter=THREE.NearestFilter;ramp.generateMipmaps=false;ramp.needsUpdate=true;
  const toon=(params,edge=.16,ink=.64)=>{
    const m=new THREE.MeshToonMaterial({...params,gradientMap:ramp});
    m.onBeforeCompile=shader=>{
      const line=`float edgeFacing = abs(dot(normalize(normal), normalize(vViewPosition)));
float inkLine = 1.0 - smoothstep(0.035, ${edge.toFixed(3)}, edgeFacing);
outgoingLight = mix(outgoingLight, vec3(0.021, 0.036, 0.061), inkLine * ${ink.toFixed(3)});
`;
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',line+'#include <opaque_fragment>');
    };
    m.customProgramCacheKey=()=>`colossus-cel-v1-${edge}-${ink}`;return m;
  };
  const specs={
    ...TITAN_FORMS,
    yeti:{coat:'#ffffff',skin:'#ffffff',face:'#538dcc',muzzle:'#f1f3f3',eye:'#f8f5ea',iris:'#263c58',ink:'#182e49',accent:'#f1f3f3'},
    undying:{coat:'#303746',skin:'#606575',face:'#3b4558',muzzle:'#303d4e',eye:'#efe1c9',iris:'#9b795a',ink:'#101621',accent:'#c9bb9f'},
    bone:{coat:'#353a45',skin:'#747a85',face:'#4b5361',muzzle:'#383e48',eye:'#efe3ca',iris:'#b59b6e',ink:'#171c24',accent:'#e0d1b2'},
    relic:{coat:'#293c42',skin:'#596d68',face:'#354f50',muzzle:'#2a393b',eye:'#f6e2a2',iris:'#be8e35',ink:'#121d22',accent:'#c1a36c'},
    shadow:{coat:'#332f48',skin:'#615c7a',face:'#443b62',muzzle:'#2f2b41',eye:'#e5c8f8',iris:'#b16ad1',ink:'#171224',accent:'#9979c5'}
  };
  const spec=specs[variant];
  const regular=Object.hasOwn(TITAN_FORMS,variant);
  const skin=toon({color:regular?'#ffffff':spec.skin,vertexColors:true,map:furMap},.18,.80);
  const inkShader=skin.onBeforeCompile;skin.onBeforeCompile=shader=>{
    inkShader(shader);
    shader.vertexShader='attribute float aFur;varying float vFur;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvFur=aFur;');
    shader.fragmentShader='varying float vFur;\n'+shader.fragmentShader;
    if(regular){ // Direct exposed-skin palette rather than tinting the player's blue skin.
      shader.uniforms.uRegularSkin={value:new THREE.Color(spec.skin)};
      shader.uniforms.uRegularCoat={value:new THREE.Color(spec.coat)};
      shader.fragmentShader='uniform vec3 uRegularSkin,uRegularCoat;\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','');
    }
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',(regular?'diffuseColor.rgb=mix(uRegularSkin,uRegularCoat,clamp(vFur,0.0,1.0));\n':'')+'diffuseColor *= mix(vec4(1.0), texture2D(map,vMapUv*2.0), clamp(vFur,0.0,1.0));');
  };
  skin.customProgramCacheKey=()=>regular?'colossus-cel-regular-body-v1':'colossus-cel-body-v1';
  const furMaterial=toon({color:spec.coat,vertexColors:true,map:tuftMap,side:THREE.DoubleSide},.10,.42);
  const palette={skin,coat:furMaterial,face:toon({color:spec.face},.16,.78),muzzle:toon({color:spec.muzzle,map:furMap},.17,.75),eye:toon({color:spec.eye},.09,.5),iris:toon({color:spec.iris},.12,.67),dark:toon({color:spec.ink},.10,.5),accent:toon({color:spec.accent},.16,.78)};
  palettes.set(variant,palette);return palette;

}
export function createCharacter(color=0,variant='yeti',groundHeight=null) {
  if(!geometry)installAnatomy(generateAnatomy());
  const root=new THREE.Group(),m=getMaterials(variant),bones=RIG.map(([name])=>{const bone=new THREE.Bone();bone.name=name;return bone;});
  for(let i=0;i<RIG.length;i++){const [,parent,p]=RIG[i];bones[i].position.fromArray(p);if(parent>=0){bones[i].position.sub(new THREE.Vector3(...RIG[parent][2]));bones[parent].add(bones[i]);}else root.add(bones[i]);}
  const skin=new THREE.SkinnedMesh(geometry,m.skin);skin.castShadow=skin.receiveShadow=true;skin.frustumCulled=false;root.add(skin);root.updateMatrixWorld(true);skin.bind(new THREE.Skeleton(bones));
  const coat=new THREE.SkinnedMesh(furGeometry,m.coat);coat.frustumCulled=false;root.add(coat);coat.bind(skin.skeleton,skin.bindMatrix);
  const face=createFace(m);bones[4].add(face.root);
  let visualVariant,decorations=[];
  function clearDecor(){for(const mesh of decorations){mesh.removeFromParent();mesh.geometry.dispose();}decorations=[];}
  function addDecor(where,geometry,pos,scale,rx=0,ry=0,rz=0,material){
    const mesh=new THREE.Mesh(geometry,material);mesh.position.fromArray(pos);mesh.scale.fromArray(scale);mesh.rotation.set(rx,ry,rz);
    mesh.castShadow=false; mesh.name='undying-decoration';bones[where].add(mesh);decorations.push(mesh);
  }
  function decoration(next,palette){
    if(next==='yeti')return;
    const plate=()=>new THREE.IcosahedronGeometry(1,0),gem=()=>new THREE.OctahedronGeometry(1,0);
    if(Object.hasOwn(TITAN_FORMS,next)){
      for(const [where,shape,pos,scale,rx,ry,rz] of TITAN_FORMS[next].decor){
        addDecor(where,shape==='gem'?gem():plate(),pos,scale,rx,ry,rz,palette.accent);
        decorations.at(-1).name='regular-titan-accent';
      }
    }else if(next==='bone'||next==='undying'){
      for(const side of [-1,1]){
        const shoulder=side===1?8:5;
        addDecor(shoulder,plate(),[side*.027,-.05,.035],[.10,.075,.082],.28,side*.27,side*.25,palette.accent);
        addDecor(shoulder,plate(),[side*.030,-.115,-.018],[.075,.055,.057],-.25,0,side*.3,palette.accent);
        for(let i=0;i<3;i++)addDecor(2,plate(),[side*(.10+i*.01),-.06-i*.085,.111],[.078,.026,.035],0,side*.20,side*.29,palette.accent);
      }
      addDecor(2,gem(),[0,.08,.155],[.038,.10,.029],0,0,0,palette.accent);
    }else if(next==='relic'){
      for(const side of [-1,1]){
        const shoulder=side===1?8:5,forearm=side===1?9:6;
        addDecor(shoulder,plate(),[side*.026,-.028,.018],[.095,.045,.09],0,side*.3,side*.22,palette.accent);
        addDecor(forearm,new THREE.CylinderGeometry(.055,.054,.058,8),[side*.014,-.16,0],[1,1,1],0,0,-side*.11,palette.accent);
      }
      addDecor(2,gem(),[0,-.022,.149],[.055,.083,.03],0,0,0,palette.accent);
      addDecor(2,gem(),[0,-.022,.178],[.024,.036,.014],0,0,0,palette.eye);
    }else if(next==='shadow'){
      for(const side of [-1,1]){
        const shoulder=side===1?8:5;
        addDecor(shoulder,gem(),[side*.036,-.042,.013],[.041,.105,.055],.35,0,-side*.34,palette.accent);
        addDecor(2,gem(),[side*.108,.02,.131],[.024,.075,.018],0,side*.22,side*.40,palette.accent);
      }
      addDecor(2,gem(),[0,-.053,.150],[.028,.078,.026],0,0,0,palette.accent);
    }
  }
  let currentScale,combatBlend=0,guardHold=0,walkBlend=0,turnLean=0,lastVX=0,lastVZ=0,lastGrounded=true,landing=0,stanceLead=0,stanceChoice=1,stanceEngaged=false,runBlend=0,lastDodge=false,dodgeDirection={x:1,z:0},guardCompact=0;
  const poseRotation=new THREE.Quaternion(),posePosition=new THREE.Vector3(),plant=createFootPlant();
  let lastVertical=0,landingPower=0;
  // Real two-bone IK, with targets in root coordinates transformed to the
  // pelvis. No movement of upper bones/hands, so authoritative punch contact
  // remains the exact shared pose through the contact window.
  const ikTarget=new THREE.Vector3(),ikAxis=new THREE.Vector3(),ikBend=new THREE.Vector3(),
    ikKnee=new THREE.Vector3(),ikLower=new THREE.Vector3(),ikRest=new THREE.Vector3(0,-1,0);
  const footEuler=new THREE.Euler(),inversePelvis=new THREE.Quaternion(),upperQ=new THREE.Quaternion(),lowerQ=new THREE.Quaternion(),desiredFootQ=new THREE.Quaternion();
  function solveLeg(thigh,calf,foot,target){
    inversePelvis.copy(bones[0].quaternion).invert();
    ikTarget.set(target.x,target.y,target.z).sub(bones[0].position).applyQuaternion(inversePelvis).sub(bones[thigh].position);
    const length=Math.max(.02,Math.min(.758,ikTarget.length()));
    ikAxis.copy(ikTarget).normalize();if(!ikAxis.lengthSq())ikAxis.set(0,-1,0);
    // Pole points forward, ensuring anatomically consistent forward knees.
    // Align knee pole with the foot/hip in a pivot instead of always
    // bending forward while the planted foot points sideways/back.
    const kneeYaw=clamp(target.yaw||0,-.70,.70)*.62;
    ikBend.set(Math.sin(kneeYaw),0,Math.cos(kneeYaw)).applyQuaternion(inversePelvis);
    ikBend.addScaledVector(ikAxis,-ikBend.dot(ikAxis)).normalize();
    if(ikBend.lengthSq()<.001)ikBend.set(0,1,0).addScaledVector(ikAxis,-ikAxis.y).normalize();
    const a=.4,b=.36,along=(a*a-b*b+length*length)/(2*length);
    ikKnee.copy(ikAxis).multiplyScalar(along).addScaledVector(ikBend,Math.sqrt(Math.max(0,a*a-along*along)));
    ikLower.copy(ikAxis).multiplyScalar(length).sub(ikKnee);
    upperQ.setFromUnitVectors(ikRest,ikKnee.normalize());lowerQ.setFromUnitVectors(ikRest,ikLower.normalize());
    bones[thigh].quaternion.copy(upperQ);
    bones[calf].quaternion.copy(upperQ).invert().multiply(lowerQ);
    desiredFootQ.setFromEuler(footEuler.set(target.toe||0,target.yaw||0,0));
    bones[foot].quaternion.copy(inversePelvis).multiply(desiredFootQ);
    bones[foot].quaternion.premultiply(lowerQ.invert());
  }
  const model={root,bones,skin,coat,face,rig:RIG,ragdoll:null};
  model.setVariant=next=>{
    next=visualTitanVariant(next);
    if(visualVariant===next)return;
    const palette=getMaterials(next);visualVariant=next;model.variant=next;skin.material=palette.skin;coat.material=palette.coat;face.setPalette(palette);
    clearDecor();decoration(next,palette);
  };
  model.setVariant(variant);
  let qualityLevel='high';
  model.setQuality=quality=>{if(qualityLevel===quality)return;qualityLevel=quality;skin.geometry=quality==='low'?lowGeometry:geometry;coat.geometry=quality==='low'?lowFurGeometry:furGeometry;face.setQuality(quality);};
  model.update=(a,time,dt)=>{
    if(model.ragdoll)return;
    const scale=a.height/1.8,maturity=clamp(Math.log(scale)/Math.log(50),0,1),requestedWalk=clamp((a.walkSpeed||0)/(4.4*Math.sqrt(scale)),0,1.65);
    let gait=a.gait||0;
    walkBlend+=(requestedWalk-walkBlend)*(1-Math.exp(-dt*(requestedWalk>walkBlend?11:7)));
    const walk=a.footPlant?.walk??walkBlend;
    const runTarget=THREE.MathUtils.smoothstep(walk,1.03,1.58);
    runBlend=a.footPlant?.run??(runBlend+(runTarget-runBlend)*(1-Math.exp(-dt*8)));
    // Signed lateral acceleration, expressed in current body axes.
    // Yaw alone made any fast pivot lean regardless of actual locomotion.
    const vx=a.vx||0,vz=a.vz||0,c=Math.cos(a.yaw),s=Math.sin(a.yaw);
    const lateral=(vx*c-vz*s)/Math.max(1,4.4*Math.sqrt(scale));
    const acceleration=((vx-lastVX)*c-(vz-lastVZ)*s)/Math.max(dt,.016);
    lastVX=vx;lastVZ=vz;
    const steering=clamp(acceleration/(26*Math.sqrt(scale)),-1,1);
    const turnTarget=a.grounded&&!a.swimming?clamp(.6*steering+.4*lateral,-1,1)*Math.min(1,walk):0;
    turnLean+=(turnTarget-turnLean)*(1-Math.exp(-dt*10));model.motionLean=turnLean;
    if(a.grounded&&!lastGrounded){landing=1;landingPower=clamp(Math.abs(lastVertical)/Math.sqrt(9.81*a.height),.35,1.5);}lastGrounded=a.grounded;lastVertical=a.vy||0;
    landing=Math.max(0,landing-dt/(.24+.14*maturity));
    currentScale=currentScale===undefined?scale:currentScale+(scale-currentScale)*(1-Math.exp(-dt*18));root.scale.setScalar(currentScale);
    root.position.set(a.x,a.y,a.z);root.rotation.set(0,a.yaw,0,'XYZ');
    const movingPlant=a.grounded&&!a.dead&&!a.fallTime&&!a.dodgeTime&&!a.stompWindup&&!a.jumpWindup&&
      (!(a.punching||a.blocking||a.grabTarget||a.rockId)||walk>.22||a.lockPreparing);
    const initialFeet=movingPlant&&!plant.wasEnabled&&plant.last?[13,16].map(i=>{const v=bones[i].getWorldPosition(new THREE.Vector3());return {x:v.x,z:v.z};}):null;
    const planted=a.footPlant&&movingPlant?readFootPlant(a.footPlant,a,currentScale,groundHeight):advanceFootPlant(plant,a,dt,currentScale,walk,runBlend,groundHeight,movingPlant,initialFeet);
    if(planted.active)gait=planted.phase;
    model.motionPhase=gait;model.footTargets=planted.targets;

    for(let i=0;i<bones.length;i++){const parent=RIG[i][1];bones[i].position.fromArray(RIG[i][2]);if(parent>=0)bones[i].position.sub(new THREE.Vector3(...RIG[parent][2]));bones[i].rotation.set(0,0,0);bones[i].scale.setScalar(1);}
    const pulse=Math.sin(time*1.65/scale**.13),idleSway=Math.sin(time*.8/scale**.16),bob=-.021*walk-.043*walk*walk+Math.abs(Math.sin(gait))*(.017*walk+.022*runBlend);
    const landingDip=Math.sin(Math.PI*landing)*(.045+.055*maturity)*Math.max(.3,landingPower);
    const stompLift=a.stompWindup>0?THREE.MathUtils.smoothstep(1-a.stompWindup/stompWindupTime(a),0,.6):0;
    const dodging=a.dodgeTime>0;
    if(dodging&&!lastDodge)dodgeDirection=localDodgeDirection(a.dodgeDirX??a.knockX??0,a.dodgeDirZ??a.knockZ??0,a.yaw);
    lastDodge=dodging;
    const evade=dodgePresentation(a),dodgeProgress=evade.p,dodge=evade.envelope;
    const reaction=localReaction(a.hitReaction,a.hitReactionTime,a.yaw);
    const carrying=!!a.rockId,throwing=carrying||a.rockRelease>0;
    const reaching=!!a.grabTarget||a.grabWindup>0||throwing;
    if(a.punching||a.blocking||reaching||a.lockPreparing)guardHold=1.05;else guardHold=Math.max(0,guardHold-dt);
    const fighting=!a.dead&&!a.fallTime&&(a.punching||a.blocking||reaching||a.lockPreparing||guardHold>0);
    combatBlend+=((fighting?1:0)-combatBlend)*(1-Math.exp(-dt*(fighting?28:7)));
    const armReach=throwing?(carrying?(a.rockWindup>0?.4-.115*a.rockWindup/ROCK_WINDUP:.4):.45+.55*(1-a.rockRelease/ROCK_FOLLOW_THROUGH)):a.grabTarget?.4:.4*(1-a.grabWindup/grappleWindupTime(a));
    const p=reaching?armReach:a.punching?clamp(a.punchTime/swingDuration(a),0,1):0;
    const load=carrying?clamp((a.rockWindup||0)/ROCK_WINDUP,0,1):0;
    const lift=carrying?clamp((a.rockLift||0)/ROCK_LIFT,0,1):0;
    const release=carrying?0:clamp((a.rockRelease||0)/ROCK_FOLLOW_THROUGH,0,1);
    const radius=Math.min(.48,(a.rockSize||0)/Math.max(1.8,a.height)*1.8);
    const rockPose=throwing?{load,lift,release,radius,y:1.8*(.69+.08*load)-lift*.57,z:1.8*(.35-.17*load)+radius*.46}:null;
    guardCompact+=((a.blocking&&!reaching?1:0)-guardCompact)*(1-Math.exp(-dt*15));
    const guardShape=a.punching?guardCompact*(1-THREE.MathUtils.smoothstep(p,0,punchProfile(a.punchKind).contactStart*.80)):guardCompact;
    const guardRecoil=!a.punching&&!reaching&&reaction.blocked?reaction.guard:0;
    const pose=punchPose(p,a.punchSide||1,a.npc&&!reaching?a.punchLow||0:0,reaching?'grapple':a.punchKind,rockPose,reaching?0:guardShape,guardRecoil);
    // During the authoritative punch/contact interval the articulated pose
    // must be exact; blend strongly into it ahead of first contact.
    if(a.punching&&!reaching)combatBlend=Math.max(combatBlend,THREE.MathUtils.smoothstep(p,0,punchProfile(a.punchKind).contactStart*.83));
    if(fighting&&!stanceEngaged)stanceChoice=a.punchSide||1;
    stanceEngaged=fighting;
    // Keep the planted fighting stance across alternating strikes.
    stanceLead+=(stanceChoice-stanceLead)*(1-Math.exp(-dt*7));
    const flex=combatBlend*(.32+pose.motion.extension*.48);
    skin.morphTargetInfluences[0]=maturity;skin.morphTargetInfluences[1]=flex+(1-combatBlend)*.1*walk;skin.morphTargetInfluences[2]=.5+pulse*.5;
    skin.morphTargetInfluences[3]=Number.isFinite(a.handGrip)?clamp(a.handGrip,0,1):mix(.20+.07*walk,throwing?.78:reaching?.32:1,combatBlend);
    coat.morphTargetInfluences.splice(0,4,...skin.morphTargetInfluences);
    bones[0].position.y+=bob-.012*maturity-landingDip-.045*dodge;
    bones[0].position.x+=Math.sin(gait)*.012*walk+idleSway*.009*(1-Math.min(1,walk))*(a.grounded?1:0);
    bones[0].rotation.z=Math.sin(gait)*.038*walk-turnLean*.075-idleSway*.012*(1-Math.min(1,walk));
    bones[1].rotation.x=.047*walk+.14*runBlend+pulse*.010+landingDip*.35;
    bones[2].rotation.y=Math.sin(gait)*.085*walk-turnLean*.055;
    bones[2].rotation.z=-Math.sin(gait)*.026*walk+idleSway*.016*(1-Math.min(1,walk));
    bones[4].rotation.x=-.031*walk-.08*runBlend-pulse*.006; bones[4].rotation.y=turnLean*.06;
    for(const [arm,forearm,side] of [[5,6,-1],[8,9,1]]) {
      const cycle=gait+(side===1?Math.PI:0),swing=Math.sin(cycle);
      bones[arm].rotation.x=-swing*(.49*walk+.13*runBlend)-.10+.065*maturity;
      bones[forearm].rotation.x=-.17-.5*runBlend-Math.max(0,swing)*.30*walk;
      bones[arm].rotation.z=-side*(.05+.04*maturity);
      // Rest/walk palms face the thighs and thumbs point forward. Spread roll
      // over forearm and wrist, twisting along the rest forearm axis (not a
      // global Euler Y, which moves the joint and contorts when swinging).
      const wristAxis=posePosition.copy(bones[forearm+1].position).normalize();
      const roll=side*(1.18+.18*walk);
      bones[forearm].quaternion.multiply(poseRotation.setFromAxisAngle(wristAxis,roll*.65));
      bones[forearm+1].quaternion.setFromAxisAngle(wristAxis,roll*.35);
      if(!a.grounded){bones[arm].rotation.x-=.35; bones[forearm].rotation.x-=.38;}
    }
    if(combatBlend>.001){
      for(const i of [0,1,2,4,5,6,7,8,9,10]){
        bones[i].quaternion.slerp(poseRotation.fromArray(pose.rotations[i]),combatBlend);
        bones[i].position.lerp(posePosition.fromArray(pose.positions[i]),combatBlend);
      }
      // Guard flinches the shoulders only when not swinging: active punch
      // hit detection and the entire upper-body pose stay synchronized.
      if(a.blocking&&!a.punching)bones[2].rotation.x+=.07;
    }
    // Jump staging: compress knees and coil arms before takeoff, then
    // extend and lead the airborne tuck with one knee. Landing uses the
    // measured falling velocity instead of a constant dip.
    const jumpPrep=a.jumpWindup>0?THREE.MathUtils.smoothstep(1-a.jumpWindup/Math.max(.001,a.jumpWindupDuration||.12),0,1):0;
    const takeoff=clamp((a.jumpTakeoff||0)/.18,0,1);
    if(!a.punching&&!reaching){
      if(jumpPrep){
        bones[0].position.y-=.16*jumpPrep;bones[1].rotation.x+=.27*jumpPrep;
        for(const i of [5,8]){bones[i].rotation.x+=.46*jumpPrep;bones[i+1].rotation.x-=.17*jumpPrep;}
      }else if(!a.grounded){
        const rise=clamp((a.vy||0)/Math.sqrt(9.81*a.height),-1,1);
        const descent=THREE.MathUtils.smoothstep(-rise,.18,.85);
        const tuck=(1-takeoff)*Math.max(.10,1-Math.abs(rise)*.34)*(1-descent);
        // Takeoff arms actively drive, one knee leads the arc, and late
        // descent unfolds the legs and opens the arms before ground contact.
        bones[1].rotation.x+=.17*tuck-.055*takeoff+.065*descent;
        for(const [i,side] of [[5,-1],[8,1]]){
          const lead=side===stanceChoice;
          bones[i].rotation.x-=.82*takeoff+(.28+(lead?.15:0))*tuck-.10*descent;
          bones[i].rotation.z-=side*.17*descent;
          bones[i+1].rotation.x-=.25*tuck+.13*takeoff;
        }
        bones[4].rotation.x-=.085*takeoff+.045*tuck;
      }else if(landing>0){
        // The combat blend can otherwise erase the impact compression left
        // over from A-pose locomotion. Restore only that lost portion.
        bones[0].position.y-=landingDip*combatBlend;
        bones[1].rotation.x+=.18*landingDip/.10;
        for(const i of [5,8]){bones[i].rotation.x+=.22*landingDip/.10;bones[i+1].rotation.x-=.14*landingDip/.10;}
      }
    }
    if(a.stompWindup>0&&!a.punching){
      bones[8].rotation.x-=.48*stompLift;
      bones[5].rotation.x+=.21*stompLift;
      bones[1].rotation.x-=.12*stompLift;
      bones[0].position.y-=.045*stompLift;
    }
    if(a.phase>0&&!a.punching){const impact=Math.sin(a.phase*Math.PI);bones[1].rotation.x+=impact*.20;bones[0].position.y-=impact*.06;}
    if(dodge&&!a.punching){
      const weight=dodgeWeight(dodgeDirection,dodge);
      bones[1].rotation.z+=weight.leanZ;bones[1].rotation.x+=weight.leanX;
      bones[2].rotation.y+=weight.twist;bones[0].position.y+=weight.hipY;
      bones[0].position.x+=weight.hipX;bones[0].position.z+=weight.hipZ;
      for(const [arm,side] of [[5,-1],[8,1]]){
        const asymmetry=dodgeDirection.x*side;
        bones[arm].rotation.x+=(-.14*dodgeDirection.z-.13*asymmetry)*dodge;
        bones[arm].rotation.z-=side*.12*dodge;
        bones[arm+1].rotation.x-=(.18+.07*asymmetry)*dodge;
      }
    }
    // Receiver: directional recoil through pelvis, spine and head. Keep
    // the exact authoritative fist pose during swept contact and don't
    // overwrite rock/grapple articulation. Head-only recoil is safe then.
    const activeContact=a.punching&&p>=punchProfile(a.punchKind).contactStart*.83&&p<=punchProfile(a.punchKind).contactEnd;
    if(reaction.active&&!a.dead&&!a.fallTime&&!a.swimming){
      bones[4].rotation.x+=reaction.headX;bones[4].rotation.z+=reaction.headZ;bones[4].rotation.y+=reaction.headY;
      if(!a.punching&&!reaching&&!a.grabbedBy){
        bones[0].position.x+=reaction.hipX;bones[0].position.y+=reaction.hipY;bones[0].position.z+=reaction.hipZ;
        bones[0].rotation.z+=reaction.spineZ*.23;bones[1].rotation.x+=reaction.spineX;bones[1].rotation.z+=reaction.spineZ;
        bones[2].rotation.y+=reaction.chestY;bones[2].rotation.x+=reaction.spineX*.22;
        if(!reaction.blocked){
          for(const [arm,side] of [[5,-1],[8,1]]){
            bones[arm].rotation.z-=side*.16*reaction.pulse;
            bones[arm].rotation.x-=.18*reaction.pulse+.09*side*reaction.x*reaction.pulse;
            bones[arm+1].rotation.x-=.16*reaction.pulse;
          }
        }else{
          // Compression is primarily solved by guard forearm IK. Shoulder
          // roll absorbs a glancing blow without dropping the compact guard.
          bones[2].rotation.z+=reaction.spineZ*.22;
        }
      }
    }else if(a.stagger>0&&!a.punching&&!a.fallTime){
      // Legacy fallback for non-strike stagger sources.
      bones[1].rotation.x-=Math.min(.12,a.stagger*.12);bones[4].rotation.x+=a.stagger*.08;
    }
    // The attacker carries momentum past contact, then actively brakes and
    // recoils to guard. These transforms start strictly after contactEnd;
    // the authoritative swept-fist path and timing remain intact.
    if(!reaching&&!activeContact&&!a.dead&&!a.fallTime){
      const follow=strikeFollowThrough(a,p,punchProfile(a.punchKind).contactEnd);
      if(follow){
        const side=a.punchSide||1,arm=side===1?8:5;
        bones[0].position.z+=.028*follow;bones[1].rotation.x+=.13*follow;
        bones[2].rotation.y-=side*.12*follow;bones[4].rotation.y+=side*.065*follow;
        bones[arm].rotation.x-=.12*follow;bones[arm+1].rotation.x+=.18*follow;
      }
    }
    // A dodge plants the destination foot, then draws the torso upright.
    // This visual recovery is not additional dodge time or invulnerability.
    if(evade.recovery&&!a.punching&&!reaching&&!a.swimming&&!a.dead&&!a.fallTime){
      bones[0].position.y-=.045*evade.recovery;
      bones[1].rotation.z+=dodgeDirection.x*.10*evade.recovery;
      bones[1].rotation.x-=dodgeDirection.z*.10*evade.recovery;
      for(const arm of [5,8])bones[arm+1].rotation.x-=.14*evade.recovery;
    }
    if(a.grabbedBy){bones[1].rotation.x-=.17;bones[5].rotation.x-=.57;bones[8].rotation.x-=.57;}
    const legTargets=[];
    if(!a.dead&&!a.fallTime)for(const [thigh,calf,foot,side] of [[11,12,13,-1],[14,15,16,1]]){
      let target=planted.active?{...planted.targets.find(t=>t.side===side)}:stepTarget(gait,side,walk,maturity,runBlend);
      const attack=attackFootTarget(side,stanceLead,pose.motion.extension,pose.motion.load);
      const stance=planted.active&&(planted.moving||a.lockPreparing)?0:combatBlend*(1-Math.min(.86,walk*.55));
      target.x=mix(target.x,attack.x,stance); target.z=mix(target.z,attack.z,stance);target.y=mix(target.y,attack.y,stance);
      target.toe=mix(target.toe,attack.toe,stance);
      target.yaw=(target.yaw??0)*(1-stance)+side*.17*stance;
      if(a.stompWindup>0&&side===-1&&!a.punching){target.y+=.24*stompLift;target.z+=.13*stompLift;target.toe-=.16*stompLift;}
      if(reaction.active&&!reaction.blocked&&!planted.active&&!a.punching&&!reaching&&!a.swimming){const catchStep=reactionCatchFoot(side,reaction);target.x+=catchStep.x;target.y+=catchStep.y;target.z+=catchStep.z;}
      if(dodge&&!a.punching){const step=dodgeFootTarget(side,dodgeDirection,dodge,dodgeProgress);target.x+=step.x;target.z+=step.z;target.y+=step.y;target.toe+=step.toe;}
      if(!a.grounded){
        const rise=clamp((a.vy||0)/Math.sqrt(9.81*a.height),-1,1),descent=THREE.MathUtils.smoothstep(-rise,.18,.85);
        const tuck=(1-takeoff)*Math.max(.10,1-Math.abs(rise)*.34)*(1-descent),lead=side===stanceChoice?1:0;
        target.x=side*(.13+.025*descent);
        target.y=.08+.10*tuck+.14*lead*tuck;
        target.z=.06*tuck+(lead?.16:-.095)*tuck-.075*takeoff+.035*descent;
        target.toe=.18*takeoff-.05*tuck;
      }
      if(a.grounded&&groundHeight){
        // The stationary guard may straddle a fresh crater. The old ankle-only
        // ±.14 clamp buried the entire foot if its rim was higher than the
        // actor center. Preserve authored heel pivot, but fit the sole to
        // local ground and raise the ankle as far as needed within leg reach.
        if(!planted.active){
          const c=Math.cos(a.yaw),s=Math.sin(a.yaw),wx=a.x+(c*target.x+s*target.z)*currentScale,wz=a.z+(-s*target.x+c*target.z)*currentScale;
          target.y+=clamp((groundHeight(wx,wz)-a.y)/currentScale,-.30,.50);
          if(!target.swing)target.toe+=footprintSlope(target,a,currentScale,groundHeight);
        }
        const support=footprintGroundSupport(target,a,currentScale,groundHeight);
        // Keep world plant X/Z, preserve airborne swing lifts and attack IK.
        // On extreme cliffs the leg can fold only so far; never change the
        // authoritative pelvis/fist path solely to chase a terrain sample.
        if(Number.isFinite(support))target.y=Math.max(target.y,Math.min(.59,support));
      }
      legTargets.push({thigh,calf,foot,target});
    }
    // Keep grounded legs within physical IK reach by dropping the torso
    // into a natural flexed-knee stance. Never move authoritative punch pose.
    if(a.grounded&&!a.punching&&planted.active){
      let drop=0;
      for(const {thigh,target} of legTargets){
        const hip=bones[thigh].position;
        const dx=target.x-bones[0].position.x-hip.x,dz=target.z-bones[0].position.z-hip.z;
        const maxY=Math.sqrt(Math.max(.05,.748*.748-dx*dx-dz*dz));
        drop=Math.max(drop,bones[0].position.y-target.y-maxY);
      }
      bones[0].position.y-=clamp(drop,0,.22);
    }
    for(const {thigh,calf,foot,target} of legTargets)solveLeg(thigh,calf,foot,target);
    // Deep water has a real buoyant stroke instead of upright walking.
    // Punches, blocks, grabs, airborne and fall poses keep their authoritative rig.
    if(a.swimming&&a.grounded&&!a.punching&&!a.blocking&&!a.grabTarget&&!a.grabbedBy&&!a.stompWindup&&!a.dead&&!a.fallTime){
      const stroke=(a.swimPhase||0)+((a.waterSpeed||0)<.2?time*.75:0);
      const swimBlend=clamp((a.waterSpeed||0)/Math.max(1,Math.sqrt(scale)*3),.18,1);
      root.rotation.set(1.02,a.yaw,0,'YXZ');root.position.y=.45-a.height*.46+Math.sin(stroke*2)*a.height*.012;
      bones[0].rotation.x=-.06; bones[1].rotation.x=-.16; bones[2].rotation.x=-.13;bones[4].rotation.x=-.24;
      for(const [side,arm,fore,thigh,calf] of [[-1,5,6,11,12],[1,8,9,14,15]]){
        const wave=Math.sin(stroke+side*Math.PI*.5);bones[arm].rotation.set(-.75+wave*.75*swimBlend,0,side*.45);bones[fore].rotation.x=-.33-.46*Math.max(0,-wave);
        bones[thigh].rotation.x=wave*.34*swimBlend;bones[calf].rotation.x=.31+.26*Math.max(0,-wave);
      }
    }
    if(a.fallTime>0&&!activeContact){const fall=Math.sin(Math.min(1,a.fallTime/1.4)*Math.PI)*.58;const dir=localDodgeDirection(Math.sin(a.fallYaw||0),Math.cos(a.fallYaw||0),a.yaw);root.rotation.set(dir.z*fall,a.yaw,-dir.x*fall,'YXZ');bones[12].rotation.x+=.7;bones[15].rotation.x+=.7;bones[5].rotation.x=-1;bones[8].rotation.x=-1;}
    if(a.dead){const p=clamp(a.deadTime/.95,0,1);root.rotation.y=a.fallYaw;root.rotation.x=p*1.25;root.position.y+=a.height*.08*p;bones[0].position.y-=p*.15;bones[12].rotation.x=p*.6;bones[15].rotation.x=p*.6;}
    if(a.dead||a.fallTime)for(const [thigh,calf,foot] of [[11,12,13],[14,15,16]])bones[foot].rotation.x=-bones[thigh].rotation.x-bones[calf].rotation.x;
    // A slight blink, a focused brow during attacks, a relaxed default face.
    const blinkPhase=((time+(Number(color)||0)*.371)%4.3+4.3)%4.3;
    const blink=blinkPhase<.17?Math.sin(Math.PI*blinkPhase/.17):0;
    face.setExpression(Math.max(blink,reaction.active?Math.min(.8,reaction.pulse*.8):0),Math.max(combatBlend*.75,reaction.active?reaction.pulse:0));
    root.updateMatrixWorld(true);
  };
  model.dispose=()=>{clearDecor();skin.skeleton.dispose();face.dispose();root.traverse(o=>{if(o.isMesh&&o!==skin&&o!==coat&&!o.userData.referenceFace)o.geometry.dispose();});};
  return model;
}
