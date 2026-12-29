// Human-scale landmarks, mirrored for the left side. The exposed blue anatomy
// is part of the same closed skin surface, rather than attached digit meshes.
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
const blend=(a,b,k=.003)=>{const h=Math.max(k-Math.abs(a-b),0)/k;return Math.min(a,b)-h*h*k*.25;};
const subtract=(a,b)=>a.map((v,i)=>v-b[i]);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>{const l=Math.hypot(...a);return a.map(v=>v/l);};
function segment(p,a,b){const v=subtract(b,a),t=Math.max(0,Math.min(1,dot(subtract(p,a),v)/dot(v,v))),q=a.map((n,i)=>n+v[i]*t);return {distance:Math.hypot(...subtract(p,q)),t,q};}
function turn(p,a,b){
  const u=unit(a),v=unit(b),q=[...cross(u,v),1+dot(u,v)],l=Math.hypot(...q);for(let i=0;i<4;i++)q[i]/=l;
  const t=cross(q,p).map(n=>n*2);return add(p,add(t.map(n=>n*q[3]),cross(q,t)));
}
const rx=(v,a)=>[v[0],v[1]*Math.cos(a)-v[2]*Math.sin(a),v[1]*Math.sin(a)+v[2]*Math.cos(a)];
// Bind palm faces +Z. In that anatomical position the thumb is on the
// outside edge; when the relaxed palm turns inward the thumb faces forward.
const handX=x=>.670-x;
const handPoint=p=>[handX(p[0]),p[1],p[2]];

export const FINGERS=[
  {name:'index',x:.307,base:.712,lengths:[.033,.023,.018],radius:.009},
  {name:'middle',x:.328,base:.706,lengths:[.036,.026,.019],radius:.0095},
  {name:'ring',x:.349,base:.710,lengths:[.033,.024,.018],radius:.009},
  {name:'little',x:.368,base:.720,lengths:[.027,.019,.014],radius:.0075}
].map(f=>{
  const points=[[f.x,f.base,.003]],closed=[[f.x,f.base,.003]];
  f.lengths.forEach((length,i)=>{
    const offset=[i===2?.001:0,-length,[.002,.007,.009][i]];
    points.push(add(points[i],offset));closed.push(add(closed[i],rx(offset,[-1.80,-3.05,-3.78][i])));
  });
  // Pads compress against the palm in a full grip, rather than forming loose
  // loops in front of it. Preserve the lateral spread and joint heights.
  for(const p of closed)p[2]=.003+(p[2]-.003)*.65;
  return {...f,x:handX(f.x),points:points.map(handPoint),closed:closed.map(handPoint),radii:[f.radius,f.radius*.92,f.radius*.83,f.radius*.76]};
});
export const THUMB={name:'thumb',radius:.011,points:[[.308,.765,.018],[.288,.744,.026],[.278,.723,.032],[.281,.701,.038]].map(handPoint),closed:[[.308,.765,.018],[.310,.750,.031],[.329,.750,.041],[.352,.741,.041]].map(handPoint),radii:[.013,.011,.010,.009]};
export const DIGITS=[...FINGERS,THUMB];
export const TOES=[
  {name:'big',x:.064,start:.140,end:.199,radius:.0135},
  {name:'second',x:.090,start:.147,end:.194,radius:.009},
  {name:'third',x:.111,start:.138,end:.181,radius:.008},
  {name:'fourth',x:.130,start:.125,end:.165,radius:.007},
  {name:'little',x:.147,start:.111,end:.146,radius:.0065}
];
const palm=[
  [.326,.798,0,.027,.037,.021],
  [.335,.746,.002,.042,.047,.019],
  [handX(.308),.751,.012,.022,.029,.019],
  [handX(.366),.739,.003,.016,.029,.018]
];
const foot=[
  [.099,.034,-.027,.033,.032,.038], // heel and its load-bearing pad
  [.097,.046,.042,.037,.035,.071], // midfoot, below the instep
  [.120,.018,.051,.015,.016,.072], // continuous lateral load-bearing edge
  [.101,.029,.119,.052,.027,.046], // metatarsal heads / ball
  [.095,.085,.018,.029,.044,.048], // instep into ankle
  [.095,.107,-.019,.017,.045,.020], // Achilles into heel
  [.066,.096,0,.009,.013,.015],
  [.126,.087,-.003,.009,.014,.016]
];
function oval(p,e){const d=Math.hypot(...p.map((v,i)=>(v-e[i])/e[i+3]))-1;return d*Math.min(...e.slice(3));}
export function extremityField(x,y,z){
  const p=[Math.abs(x),y,z];let value=1;
  if(p[0]>.24&&y>.59&&y<.845&&z>-.05&&z<.09){
    for(const e of palm)value=blend(value,oval(p,e),.006);
    for(const f of DIGITS){
      for(let i=0;i<3;i++){const s=segment(p,f.points[i],f.points[i+1]);value=blend(value,s.distance-(f.radii[i]*(1-s.t)+f.radii[i+1]*s.t),.002);}
      // Metacarpal heads join the palm naturally without filling the finger gaps.
      if(f!==THUMB)value=blend(value,oval(p,[f.x,f.base+.006,-.001,f.radius*1.12,.014,.013]),.004);
    }
  }
  if(p[0]>.04&&p[0]<.17&&y<.166&&z>-.075&&z<.226){
    let sole=1;
    for(const e of foot)sole=blend(sole,oval(p,e),.006);
    for(const t of TOES){
      const toePoint=[p[0],(p[1]-.019)/.72+.019,p[2]],a=[t.x,.020,t.start],b=[t.x+(t.name==='big'?-.002:.001),.017,t.end],s=segment(toePoint,a,b);
      sole=blend(sole,s.distance-t.radius*(1-.18*s.t),.002);
    }
    // A shallow medial arch; the heel, outer edge and ball retain ground contact.
    sole=-blend(-sole,oval(p,[.067,-.001,.048,.026,.025,.059]),.003);
    sole=Math.max(sole,.002-y);
    value=blend(value,sole,.003);
  }
  return value;
}

