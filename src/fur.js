import {surfaceAppearance,FUR_COLOR} from './appearance.js';

const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const normalize=v=>{const length=Math.hypot(...v)||1;return v.map(n=>n/length);};

// Shorter, finer tufts over elbow/knee flexion reveal the joint contour
// without removing the shaggy silhouette or changing the underlying body.
export function jointFurFactor(x,y){
 const elbow=Math.abs(x)>.19?Math.exp(-Math.pow((y-1.075)/.075,2)):0;
 const knee=y<.72?Math.exp(-Math.pow((y-.44)/.075,2)):0;
 return 1-.44*Math.max(elbow,knee);
}
// Clean flow along anatomy, not uniformly repeated flat feathers.
// Dense long mantle and forearms; shorter chest/abdomen/thighs and joint break.
export function coatProfile(x,y,z){
 const ax=Math.abs(x),joint=jointFurFactor(x,y);
 const mantle=y>1.25&&y<1.53,back=z<-.025,arm=ax>.19&&y>.80&&y<1.43,forearm=arm&&y<1.08;
 const shin=y<.43,thigh=y>=.43&&y<.84,head=y>=1.53;
 let length=mantle?(back?.112:.100):forearm?.092:arm?.071:shin?.072:thigh?.059:head?.065:back?.081:.052;
 const width=mantle?.025:forearm?.019:head?.017:.018;
 const density=mantle?2.25:forearm?1.35:head?1.45:thigh?.76:shin?1.08:back?1.1:.91;
 const flow=[Math.sign(x||1)*(mantle?.46:arm?.19:.12),-1,back?-.10:mantle?-.12:.05];
 return {length:length*joint,width:width*(.72+.28*joint),density:density*(.66+.34*joint),flow,mantle,joint};
}
// Tapered tufts share the body's skeleton and muscle/breath morphs. Solid
// geometry gives the reference's layered silhouette without transparent shells.
export function generateFur(data,detail='high') {
  let seed=9127;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const coverage=surfaceAppearance(data.positions).fur,triangles=[],areas=[];let total=0;
  for(let i=0;i<data.indices.length;i+=3){
    const ids=Array.from(data.indices.slice(i,i+3));
    if(ids.some(id=>coverage[id]<.96))continue;
    const p=ids.map(id=>Array.from(data.positions.slice(id*3,id*3+3)));
    const normal=cross(p[1].map((v,c)=>v-p[0][c]),p[2].map((v,c)=>v-p[0][c]));
    const area=Math.hypot(...normal)*.5;if(area<1e-10)continue;
    const center=[0,1,2].map(axis=>(p[0][axis]+p[1][axis]+p[2][axis])/3);
    total+=area*coatProfile(...center).density;triangles.push(ids);areas.push(total);
  }
  const positions=[],normals=[],colors=[],uv=[],indices=[],skinIndices=[],skinWeights=[],growth=[],flex=[],breath=[],grip=[];
  const sample=(key,ids,weights,size=3)=>Array.from({length:size},(_,c)=>ids.reduce((sum,id,j)=>sum+data[key][id*size+c]*weights[j],0));
  // Keep vertex and triangle budget close to the previous 6-vertex coat.
  const count=total?(detail==='low'?760:1800):0;
  for(let i=0;i<count;i++){
    const area=random()*total;let lo=0,hi=areas.length-1;
    while(lo<hi){const mid=(lo+hi)>>>1;if(areas[mid]<area)lo=mid+1;else hi=mid;}
    const ids=triangles[lo],r=Math.sqrt(random()),s=random(),weights=[1-r,r*(1-s),r*s];
    const p=sample('positions',ids,weights),normal=normalize(sample('normals',ids,weights));
    const style=coatProfile(...p),flow=style.flow,dot=flow.reduce((v,x,i)=>v+x*normal[i],0);
    let down=flow.map((v,c)=>v-dot*normal[c]);
    if(Math.hypot(...down)<.12)down=[0,-.15,-1];down=normalize(down);
    const across=normalize(cross(down,normal));
    const width=style.width*(.72+random()*.66)*(detail==='low'?1.10:1);
    let length=style.length*(.74+random()*.70);
    if(p[1]>1.72&&p[2]>.012&&Math.abs(p[0])<.093)length=Math.min(length,Math.max(.004,(p[1]-1.753)/Math.max(.2,-down[1])));
    if(p[1]<.23)length=Math.min(length,Math.max(.009,(p[1]-.137)/Math.max(.2,-down[1])));
    if(Math.abs(p[0])>.24&&p[1]<.91)length=Math.min(length,Math.max(.009,(p[1]-.805)/Math.max(.2,-down[1])));
    const rise=(.008+random()*.012+(style.mantle?.008:0))*(.65+.35*style.joint);
    const shade=.90+random()*.10,boneWeights=new Map();
    ids.forEach((id,j)=>{for(let k=0;k<4;k++){const bone=data.skinIndices[id*4+k];boneWeights.set(bone,(boneWeights.get(bone)||0)+data.skinWeights[id*4+k]*weights[j]);}});
    const ranked=[...boneWeights].sort((a,b)=>b[1]-a[1]).slice(0,4);while(ranked.length<4)ranked.push([0,0]);
    const sum=ranked.reduce((v,b)=>v+b[1],0)||1,base=positions.length/3;
    // Eight-vertex tapered curved clump: lifted ridge, narrower flowing
    // tip, softly rounded rather than six coplanar paper-like planes.
    const sweep=(random()-.5)*.58,curve=(random()-.25)*.28;
    const samples=[[-.43,0,.002],[.43,0,.002],[-.48,.36,rise*.36],[0,.40,rise],[.48,.36,rise*.36],[-.23,.76,rise*.65],[.23,.76,rise*.65],[0,1,rise*.38]];
    for(const [side,t,h] of samples){
      positions.push(...p.map((v,c)=>v+across[c]*width*(side+sweep*t*t)+down[c]*length*(t+curve*t*(1-t))+normal[c]*h));
      // The curved cross-section receives continuous light without harsh
      // triangular highlight differences. Match the geometry's raised ridge.
      const tuftNormal=normalize(normal.map((v,c)=>v+across[c]*side*.42+down[c]*(t-.45)*.20));
      normals.push(...tuftNormal);colors.push(...FUR_COLOR.map(c=>c*shade));uv.push(side+.5,t);
      skinIndices.push(...ranked.map(b=>b[0]));skinWeights.push(...ranked.map(b=>b[1]/sum));
      for(const [key,target] of [['growth',growth],['flex',flex],['breath',breath],['grip',grip]])target.push(...sample(key,ids,weights));
    }
    for(const face of [[0,1,3],[0,3,2],[1,4,3],[2,3,5],[3,4,6],[3,6,5],[5,6,7]]){
      let [a,b,c]=face.map(v=>base+v);
      const A=positions.slice(a*3,a*3+3),B=positions.slice(b*3,b*3+3),C=positions.slice(c*3,c*3+3);
      const n=cross(B.map((v,i)=>v-A[i]),C.map((v,i)=>v-A[i])),out=normals.slice(a*3,a*3+3);
      if(n.reduce((v,x,i)=>v+x*out[i],0)<0)[b,c]=[c,b];
      indices.push(a,b,c);
    }
  }
  return {positions:new Float32Array(positions),normals:new Float32Array(normals),colors:new Float32Array(colors),uv:new Float32Array(uv),indices:new Uint32Array(indices),skinIndices:new Uint16Array(skinIndices),skinWeights:new Float32Array(skinWeights),growth:new Float32Array(growth),flex:new Float32Array(flex),breath:new Float32Array(breath),grip:new Float32Array(grip)};
}
