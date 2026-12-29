import {extremityField,extremityWeights,gripOffset,EXTREMITY_X} from './extremities.js';
import {reduceBodySurface} from './surface-reduction.js';
// Rest-pose landmarks are shared by the surface, skin weights and ragdoll.
export const RIG=[
  ['pelvis',-1,[0,.84,0],[0,1.03,0],.105],['spine',0,[0,1.03,0],[0,1.28,0],.095],['chest',1,[0,1.28,0],[0,1.48,0],.14],['neck',2,[0,1.48,0],[0,1.60,0],.045],['head',3,[0,1.60,0],[0,1.79,0],.082],
  ['armL',2,[-.225,1.39,0],[-.29,1.075,0],.059],['forearmL',5,[-.29,1.075,0],[-.325,.79,0],.039],['handL',6,[-.325,.79,0],[-.335,.69,.025],.03],
  ['armR',2,[.225,1.39,0],[.29,1.075,0],.059],['forearmR',8,[.29,1.075,0],[.325,.79,0],.039],['handR',9,[.325,.79,0],[.335,.69,.025],.03],
  ['thighL',0,[-.095,.84,0],[-.095,.44,0],.069],['calfL',11,[-.095,.44,0],[-.095,.08,0],.042],['footL',12,[-.095,.08,0],[-.095,.055,.16],.032],
  ['thighR',0,[.095,.84,0],[.095,.44,0],.069],['calfR',14,[.095,.44,0],[.095,.08,0],.042],['footR',15,[.095,.08,0],[.095,.055,.16],.032]
];
const ellipsoids=[
  [0,.86,-.005,.168,.125,.115],[0,1.015,0,.143,.19,.101],[0,1.245,-.015,.211,.217,.126],
  [0,1.463,0,.065,.12,.064],[0,1.657,-.011,.092,.132,.09],[0,1.603,.025,.083,.064,.071],
  [0,1.649,.082,.018,.033,.032],[0,1.593,.083,.054,.032,.027],
];
for(const s of [-1,1]) {
  ellipsoids.push([s*.099,1.329,.059,.117,.068,.078],[s*.13,1.263,-.055,.101,.145,.086],[s*.075,1.416,-.024,.103,.059,.075],
    [s*.225,1.378,0,.092,.096,.092],[s*.251,1.235,.024,.070,.112,.071],[s*.257,1.212,-.022,.068,.118,.063],
    [s*.292,1.07,0,.046,.05,.047],[s*.306,.971,-.006,.052,.097,.050],
    [s*.098,.704,.014,.086,.169,.083],[s*.11,.63,-.032,.072,.146,.076],[s*.095,.436,.012,.049,.047,.051],
    [s*.095,.268,-.024,.058,.118,.063],
    [s*.065,1.649,.067,.032,.026,.024],[s*.096,1.65,-.002,.014,.029,.016]);
  for(let i=0;i<3;i++)ellipsoids.push([s*.049,1.212-i*.062,.076,.044,.028,.031]);
}
const capsules=RIG.flatMap((r,i)=>[4,7,10,13,16].includes(i)?[]:[[r[2],r[3],r[4]*.88,[6,9].includes(i)?.023:r[4]*.88]]);
// Cull primitive evaluations by vertical band and bounds. Extra sampling is
// reserved for fingers/toes; it does not require a uniformly fine body volume.
const bands=Array.from({length:49},(_,i)=>{
  const lo=i*.04-.04,hi=lo+.04;
  return {
    ovals:ellipsoids.filter(e=>e[1]+e[4]+.03>=lo&&e[1]-e[4]-.03<=hi),
    capsules:capsules.filter(([a,b,r])=>Math.max(a[1],b[1])+r+.03>=lo&&Math.min(a[1],b[1])-r-.03<=hi)
  };
});
function distanceSegment(x,y,z,a,b) {
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy+(z-a[2])*dz)/(dx*dx+dy*dy+dz*dz)));
  return {d:Math.hypot(x-a[0]-dx*t,y-a[1]-dy*t,z-a[2]-dz*t),p:[a[0]+dx*t,a[1]+dy*t,a[2]+dz*t]};
}
function smoothMin(a,b,k=.024){const h=Math.max(k-Math.abs(a-b),0)/k;return Math.min(a,b)-h*h*k*.25;}
function field(x,y,z) {
  let value=1;const band=bands[Math.max(0,Math.min(48,Math.floor((y+.04)/.04)))];
  for(const [cx,cy,cz,rx,ry,rz] of band.ovals) {
    if(Math.abs(x-cx)>rx+.03||Math.abs(z-cz)>rz+.03)continue;
    const a=(x-cx)/rx,b=(y-cy)/ry,c=(z-cz)/rz;
    const d=(Math.sqrt(a*a+b*b+c*c)-1)*Math.min(rx,ry,rz);value=smoothMin(value,d);
  }
  for(const [a,b,r,end] of band.capsules){
    if(x<Math.min(a[0],b[0])-r-.03||x>Math.max(a[0],b[0])+r+.03||Math.abs(z-a[2])>r+.03)continue;
    const seg=distanceSegment(x,y,z,a,b),t=Math.hypot(...seg.p.map((v,i)=>v-a[i]))/Math.hypot(...b.map((v,i)=>v-a[i]));
    value=smoothMin(value,seg.d-r*(1-t)-end*t,.022);
  }
  value=smoothMin(value,extremityField(x,y,z),.004);
  for(const s of [-1,1]){const a=(x-s*.039)/.027,b=(y-1.674)/.014,c=(z-.084)/.015;value=Math.max(value,-(Math.sqrt(a*a+b*b+c*c)-1)*.014);}
  // Recessed linea alba and shallow abdominal separation, part of the surface.
  if(y>1.035&&y<1.28&&z>.073){value+=Math.exp(-x*x/.00004)*.005;value+=Math.exp(-(Math.sin((y-1.02)*Math.PI/.062)**2)/.04)*.0025;}
  return value;
}
export function generateAnatomy(progress=()=>{},detail='high') {
  progress('Sculpting connected Titan anatomy…');
  const low=detail==='low',fine=low?.006:.004;
  function axis(min,max,coarse,ranges,landmarks=[]){
    const points=[min,max,...landmarks];
    for(let p=min;p<max;p+=coarse)points.push(p);
    for(const [a,b] of ranges)for(let p=a;p<=b;p+=fine)points.push(p);
    return points.sort((a,b)=>a-b).filter((p,i,a)=>p>=min&&p<=max&&(i===0||p-a[i-1]>.0003));
  }
  const xs=axis(-.43,.43,.86/(low?28:56),[[-.412,-.273],[-.16,-.043],[.043,.16],[.273,.412]],EXTREMITY_X);
  const ys=axis(-.015,1.825,1.84/(low?56:112),[[-.012,.164],[.610,.834]]);
  const zs=axis(-.19,.24,.43/(low?16:32),[[-.031,.045],[.108,.221]]);
  const nx=xs.length-1,ny=ys.length-1,nz=zs.length-1,sx=nx+1,sy=ny+1,plane=sx*sy,count=plane*(nz+1);
  const samples=new Float32Array(count),positions=[],normals=[],indices=[],colors=[],skinIndices=[],skinWeights=[],growth=[],flex=[],breath=[],grip=[],edges=new Map();
  const point=id=>{const k=Math.floor(id/plane),j=Math.floor((id-k*plane)/sx),i=id%sx;return [xs[i],ys[j],zs[k]];};
  for(let k=0;k<=nz;k++)for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){const id=k*plane+j*sx+i;samples[id]=field(xs[i],ys[j],zs[k]);}
  const gradient=id=>{
    const k=Math.floor(id/plane),j=Math.floor((id-k*plane)/sx),i=id%sx;
    return [(samples[id+(i<nx?1:0)]-samples[id-(i>0?1:0)])/(xs[Math.min(nx,i+1)]-xs[Math.max(0,i-1)]),(samples[id+(j<ny?sx:0)]-samples[id-(j>0?sx:0)])/(ys[Math.min(ny,j+1)]-ys[Math.max(0,j-1)]),(samples[id+(k<nz?plane:0)]-samples[id-(k>0?plane:0)])/(zs[Math.min(nz,k+1)]-zs[Math.max(0,k-1)])];
  };
  function vertex(a,b) {
    const key=a<b?a*count+b:b*count+a;if(edges.has(key))return edges.get(key);
    const t=samples[a]/(samples[a]-samples[b]),pa=point(a),pb=point(b),p=pa.map((v,i)=>v+(pb[i]-v)*t),ga=gradient(a),gb=gradient(b),n=ga.map((v,i)=>v+(gb[i]-v)*t),length=Math.hypot(...n)||1;
    const index=positions.length/3;positions.push(...p);normals.push(...n.map(v=>v/length));edges.set(key,index);
    const ranks=RIG.map((rig,id)=>{const seg=distanceSegment(...p,rig[2],rig[3]);const torso=id<5&&Math.abs(p[0])<.14?.018:0;return {id,score:Math.exp(-(Math.max(0,seg.d-torso)**2)/.0048),p:seg.p};}).sort((a,b)=>b.score-a.score).slice(0,4);
    const total=ranks.reduce((s,r)=>s+r.score,0)||1,extremity=extremityWeights(...p);
    skinIndices.push(...(extremity?extremity.ids:ranks.map(r=>r.id)));skinWeights.push(...(extremity?extremity.weights:ranks.map(r=>r.score/total)));
    const axis=ranks[0].p,limb=ranks[0].id>=5;
    const preserve=extremity?1-extremity.weights[0]:1;
    // Maturity adds shoulder/back and trunk mass without moving skeleton
    // landmarks or distal hand/foot vertices. Face and head stay unchanged.
    const chest=Math.exp(-Math.pow((p[1]-1.30)/.22,2)),torsoScale=p[1]>1.52?.14:.15+.055*chest;
    const arm=limb&&ranks[0].id<11,radial=arm?.255:limb?.22:torsoScale;
    growth.push((limb?(p[0]-axis[0])*radial:p[0]*torsoScale)*preserve,(limb?(p[1]-axis[1])*.035:0)*preserve,(p[2]-axis[2])*(limb?(arm?.22:.19):p[1]>1.52?.23:.23+.035*chest)*preserve);
    flex.push(arm?(p[0]-axis[0])*.14*preserve:0,0,arm?(p[2]-axis[2])*.15*preserve:0);
    grip.push(...gripOffset(...p));
    const breathing=!limb&&p[1]>1.02&&p[1]<1.48?Math.sin(Math.PI*(p[1]-1.02)/.46):0;
    breath.push(p[0]*.023*breathing,0,p[2]*.046*breathing);
    const crease=1-Math.exp(-p[0]*p[0]/.00015)*.09;
    colors.push(.76*crease,.57*crease,.43*crease);
    return index;
  }
  function triangle(a,b,c) {
    const ax=positions[b*3]-positions[a*3],ay=positions[b*3+1]-positions[a*3+1],az=positions[b*3+2]-positions[a*3+2],bx=positions[c*3]-positions[a*3],by=positions[c*3+1]-positions[a*3+1],bz=positions[c*3+2]-positions[a*3+2];
    if((ay*bz-az*by)*normals[a*3]+(az*bx-ax*bz)*normals[a*3+1]+(ax*by-ay*bx)*normals[a*3+2]<0)indices.push(a,c,b);else indices.push(a,b,c);
  }
  const tetra=[[0,5,1,6],[0,1,2,6],[0,2,3,6],[0,3,7,6],[0,7,4,6],[0,4,5,6]],offset=[0,1,1+sx,sx,plane,plane+1,plane+1+sx,plane+sx];
  for(let k=0;k<nz;k++)for(let j=0;j<ny;j++)for(let i=0;i<nx;i++) {
    const base=k*plane+j*sx+i,cube=offset.map(o=>base+o);if(cube.every(id=>samples[id]>0)||cube.every(id=>samples[id]<0))continue;
    for(const tet of tetra){const inside=tet.map(t=>cube[t]).filter(id=>samples[id]<0),outside=tet.map(t=>cube[t]).filter(id=>samples[id]>=0);if(!inside.length||!outside.length)continue;
      if(inside.length===1||outside.length===1){const lone=inside.length===1?inside[0]:outside[0],other=inside.length===1?outside:inside;triangle(...other.map(id=>vertex(lone,id)));}
      else{const a=vertex(inside[0],outside[0]),b=vertex(inside[0],outside[1]),c=vertex(inside[1],outside[0]),d=vertex(inside[1],outside[1]);triangle(a,b,c);triangle(b,d,c);}
    }
  }
  progress('Finishing hands, feet and connected skin…');
  return reduceBodySurface({positions:new Float32Array(positions),normals:new Float32Array(normals),indices:new Uint32Array(indices),colors:new Float32Array(colors),skinIndices:new Uint16Array(skinIndices),skinWeights:new Float32Array(skinWeights),growth:new Float32Array(growth),flex:new Float32Array(flex),breath:new Float32Array(breath),grip:new Float32Array(grip)},low);
}
