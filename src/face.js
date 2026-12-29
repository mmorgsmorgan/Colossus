import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {FUR_COLOR} from './appearance.js';

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
// A single convex eye surface holds the sclera, pupils, iris, lids and glints.
// Painting these analytic contours on the same dome removes the prior stack
// of six almost-coplanar meshes and the lid morph's sphere-intersecting chord.
function surfaceGeometry(points,indices,uv){
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}
function eyeDome(eye){
  const positions=[eye.x,eye.y,eye.z+eye.rz],uv=[.5,.5],indices=[],segments=48,rings=12;
  for(let ring=1;ring<=rings;ring++)for(let i=0;i<segments;i++){
    const angle=i/segments*Math.PI*2,r=Math.sin(ring/rings*Math.PI*.5),u=Math.cos(angle)*r,v=Math.sin(angle)*r;
    positions.push(eye.x+eye.rx*u,eye.y+eye.ry*v,eye.z+eye.rz*Math.sqrt(Math.max(0,1-r*r)));uv.push(.5+u*.5,.5+v*.5);
    const next=(i+1)%segments;
    if(ring===1)indices.push(0,1+i,1+next);
    else{const a=1+(ring-2)*segments+i,b=1+(ring-1)*segments+i,c=1+(ring-2)*segments+next,d=1+(ring-1)*segments+next;indices.push(a,b,c,b,d,c);}
  }
  return surfaceGeometry(positions,indices,uv);
}
export function eyeAperture(u,v,blink){
  const upper=(.06+.28*u*u)*(1-blink)+(-.81+.16*u*u)*blink;
  const lower=-.82+.16*u*u;
  return Number(v<=upper&&v>=lower);
}
function animatedEyeMaterial(materials){
  const original=materials.eye,material=original.clone();
  const uniforms={uEyeBlink:{value:0},uEyeSkin:{value:new THREE.Color(0x538dcc)},uEyeWhite:{value:new THREE.Color(0xf8f5ea)},uEyeIris:{value:new THREE.Color(0x263c58)},uEyeInk:{value:new THREE.Color(0x10243a)}};
  const updatePalette=palette=>{
    uniforms.uEyeSkin.value.copy(palette.face.color||new THREE.Color(0x538dcc));
    uniforms.uEyeWhite.value.copy(palette.eye.color||new THREE.Color(0xf8f5ea));
    uniforms.uEyeIris.value.copy(palette.iris.color||new THREE.Color(0x263c58));
    uniforms.uEyeInk.value.copy(palette.dark.color||new THREE.Color(0x10243a));
  };
  updatePalette(materials);
  material.onBeforeCompile=shader=>{
    original.onBeforeCompile?.(shader);
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader='varying vec2 vEyeCoord;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvEyeCoord = uv * 2.0 - 1.0;');
    shader.fragmentShader='varying vec2 vEyeCoord; uniform float uEyeBlink; uniform vec3 uEyeSkin,uEyeWhite,uEyeIris,uEyeInk;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float ex = vEyeCoord.x, ey = vEyeCoord.y;
      float upper = mix(0.06+0.28*ex*ex,-0.81+0.16*ex*ex,uEyeBlink);
      float lower = -0.82+0.16*ex*ex;
      float aa = max(0.012,fwidth(ey)*0.70);
      float aperture = smoothstep(lower-aa,lower+aa,ey)*(1.0-smoothstep(upper-aa,upper+aa,ey));
      float irisDist = length(vec2(ex, (ey+0.14)*0.74));
      vec3 iris = mix(uEyeIris, uEyeInk, smoothstep(0.55,0.69,irisDist)*0.78);
      vec3 eyeball = mix(iris,uEyeWhite,smoothstep(0.65-aa,0.68+aa,irisDist));
      eyeball = mix(uEyeInk,eyeball,smoothstep(0.43-aa,0.45+aa,irisDist));
      float glint = 1.0-smoothstep(0.095-aa,0.095+aa,length(vec2(ex+0.16,ey-0.02)));
      float spark = 1.0-smoothstep(0.039-aa,0.039+aa,length(vec2(ex-0.15,ey+0.33)));
      eyeball = mix(eyeball,uEyeWhite,max(glint,spark*0.85));
      vec3 lidColor = uEyeSkin*(0.90+0.10*smoothstep(upper,0.98,ey));
      vec3 eyeColor = mix(lidColor,eyeball,aperture);
      float seam = 1.0-smoothstep(0.012,0.055+aa,min(abs(ey-upper),abs(ey-lower)));
      float boundary = 1.0-smoothstep(0.92-aa,0.985+aa,length(vEyeCoord));
      diffuseColor.rgb = mix(uEyeInk,mix(eyeColor,uEyeInk,seam*0.78),boundary);
    `);
  };
  material.customProgramCacheKey=()=>'colossus-single-layer-eye-v2';
  return {material,uniforms,updatePalette};
}
function frameFur(detail){
  const positions=[],colors=[],uv=[],indices=[];let seed=4751;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  function tuft(root,across,tip,width,rise,keep=true){
    const start=positions.length/3,shade=.85+random()*.15;if(!keep)return;
    for(const [side,t,z] of [[-.4,0,0],[.4,0,0],[-.5,.45,rise],[.5,.45,rise],[0,1,rise*.25]]){
      positions.push(root[0]+across[0]*width*side+(tip[0]-root[0])*t,root[1]+across[1]*width*side+(tip[1]-root[1])*t,root[2]+(tip[2]-root[2])*t+z);
      colors.push(...FUR_COLOR.map(value=>value*shade));uv.push(side+.5,t);
    }
    for(const [a,b,c] of [[start,start+1,start+2],[start+1,start+3,start+2],[start+2,start+3,start+4]]){
      const normalZ=(positions[b*3]-positions[a*3])*(positions[c*3+1]-positions[a*3+1])-(positions[b*3+1]-positions[a*3+1])*(positions[c*3]-positions[a*3]);
      indices.push(...(normalZ>=0?[a,b,c]:[a,c,b]));
    }
  }
  const crown=44,sides=36,beard=48,keep=i=>detail!=='low'||i%2===0;
  for(let i=0;i<crown;i++){
    const x=(random()-.5)*.17,y=.164+.019*Math.sqrt(Math.max(0,1-(x/.09)**2))+random()*.008,z=.012+random()*.062;
    tuft([x,y,z],[1,0],[x+Math.sign(x)*.012+(random()-.5)*.018,y+.022+random()*.030,z-.012],.024+random()*.013,.012,keep(i));
  }
  for(const side of [-1,1])for(let i=0;i<sides;i++){
    const y=-.009+random()*.185,x=side*(.080+random()*.013),z=.017+random()*.055;
    tuft([x,y,z],[side*.88,.35],[x+side*(.012+random()*.021),y-.035-random()*.036,z+.005],.023+random()*.016,.014,keep(i));
  }
  for(let i=0;i<beard;i++){
    const x=(random()-.5)*.145,y=-.024+random()*.017,z=.084-Math.abs(x)*.34+random()*.018;
    tuft([x,y,z],[1,0],[x*1.06+(random()-.5)*.011,y-.035-random()*.036,z-.007],.025+random()*.016,.012,keep(i));
  }
  const geometry=surfaceGeometry(positions,indices,uv);geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.computeBoundingSphere();return geometry;
}

// Facial surfaces use the existing head bone and material lighting. Their
// geometry is merged by material to keep the larger eyes and fur frame cheap.
export function createFace(materials){
  const source=new THREE.Group(),eyeStyle=animatedEyeMaterial(materials);
  const morph=(part,target,key)=>{
    const a=part.geometry.attributes.position.array,b=target.attributes.position.array;
    if(a.length===b.length)part.userData[key]=new Float32Array(b.map((v,i)=>v-a[i]));
    target.dispose();
  };
  function mesh(parent,geometry,material,position=[0,0,0],scale=[1,1,1]){
    const part=new THREE.Mesh(geometry,material);part.position.fromArray(position);part.scale.fromArray(scale);parent.add(part);return part;
  }
  const oval=(parent,position,size,material)=>mesh(parent,new THREE.SphereGeometry(1,24,16),material,position,size);
  function tube(points,radius){
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(point=>new THREE.Vector3(...point))),40,radius,8,false);
  }
  function line(parent,points,radius,material){return mesh(parent,tube(points,radius),material);}
  oval(source,[0,.106,.058],[.088,.073,.044],materials.face);
  oval(source,[0,.145,-.030],[.105,.061,.089],materials.muzzle);
  oval(source,[0,-.008,.074],[.080,.047,.050],materials.muzzle);
  for(const side of [-1,1]){
    const eye={x:side*.042,y:.090,z:.107,rx:.035,ry:.026,rz:.026};
    oval(source,[eye.x,.095,.073],[.043,.039,.030],materials.face);
    mesh(source,eyeDome(eye),eyeStyle.material);
    const brow=line(source,[[side*.014,.139,.094],[side*.040,.146,.101],[side*.066,.141,.091]],.0019,materials.dark);
    morph(brow,tube([[side*.014,.128,.100],[side*.040,.142,.102],[side*.066,.149,.091]],.002),'focus');
    const ear=new THREE.Group();ear.position.set(side*.108,.090,.045);ear.rotation.y=side*.18;source.add(ear);
    oval(ear,[0,0,0],[.031,.040,.020],materials.face);
    oval(ear,[0,0,.020],[.021,.028,.008],materials.dark);
    
  }
  oval(source,[0,.046,.123],[.022,.018,.023],materials.face);
  for(const side of [-1,1]){
    oval(source,[side*.015,.042,.132],[.012,.012,.015],materials.face);
    oval(source,[side*.012,.036,.145],[.0055,.0032,.0028],materials.dark);
  }
  const upper=[[-.061,.020,.116],[-.048,.011,.137],[-.022,.011,.146],[0,.013,.149],[.022,.011,.146],[.048,.011,.137],[.061,.020,.116]];
  const lower=[[-.061,.015,.116],[-.044,-.007,.135],[-.018,-.012,.146],[.012,-.011,.147],[.042,-.007,.135],[.061,.015,.116]];
  line(source,upper,.011,materials.face);line(source,lower,.0105,materials.face);
  for(const side of [-1,1])oval(source,[side*.061,.018,.116],[.011,.011,.011],materials.face);
  line(source,[[-.063,.019,.125],[-.043,.002,.147],[0,.001,.159],[.043,.002,.147],[.063,.019,.125]],.0018,materials.dark);

  source.updateMatrixWorld(true);const batches=new Map();
  source.traverse(part=>{if(!part.isMesh)return;
    const geometry=part.geometry.clone().applyMatrix4(part.matrixWorld),length=geometry.attributes.position.array.length;
    geometry.morphTargetsRelative=true;
    geometry.morphAttributes.position=['focus'].map(key=>new THREE.Float32BufferAttribute(part.userData[key]||new Float32Array(length),3));
    if(!batches.has(part.material))batches.set(part.material,[]);batches.get(part.material).push(geometry);part.geometry.dispose();
  });
  const root=new THREE.Group();root.name='reference-face';
  const parts=[];
  for(const [material,geometries] of batches){
    const geometry=mergeGeometries(geometries);
    // BufferGeometryUtils merges the attributes, but does not propagate the
    // morphTargetsRelative property. These targets are DISPLACEMENTS, not
    // absolute positions. Treating zero deltas as absolute targets shrinks
    // the entire face into the skull as the combat expression increases.
    const hasFocus=geometry.morphAttributes.position?.[0]?.array.some(value=>Math.abs(value)>1e-8);
    if(hasFocus)geometry.morphTargetsRelative=true;
    else delete geometry.morphAttributes.position;
    geometries.forEach(item=>item.dispose());geometry.computeBoundingSphere();
    const part=new THREE.Mesh(geometry,material);part.castShadow=material!==eyeStyle.material;part.frustumCulled=false;part.userData.referenceFace=true;root.add(part);
    parts.push({part,key:material===eyeStyle.material?'analyticEye':Object.keys(materials).find(k=>materials[k]===material)});
  }
  const highFur=frameFur('high'),lowFur=frameFur('low'),frame=new THREE.Mesh(highFur,materials.coat);frame.name='face-fur-frame';frame.userData.referenceFace=true;frame.frustumCulled=false;root.add(frame);
  let quality='high';
  return {root,frame,eyeBlink:eyeStyle.uniforms.uEyeBlink,
    setExpression:(blink=0,focus=0)=>{eyeStyle.uniforms.uEyeBlink.value=clamp(blink,0,1);for(const {part} of parts)if(part.morphTargetInfluences)part.morphTargetInfluences[0]=clamp(focus,0,1);},
    setPalette:palette=>{for(const {part,key} of parts)if(key!=='analyticEye'&&palette[key])part.material=palette[key];frame.material=palette.coat;eyeStyle.updatePalette(palette);},
    setQuality:next=>{if(next!==quality){quality=next;frame.geometry=quality==='low'?lowFur:highFur;}},
    dispose:()=>{const geometries=new Set([highFur,lowFur,...root.children.map(part=>part.geometry)]);geometries.forEach(geometry=>geometry.dispose());eyeStyle.material.dispose();}
  };
}
