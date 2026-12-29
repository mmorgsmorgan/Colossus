import * as THREE from 'three';
import {SIZE,HALF,hash8,clamp} from './terrain.js';

// The landscape and props share the same limited cel palette. The lookup
// controls diffuse lighting only: geometry, shadows and simulation are intact.
let toneRamp;
export function toonRamp(){
  if(!toneRamp){
    toneRamp=new THREE.DataTexture(new Uint8Array([74,74,74,255,144,144,144,255,207,207,207,255,250,250,250,255]),4,1,THREE.RGBAFormat);
    toneRamp.magFilter=toneRamp.minFilter=THREE.NearestFilter;
    toneRamp.generateMipmaps=false;
    toneRamp.needsUpdate=true;
  }
  return toneRamp;
}
export function paintedMaterial(options={}){
  return new THREE.MeshToonMaterial({gradientMap:toonRamp(),...options});
}

// World-relative, seeded pigment. This is not a pasted photograph: each texel
// is derived from the authoritative biome and elevation, independent of peers.
const INK_PALETTE=[
  [29,92,132],[42,126,158],[66,167,179],[123,205,199],
  [236,219,169],[210,185,133],[127,165,85],[94,140,82],
  [158,184,99],[77,127,84],[57,105,74],[44,83,68],
  [173,153,137],[134,121,116],[203,183,151],[238,243,244],[188,211,222]
];
export function illustratedTerrainPixels(world,res=1024){
  const data=new Uint8Array(res*res*4),step=SIZE/res;
  for(let z=0;z<res;z++)for(let x=0;x<res;x++){
    const ix=Math.min(SIZE-1,Math.floor(x*step)),iz=Math.min(SIZE-1,Math.floor(z*step));
    const o=iz*SIZE+ix,m=world.materials[o],c=INK_PALETTE[m]||INK_PALETTE[6],h=world.heights[o];
    const right=world.heights[iz*SIZE+Math.min(SIZE-1,ix+1)],bottom=world.heights[Math.min(SIZE-1,iz+1)*SIZE+ix];
    // The terrace break is a thin, restrained ink edge rather than a
    // wireframe. At human height the short strokes read as brush texture.
    const steep=Math.max(Math.abs(h-right),Math.abs(h-bottom));
    const line=m>=4&&steep>1.5?.83:1;
    const coarse=hash8(Math.floor(ix/10)+Math.floor(iz/7)*233),grain=(hash8(o)-128)*.035;
    const wash=(coarse-128)*.055+Math.sin((ix+iz*.35)*.38)*1.4;
    const hatch=m>=4&&((ix+2*iz)%17===0)&&coarse<70?-4.5:0;
    const k=(z*res+x)*4;
    for(let i=0;i<3;i++)data[k+i]=clamp(c[i]*line+wash+grain+hatch,0,255);
    data[k+3]=255;
  }
  return data;
}

