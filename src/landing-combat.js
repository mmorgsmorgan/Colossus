import {bodyMass} from './body.js';
import {defenseFactor} from './vitality.js';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export function landingProfile(event){
 const h=Number(event?.height),force=Number(event?.force);
 if(event?.kind!=='landing'||event.visualOnly||!Number.isFinite(h)||h<4||!Number.isFinite(force)||force<=0)return null;
 const speed=force/bodyMass(h);
 if(speed<3)return null;
 const reference=Math.sqrt(2*9.81*Math.max(1.15,h*.55));
 const relative=clamp(speed/reference,0,1.6),energy=relative*relative;
 const radius=clamp(h*.235*Math.sqrt(relative),2.4,23),core=Math.min(radius*.46,h*.105);
 return {height:h,speed,energy,radius,core};
}
export function landingStrike(profile,target,distance){
 if(!profile||!target||distance>profile.radius||distance<0)return null;
 const h=profile.height,r=distance/profile.radius;
 const falloff=(1-r*r)**2;
 const massRatio=bodyMass(h)/bodyMass(Math.max(1.8,target.height));
 const dominance=clamp(massRatio**.24,.47,3.5);
 const factor=defenseFactor(target.height);
 // Direct crush is an exceptional contact, not a huge radius of instant death.
 // Only much smaller regulars, a real powerful descent and near-body impact.
 const crush=!!target.sandboxRegular&&!target.undying&&h>=60&&h/target.height>=6&&profile.energy>=.62&&distance<=profile.core;
 const raw=(18+12*Math.sqrt(h/1.8))*profile.energy*dominance*falloff;
 const normalCap=target.maxHealth*(target.undying?.16:h/target.height<1.65?.22:.38)/factor;
 const damage=crush?Math.max(raw,(target.maxHealth+target.maxShield+1)/factor):Math.min(raw,normalCap)*falloff;
 const impulse=clamp((2+Math.sqrt(h)*1.25)*dominance*Math.sqrt(profile.energy)*falloff,0,24);
 return {damage,impulse,crush,falloff};
}
