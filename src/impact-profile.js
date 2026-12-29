// Shared purely numerical impact profile. No renderer dependency, no local
// randomness: authoritative session and remote client apply identical results.
const limit=(v,a,b)=>Math.max(a,Math.min(b,v));
const mass=h=>75*Math.pow(h/1.8,3);
const defaultSpeed=(kind,h)=>kind==='landing'?Math.sqrt(2*9.81*Math.max(1.15,h*.55)):kind==='fall'?Math.sqrt(9.81*h):kind==='stomp'?9:kind==='rock'?18:kind==='collision'?3:3.4;
const radiusScale={step:.19,landing:.46,stomp:.34,fall:.56,rock:.29,collision:.16};
const terrainScale={step:1,landing:2.3,stomp:1.7,fall:3,rock:1.35};
export function impactProfile(event){
  const h=Number.isFinite(event.height)?Math.max(.01,event.height):.01,kind=event.kind||'step';
  const m=mass(h),reference=defaultSpeed(kind,h);
  const impulse=Number.isFinite(event.force)?Math.max(0,event.force):m*reference;
  const speed=impulse/Math.max(.01,m),ratio=limit(speed/reference,0,2.6);
  const spread=limit(Math.sqrt(ratio),.34,1.46);
  const radius=Math.max(.65,h*(radiusScale[kind]||.19)*spread);
  const contactWeight=kind==='step'&&Number.isFinite(event.contactWeight)?limit(event.contactWeight,0,1):1;
  return {height:h,kind,mass:m,impulse,speed,ratio,spread,radius,contactWeight,pressure:contactWeight*impulse/(Math.PI*radius*radius),
    terrainSpread:(terrainScale[kind]||1)*spread,
    terrainDepth:(terrainScale[kind]||1)*Math.pow(ratio,.82),
    destructive:h>=4&&impulse>0&&contactWeight>0&&(kind!=='landing'||speed>=2.5)&&(kind!=='step'||speed>=.8),
    buildingEligible:kind==='rock'||kind==='collision'?h>=5:h>=6&&(kind!=='step'||h>=8),
  };
}
export function destructibleRadius(obj){
  return obj.w?Math.hypot(obj.w,obj.d||obj.w)*.42:limit((obj.size||8)*.07,.35,1.4);
}
export function objectImpactDamage(obj,profile,distance){
  if(!profile.destructive||(obj.w&&!profile.buildingEligible))return 0;
  const r=destructibleRadius(obj),u=Math.max(0,distance-r)/profile.radius;
  if(u>=1)return 0;
  const resistance=obj.w?1900*limit((obj.w*(obj.d||obj.w))/24,.7,1.6)*(obj.kind==='tower'?1.9:1):145*Math.sqrt(Math.max(.5,(obj.size||9)/10));
  // Concentrated near contact, quickly fades at the outer edge. No minimum
  // force floor: a distant building does not shatter merely for being inside
  // the shockwave radius.
  return profile.pressure/resistance*.23*Math.pow(1-u,1.55);
}

export const structureDamageStage=health=>health<=.25?3:health<=.5?2:health<=.75?1:0;

// Readable local materials; rendering only, does not alter impact budget.
export function contactDustStyle(event,material){
  const h=Math.max(1.8,event.height||1.8),step=event.kind==='step',weight=step&&Number.isFinite(event.contactWeight)?limit(event.contactWeight,0,1):1;
  const color=event.kind==='guard'?[.68,.85,.94]:event.kind==='punch'?[.92,.84,.63]:material>=15?[.79,.85,.88]:material>=12?[.53,.55,.54]:material<6?[.78,.66,.46]:[.64,.59,.42];
  return {color,count:Math.round(limit(h*(step?4.5+2*weight:9),5,380)),radius:h*(step?.075:.12),size:Math.max(.09,h*.021),strength:step?.55+.25*weight:1};
}
