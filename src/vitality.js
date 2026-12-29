// A continuous size tradeoff rather than abrupt combat tiers.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
export const sizeFraction=h=>clamp(Math.log(Math.max(1.8,h)/1.8)/Math.log(50),0,1);
export const vitalityCapacity=h=>600*(1-.22*sizeFraction(h));
export const shieldCapacity=(h,scale=1)=>Math.round((200-105*sizeFraction(h))*scale);
export const defenseFactor=h=>.86+.24*sizeFraction(h);
export const shieldAbsorption=h=>.47-.20*sizeFraction(h);
export const SHIELD_DELAY=10;
export const SHIELD_RECHARGE=.032;
export function punchStrength(height){
  const s=Math.max(1,height/1.8);
  return 9+17*(s<=10?Math.sqrt(s):Math.sqrt(10)*(s/10)**.24);
}
export function resizeShield(actor){
  const ratio=actor.maxShield>0?clamp(actor.shield/actor.maxShield,0,1):1;
  actor.maxShield=Math.round(shieldCapacity(actor.height,actor.vitalityScale??1)*(1+clamp(actor.journeyShieldBonus||0,0,.45)));
  actor.shield=actor.dead?0:ratio*actor.maxShield;
}
export function rechargeShield(actor,dt){
  if(actor.dead){actor.shield=0;return;}
  actor.shieldDelay=Math.max(0,(actor.shieldDelay||0)-dt);
  if(!actor.active||actor.shieldDelay||actor.punching||actor.stompWindup||actor.grabTarget||actor.grabbedBy||actor.blocking)return;
  actor.shield=Math.min(actor.maxShield,(actor.shield||0)+actor.maxShield*SHIELD_RECHARGE*dt);
}
export function absorbDamage(actor,damage,attack,blocked){
  // Defense modifies incoming damage before shield. Enforce a generous
  // upper bound for normal giants, preserving low-vitality campaign bosses.
  damage*=defenseFactor(actor.height);
  if((actor.vitalityScale??1)>=.95){
    const cap=actor.maxHealth*(attack==='heavy'?.26:attack==='throw'?.25:.22);
    damage=Math.min(damage,cap);
  }
  actor.shieldDelay=SHIELD_DELAY;
  const shieldDamage=Math.min(actor.shield||0,damage*shieldAbsorption(actor.height));
  const healthDamage=damage-shieldDamage;
  actor.shield=Math.max(0,(actor.shield||0)-shieldDamage);
  actor.health=Math.max(0,actor.health-healthDamage);
  if(!actor.health)actor.shield=0;
  return {damage,shieldDamage,healthDamage};
}
