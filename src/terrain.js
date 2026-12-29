import {impactProfile} from './impact-profile.js';
// Adapted from the shared Forge fighter scene's seeded, six-octave island
// generator. The elevation histogram, terraces, biomes and forest sampling
// are preserved; trees are separate objects so they can bend and fall.
export const SIZE = 2048;
export const HALF = SIZE / 2;
export const GRID = 512;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function random(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash8(o) {
  let h = Math.imul(o ^ (o >>> 13), 0x5bd1e995);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return (h >>> 24) & 255;
}
export function addOctave(field, n, cell, amp, rnd) {
  const P = n / cell, lat = new Float32Array(P * P);
  for (let i = 0; i < lat.length; i++) lat[i] = rnd();
  const x0 = new Int32Array(n), x1 = new Int32Array(n), tx = new Float32Array(n);
  for (let x = 0; x < n; x++) {
    const g = x / cell, i = Math.floor(g), f = g - i;
    x0[x] = i % P; x1[x] = (i + 1) % P; tx[x] = f * f * (3 - 2 * f);
  }
  for (let y = 0; y < n; y++) {
    const ra = x0[y] * P, rb = x1[y] * P, ty = tx[y], row = y * n;
    for (let x = 0; x < n; x++) {
      const a0 = lat[ra + x0[x]], b0 = lat[rb + x0[x]];
      const va = a0 + (lat[ra + x1[x]] - a0) * tx[x];
      const vb = b0 + (lat[rb + x1[x]] - b0) * tx[x];
      field[row + x] += amp * (va + (vb - va) * ty);
    }
  }
}
function normalise(field) {
  let mn = Infinity, mx = -Infinity;
  for (const v of field) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
  const k = 1 / (mx - mn || 1);
  for (let i = 0; i < field.length; i++) field[i] = (field[i] - mn) * k;
}
export const BIOMES = [[39,91,120],[43,116,147],[67,151,174],[116,193,195],[216,204,162],[200,184,137],[93,137,66],[70,118,53],[117,156,82],[60,104,51],[49,90,45],[38,70,41],[139,132,112],[117,110,99],[163,151,129],[224,232,221],[190,207,203]];
export function generateTerrain(seed = 7, land = 0.33, progress = () => {}) {
  const N = SIZE, NM = N - 1, rnd = random(seed * 7919 + 13);
  // Advance the exact noise prelude used by the original scene.
  for (let i = 0; i < 256 * 256; i++) rnd();
  const E = new Float32Array(N * N);
  let octave=0;
  for (const [cell, amp] of [[512,.55],[256,1],[128,.5],[64,.25],[32,.11],[16,.05]]) {progress(`Shaping islands · ${++octave} of 6`);addOctave(E,N,cell,amp,rnd);}
  normalise(E);
  const bins = new Uint32Array(1024);
  for (const e of E) bins[(e * 1023) | 0]++;
  let acc = 0, sea = 1, target = (1 - clamp(land,.02,.9)) * E.length;
  for (let b = 0; b < 1024; b++) { acc += bins[b]; if (acc >= target) { sea = (b+1)/1023; break; } }
  progress('Carving beaches and mountain terraces…');
  const heights = new Float32Array(N*N), materials = new Uint8Array(N*N), deformation = new Float32Array(N*N);
  const SAND = .012, span = Math.max(.05,1-sea-SAND);
  for (let y = 0; y < N; y++) {
    const row = y*N, rowNW = ((y-2)&NM)*N, rowSE = ((y+2)&NM)*N;
    for (let x = 0; x < N; x++) {
      const o = row+x, hs = hash8(o), d = E[o]-sea;
      if (d < 0) {
        const dd = -d + (hs-128)*.00004;
        materials[o] = dd>.07?0:dd>.03?1:dd>.008?2:3;
        heights[o] = -Math.max(.8, -d*170);
      } else if (d < SAND) { materials[o]=hs<34?5:4; heights[o]=.9; }
      else {
        const hr = (d-SAND)/span;
        let lv = hr<.5?1+((hr*16)|0):hr<.78?9+(((hr-.5)/.07)|0):13+(((hr-.78)/.09)|0);
        lv=Math.min(15,lv);
        heights[o]=(lv<=8?lv*2:16+(lv-8)*3)*1.75;
        const g = E[rowNW+((x-2)&NM)]-E[rowSE+((x+2)&NM)], lit=g<-.007, shaded=g>.007;
        materials[o]=lv>=13?(shaded?16:15):lv>=9?(lit?14:shaded?13:hs<26?13:12):(lit?8:shaded?7:hs<22?7:hs>240?8:6);
      }
    }
  }
  progress('Growing forests…');
  const world = { seed, heights, materials, deformation, trees:[], buildings:[], rocks:[], villages:[], coast:null, spawn:null };
  let treeId=0;
  // Preserve the original spatial forest distribution, with full-sized trees.
  for (let gy=0;gy<N;gy+=5) for(let gx=0;gx<N;gx+=5) {
    const hs=hash8(gy*977+gx*131+7), cx=(gx+(hs&3))&NM, cy=(gy+((hs>>2)&3))&NM, o=cy*N+cx;
    if (materials[o]<6||materials[o]>8||heights[o]>24.5) continue;
    const f=E[(((cy+613)&NM)*N)+((N-1-cx+911)&NM)], pr=(f-sea)*30;
    if(pr<=0||pr*255<hash8(o+99))continue;
    if (hash8(o+101)>125) continue;
    world.trees.push({id:`t${treeId++}`,x:cx-HALF,z:cy-HALF,y:heights[o],size:7+(hs/255)*8,kind:hs%3,health:1});
  }
  // Settlements occupy broad grass terraces, with a coast and mountains nearby.
  progress('Building settlements…');
  const vr=random(seed*173+43);
  const candidate=[];
  for(let i=0;i<12000;i++) {
    const x=vr()* (SIZE-180)-HALF+90,z=vr()*(SIZE-180)-HALF+90,h=heightAt(world,x,z),m=materialAt(world,x,z);
    if(m<6||m>8||h>25)continue;
    let spread=0;
    for(let a=0;a<8;a++)spread=Math.max(spread,Math.abs(heightAt(world,x+Math.cos(a)*28,z+Math.sin(a)*28)-h));
    if(spread>4)continue;
    if(candidate.some(p=>Math.hypot(x-p.x,z-p.z)<200))continue;
    candidate.push({x,z,y:h}); if(candidate.length>=9)break;
  }
  let bid=0;
  for(let vi=0;vi<candidate.length;vi++) {
    const v={...candidate[vi],name:['Hearthvale','Stonehaven','Eastmere','Highwater','Greywood','Lowhill','Willowmere','Saltwick','Northfold'][vi]};
    world.villages.push(v);
    for(let i=0;i<20;i++) {
      const ang=i*2.39996, radius=14+Math.sqrt(i)*9,x=v.x+Math.cos(ang)*radius,z=v.z+Math.sin(ang)*radius,h=heightAt(world,x,z);
      if(materialAt(world,x,z)<4||Math.abs(h-v.y)>7)continue;
      const size=3.2+vr()*2.5;
      world.buildings.push({id:`b${bid++}`,x,z,y:h,w:size,d:size*(.8+vr()*.7),h:4+vr()*4,angle:vr()*Math.PI,kind:vr()>.85?'tower':'house',health:1});
    }
  }
  const first=world.villages[0]||{x:0,z:0,y:10};
  // Settlements have level foundations. Preserve the surrounding terraces.
  for(const v of world.villages) {
    const cx=Math.round(v.x+HALF),cz=Math.round(v.z+HALF);
    for(let dz=-19;dz<=19;dz++)for(let dx=-19;dx<=19;dx++) {
      const x=cx+dx,z=cz+dz;if(x<0||z<0||x>=SIZE||z>=SIZE)continue;
      const distance=Math.hypot(dx,dz),weight=clamp((19-distance)/6,0,1),o=z*SIZE+x;
      heights[o]+=(v.y-heights[o])*weight;
    }
  }
  let spawn={x:first.x+6,z:first.z+8};
  if(materialAt(world,spawn.x,spawn.z)<4) {
    for(let i=0;i<SIZE*SIZE;i+=97)if(materials[i]>=6&&materials[i]<=8){spawn={x:i%SIZE-HALF,z:(i/SIZE|0)-HALF};break;}
  }
  spawn.y=heightAt(world,spawn.x,spawn.z);world.spawn=spawn;
  // Clear a small plaza so a human starts in a readable, navigable place.
  world.trees=world.trees.filter(t=>Math.hypot(t.x-spawn.x,t.z-spawn.z)>16&&!world.buildings.some(b=>Math.hypot(t.x-b.x,t.z-b.z)<b.w+1));
  let bestCoast=Infinity;
  for(let y=0;y<SIZE;y+=8)for(let x=0;x<SIZE;x+=8) {
    const o=y*SIZE+x;
    if(materials[o]!==4)continue;
    const d=Math.hypot(x-HALF-spawn.x,y-HALF-spawn.z);
    if(d<bestCoast&&materialAt(world,x-HALF+12,y-HALF)<4){bestCoast=d;world.coast={x:x-HALF,z:y-HALF,y:.9};}
  }
  world.coast ||= {...spawn};
  for(let i=0;i<340;i++) {
    const x=vr()*SIZE-HALF,z=vr()*SIZE-HALF,m=materialAt(world,x,z);
    if(m<4)continue;
    world.rocks.push({id:`r${i}`,x,z,y:heightAt(world,x,z),size:.45+vr()*1.9,kind:i%4});
  }
  world.watchpost=placeWatchpost(world);
  return world;
}

function placeWatchpost(world) {
  const start=world.spawn;
  const open=(x,z)=>materialAt(world,x,z)>=4&&!world.buildings.some(b=>Math.hypot(x-b.x,z-b.z)<Math.max(b.w,b.d)*.7+1.7);
  for(const length of [44,38,32])for(let i=0;i<24;i++){
    const angle=i*Math.PI/12,dx=Math.sin(angle),dz=-Math.cos(angle);
    const at=(forward,side=0)=>{
      const x=start.x+dx*forward-dz*side,z=start.z+dz*forward+dx*side;
      return {x,z,y:heightAt(world,x,z)};
    };
    let previous=start,clear=true;
    for(let forward=2;forward<=length;forward+=2){
      const next=at(forward);
      if(!open(next.x,next.z)||Math.abs(next.y-previous.y)>1.6){clear=false;break;}
      previous=next;
    }
    if(!clear)continue;
    const supply=[at(2),at(7,3),at(12,-3),at(18,3)].filter(p=>open(p.x,p.z));
    for(const [index,point] of supply.entries())world.rocks.push({id:`r-watch-${index}`,...point,size:[1,1.1,1.65,1.9][index],kind:2,supply:true});
    return {start,ward:at(17),gate:at(length),yaw:Math.atan2(dx,dz)};
  }
  return null;
}
export function indexAt(x,z) { return clamp(Math.round(z+HALF),0,SIZE-1)*SIZE+clamp(Math.round(x+HALF),0,SIZE-1); }
export function materialAt(w,x,z){return w.materials[indexAt(x,z)];}
export function heightAt(w,x,z) {
  // Match the exact triangles rendered at terrace edges, including impacts.
  const step=SIZE/GRID,gx=clamp(x+HALF,0,SIZE-.001),gz=clamp(z+HALF,0,SIZE-.001),ix=Math.floor(gx/step)*step,iz=Math.floor(gz/step)*step,fx=(gx-ix)/step,fz=(gz-iz)/step;
  const a=Math.min(SIZE-1,iz)*SIZE+Math.min(SIZE-1,ix),b=Math.min(SIZE-1,iz)*SIZE+Math.min(SIZE-1,ix+step),c=Math.min(SIZE-1,iz+step)*SIZE+Math.min(SIZE-1,ix),d=Math.min(SIZE-1,iz+step)*SIZE+Math.min(SIZE-1,ix+step);
  const h=i=>w.heights[i]+w.deformation[i];
  return fx+fz<=1?h(a)+fx*(h(b)-h(a))+fz*(h(c)-h(a)):h(d)+(1-fx)*(h(c)-h(d))+(1-fz)*(h(b)-h(d));
}
export const materialStrength=m=>m<4?.08:m<6?.28:m<9?.7:m<15?2.8:1.1;
// Pressure and kinetic energy determine depth. All peers apply the same event.
export function deformTerrain(w,event) {
  const {x,z,height,kind,yaw=0}=event,m=materialAt(w,x,z);
  const profile=impactProfile(event);
  if(m<4||!profile.destructive||kind==='collision')return null;
  const rx=Math.max(.7,height*.058*profile.terrainSpread),rz=Math.max(1,height*.15*profile.terrainSpread);
  const depth=clamp((height/90)**1.3*5.5*profile.terrainDepth/materialStrength(m),.018,7.5)*profile.contactWeight;
  const bound=Math.ceil(Math.max(rx,rz)*1.5),cx=Math.round(x+HALF),cz=Math.round(z+HALF),cs=Math.cos(yaw),sn=Math.sin(yaw);
  let changed=0,coarseDepressed=false;
  const step=SIZE/GRID;
  for(let dz=-bound;dz<=bound;dz++)for(let dx=-bound;dx<=bound;dx++) {
    const px=cx+dx,pz=cz+dz;if(px<0||pz<0||px>=SIZE||pz>=SIZE)continue;
    const a=(dx*cs-dz*sn)/rx,b=(dx*sn+dz*cs)/rz,q=a*a+b*b;
    if(q>1.9)continue;
    const o=pz*SIZE+px;
    if(w.materials[o]<4)continue;
    const amount=q<1?-depth*(1-q)**.65:depth*.11*Math.sin((q-1)/.9*Math.PI);
    w.deformation[o]=Math.max(-12,w.deformation[o]+amount);changed++;
    if(amount<0&&px%step===0&&pz%step===0)coarseDepressed=true;
  }
  // Terrain collision and drawing use the same 4m vertices. A narrow
  // footprint may miss every lattice vertex with the 1m damage mask.
  // Project its fractional area onto the actual containing triangle;
  // barycentric weights conserve total added depth (no duplicate impact).
  let projected=0;
  if(!coarseDepressed&&depth>0){
    const gx=clamp(x+HALF,0,SIZE-step),gz=clamp(z+HALF,0,SIZE-step),ix=Math.floor(gx/step)*step,iz=Math.floor(gz/step)*step,fx=(gx-ix)/step,fz=(gz-iz)/step;
    const corners=fx+fz<=1?[[ix,iz,1-fx-fz],[ix+step,iz,fx],[ix,iz+step,fz]]:[[ix+step,iz+step,fx+fz-1],[ix,iz+step,1-fx],[ix+step,iz,1-fz]];
    const amount=depth*Math.min(1,Math.PI*rx*rz/(step*step));
    for(const [px,pz,weight] of corners){
      if(weight<=0||px>=SIZE||pz>=SIZE)continue;const o=pz*SIZE+px;if(w.materials[o]<4)continue;
      w.deformation[o]=Math.max(-12,w.deformation[o]-amount*weight);projected++;changed++;
    }
  }
  return {x,z,radius:projected?bound+step:bound,depth,changed,projected,material:m};
}
export function mapPixels(world,res=SIZE) {
  const data=new Uint8Array(res*res*4),step=SIZE/res;
  for(let j=0;j<res;j++)for(let i=0;i<res;i++) {
    const o=clamp((j*step|0)*SIZE+(i*step|0),0,SIZE*SIZE-1),m=world.materials[o],c=BIOMES[m],grain=(hash8(o)-128)*.035;
    const h=world.heights[o],contour=m>=6&&m<=8?(Math.floor(h/3.5)%2===0?1:.91):1;
    const k=(j*res+i)*4;
    data[k]=clamp(c[0]*contour+grain,0,255);data[k+1]=clamp(c[1]*contour+grain,0,255);data[k+2]=clamp(c[2]*contour+grain,0,255);data[k+3]=255;
  }
  return data;
}