export function extremityWeights(x,y,z){
  const a=Math.abs(x),side=x<0?-1:1;
  if(a>.24&&y<.836&&y>.59){const w=1-smooth(.775,.832,y);return {ids:[side===1?10:7,side===1?9:6,0,0],weights:[w,1-w,0,0]};}
  if(a>.04&&a<.17&&y<.164){const w=Math.max(1-smooth(.068,.151,y),smooth(.025,.070,z));return {ids:[side===1?16:13,side===1?15:12,0,0],weights:[w,1-w,0,0]};}
  return null;
}

// The grip target folds each phalanx around its own joints. All fingers remain
// attached to the palm, and the thumb crosses over the curled index/middle pads.
export function gripOffset(x,y,z){
  const side=x<0?-1:1,p=[Math.abs(x),y,z];
  if(p[0]<.255||p[0]>.415||y>.77||y<.60)return [0,0,0];
  let chosen,best=Infinity;
  for(const f of DIGITS){
    if(f!==THUMB&&y>f.base+.004)continue;
    for(let i=0;i<3;i++){const d=segment(p,f.points[i],f.points[i+1]).distance/f.radii[i];if(d<best){chosen=f;best=d;}}
  }
  if(!chosen||best>2.5)return [0,0,0];
  const posed=[0,0,0];let total=0;
  for(let i=0;i<3;i++){
    const a=chosen.points[i],b=chosen.points[i+1],s=segment(p,a,b),weight=Math.exp(-s.distance*s.distance/.000035);
    const transformed=add(chosen.closed[i],turn(subtract(p,a),subtract(b,a),subtract(chosen.closed[i+1],chosen.closed[i])));
    for(let c=0;c<3;c++)posed[c]+=transformed[c]*weight;total+=weight;
  }
  const attach=chosen===THUMB?1-smooth(.751,.772,y):1-smooth(chosen.base-.009,chosen.base+.004,y);
  const influence=1-smooth(1.1,2.5,best);
  return posed.map((v,i)=>(v/total-p[i])*attach*influence*(i===0?side:1));
}

export const EXTREMITY_X=Array.from(new Set([...FINGERS.map(f=>f.x),...TOES.map(t=>t.x),...FINGERS.slice(1).map((f,i)=>(f.x+FINGERS[i].x)/2),...TOES.slice(1).map((t,i)=>(t.x+TOES[i].x)/2)].flatMap(x=>[-x,x])));