function colorAttr(geo,color){
  const c=new THREE.Color(color),n=geo.attributes.position.count,a=new Float32Array(n*3);
  for(let i=0;i<n;i++)a.set([c.r,c.g,c.b],i*3);
  geo.setAttribute('color',new THREE.BufferAttribute(a,3));return geo;
}
function box(w,h,d,x,y,z,color){
  const geo=new THREE.BoxGeometry(w,h,d);geo.translate(x,y,z);return colorAttr(geo.toNonIndexed(),color);
}
function combine(parts){
  const positions=[],normals=[],colors=[];
  for(const p of parts){
    positions.push(...p.attributes.position.array);
    normals.push(...p.attributes.normal.array);
    colors.push(...p.attributes.color.array);
    p.dispose();
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return geo;
}

export function gabledRoof(w,d,h){
  const x=w*.57,z=d*.57;
  const p=[[-x,0,-z],[x,0,-z],[0,h,-z],[-x,0,z],[x,0,z],[0,h,z]];
  const faces=[[0,1,2],[3,5,4],[0,2,5],[0,5,3],[1,4,5],[1,5,2],[0,3,4],[0,4,1]];
  const vertices=[];for(const f of faces)for(const i of [f[0],f[2],f[1]])vertices.push(...p[i]);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.computeVertexNormals();return geo;
}
function outlinePositions(mesh,into){
  const g=new THREE.EdgesGeometry(mesh.geometry,22);
  mesh.updateMatrix();const p=g.attributes.position;
  const v=new THREE.Vector3();
  for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).applyMatrix4(mesh.matrix);into.push(v.x,v.y,v.z);}
  g.dispose();
}
const detailMat=paintedMaterial({vertexColors:true});
const inkLine=new THREE.LineBasicMaterial({color:0x3c4857,transparent:true,opacity:.63,depthWrite:false});
const trimColor=0x566471;
export function createHomeDetails(b,wall,roof){
  const w=b.w,d=b.d,h=b.h,z=d*.5+.018,x=w*.5+.018;
  const parts=[];
  // Windows, painted shutters, lintels, door and beams are a single coloured
  // geometry, not many meshes. All are attached to the destruction group.
  parts.push(box(.75,1.55,.06,0,.775,z,0x344d67));
  parts.push(box(.95,.14,.13,0,1.61,z+.04,0xc6a575));
  parts.push(box(.09,.12,.08,.23,.8,z+.06,0xefc16d));
  function windowFront(px,py,zz){
    parts.push(box(.79,1.00,.06,px,py,zz,trimColor));
    parts.push(box(.60,.81,.075,px,py,zz+.035,0x386d84));
    parts.push(box(.065,.81,.078,px,py,zz+.075,0xe0b87e),box(.60,.065,.078,px,py,zz+.075,0xe0b87e));
    parts.push(box(.18,1.06,.04,px-.49,py,zz,0x738c95),box(.18,1.06,.04,px+.49,py,zz,0x738c95));
  }
  for(const side of [-1,1])windowFront(side*w*.28,h*.64,z);
  for(const side of [-1,1]){
    const xx=side*x;
    parts.push(box(.055,.92,.76,xx,h*.65,0,trimColor));
    parts.push(box(.085,.73,.6,xx+side*.025,h*.65,0,0x386d84));
    parts.push(box(.09,.73,.075,xx+side*.06,h*.65,0,0xe0b87e));
  }
  // Tapered fascia and corner beams make the shape read as a real building.
  parts.push(box(w+.15,.16,.09,0,h-.14,z,0x6f7780));
  parts.push(box(w+.15,.14,.09,0,h*.09,z,0xb3a08b));
  for(const side of [-1,1])parts.push(box(.13,h*.91,.09,side*(w*.5-.08),h*.47,z,0x747b83));
  const facade=new THREE.Mesh(combine(parts),detailMat);facade.receiveShadow=true;
  const lines=[];outlinePositions(wall,lines);outlinePositions(roof,lines);
  // Timber crossbars and roof ribs: lightly inked lines at near distance.
  for(let i=-2;i<=2;i++){
    const rz=d*i*.21;lines.push(-w*.57,h+.012,rz,0,h+h*.31+.012,rz,0,h+h*.31+.012,rz,w*.57,h+.012,rz);
  }
  const lineGeo=new THREE.BufferGeometry();lineGeo.setAttribute('position',new THREE.Float32BufferAttribute(lines,3));
  const outline=new THREE.LineSegments(lineGeo,inkLine);outline.renderOrder=3;
  return {facade,outline};
}

// Screen resolution changes slowly under sustained load, never every frame.
export class AdaptiveResolution{
  constructor(renderer,quality='high'){
    this.renderer=renderer;this.quality=quality;this.seconds=0;this.frames=0;this.slow=0;this.fast=0;
    this.configure(quality);
  }
  configure(quality){
    this.quality=quality;this.seconds=0;this.frames=0;this.slow=0;this.fast=0;
    this.apply(this.ceiling());
  }
  ceiling(){
    const q=this.quality,cap=q==='low'?.76:q==='balanced'?1:1.5;
    const target=q==='low'?720000:q==='balanced'?1350000:2350000;
    return Math.max(.5,Math.min(cap,window.devicePixelRatio||1,Math.sqrt(target/Math.max(1,window.innerWidth*window.innerHeight))));
  }
  apply(ratio){
    this.ratio=ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(window.innerWidth,window.innerHeight);
  }
  resize(){this.apply(Math.max(.48,Math.min(this.ratio,this.ceiling())));}
  sample(elapsed){
    if(!(elapsed>0&&elapsed<=.2))return false;
    this.seconds+=elapsed;this.frames++;
    if(this.seconds<2)return false;
    const fps=this.frames/this.seconds,goal=this.quality==='low'?30:50,ceil=this.ceiling();
    this.seconds=0;this.frames=0;
    this.slow=fps<goal*.86?this.slow+1:0;
    this.fast=fps>goal*1.04?this.fast+1:0;
    let next=this.ratio;
    if(this.slow>=2){next=Math.max(this.quality==='low'?.50:.67,this.ratio*.86);this.slow=0;this.fast=0;}
    if(this.fast>=4){next=Math.min(ceil,this.ratio+.075);this.fast=0;}
    next=Math.max(.48,Math.min(next,ceil));
    if(Math.abs(next-this.ratio)<.025)return false;
    this.apply(next);return true;
  }
}
