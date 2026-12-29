// Presentation metadata derived only from authoritative combat outcomes.
// No damage, mobility, invulnerability, hit timing or collision changes.
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const smooth=t=>{t=clamp(t);return t*t*(3-2*t);};
const phase=(a,b,t)=>smooth((t-a)/(b-a));
export function recordHitReaction(attacker,target,{dx,dz,distance,impulse,damage,y,blocked,attack}){
  const n=Math.max(.01,distance||Math.hypot(dx,dz)),massScale=Math.sqrt(Math.max(1,target.height/1.8));
  const power=clamp(.18+impulse/massScale*(blocked?.12:.085)+damage/Math.max(1,target.maxHealth)*(blocked?.9:1.3),.18,blocked?.78:1);
  const maturity=clamp(Math.log(Math.max(1,target.height/1.8))/Math.log(50));
  const duration=(blocked?.18:.27)+(blocked?.16:.27)*power+.09*maturity;
  target.hitReaction={seq:(target.hitReaction?.seq||0)+1,dx:dx/n,dz:dz/n,height:clamp(((Number.isFinite(y)?y:target.y+target.height*.62)-target.y)/target.height),power,duration,blocked:!!blocked,attack};
  target.hitReactionTime=duration;
  if(['punch','heavy','counter'].includes(attack)){
    const prior=attacker.strikeReaction;
    if(!prior||prior.seq!==attacker.punchSeq||prior.evaded||power>prior.power)attacker.strikeReaction={seq:attacker.punchSeq,power,blocked:!!blocked};
  }
  return target.hitReaction;
}
export function recordEvade(attacker,target,kind='punch'){
  // Presentation only; the existing resolveCombat dodge/guard rules decide
  // immunity and later possible contact. Do not change hitTargets.
  if(kind==='punch'){
    if(attacker.evadeFeedbackSeq!==attacker.punchSeq){attacker.evadeFeedbackSeq=attacker.punchSeq;attacker.evadeFeedbackTargets=[];}
    attacker.evadeFeedbackTargets??=[];
    if(attacker.evadeFeedbackTargets.includes(target.id))return false;
    attacker.evadeFeedbackTargets.push(target.id);
    if(attacker.strikeReaction?.seq!==attacker.punchSeq)attacker.strikeReaction={seq:attacker.punchSeq,power:.42,blocked:false,evaded:true};
  }
  target.evadeSuccessSeq=(target.evadeSuccessSeq||0)+1;
  target.evadeSuccessTime=.30;
  return true;
}
export function localReaction(meta,remaining,yaw){
  if(!meta||!(remaining>0)||!(meta.duration>0))return {active:false,pulse:0,guard:0,catch:0,headX:0,headZ:0,headY:0};
  const x=meta.dx*Math.cos(yaw)-meta.dz*Math.sin(yaw),z=meta.dx*Math.sin(yaw)+meta.dz*Math.cos(yaw),p=clamp(1-remaining/meta.duration);
  // Rapid contact compression, slower balance catch and settle.
  const pulse=(.30+.70*phase(0,.13,p))*(1-phase(.22,1,p))*meta.power;
  const recover=Math.sin(Math.PI*phase(.38,1,p))*.16*meta.power;
  const amount=pulse-recover,headWeight=.6+.7*meta.height;
  const block=meta.blocked;
  return {active:true,blocked:block,pulse,guard:block?pulse:0,
    x,z,hipX:x*amount*(block?.020:.060),hipZ:z*amount*(block?.018:.055),hipY:-pulse*(block?.048:.088)*(1.2-meta.height*.35),
    spineX:z*amount*(block?.16:.39),spineZ:-x*amount*(block?.13:.36),chestY:x*pulse*(block?.10:.24),
    headX:z*amount*(block?.075:.27)*headWeight,headZ:-x*amount*(block?.06:.24)*headWeight,headY:x*pulse*.10,
    catch:block?0:phase(.16,.38,p)*(1-phase(.55,.95,p))*meta.power,
    p
  };
}
export function reactionCatchFoot(side,reaction){
  if(!reaction.active||reaction.blocked||!reaction.catch)return {x:0,y:0,z:0};
  const lead=Math.abs(reaction.x)>.35?Math.sign(reaction.x):reaction.z>=0?1:-1;
  if(side!==lead)return {x:0,y:0,z:0};
  return {x:reaction.x*.12*reaction.catch,z:reaction.z*.14*reaction.catch,y:.045*reaction.catch*Math.sin(Math.PI*clamp(reaction.p))};
}
export function strikeFollowThrough(actor,p,contactEnd){
  // No added transforms through authoritative swept contact, including the
  // final contact sample. A whiff still naturally follows through.
  if(!actor.punching||p<=contactEnd||p>=1)return 0;
  const feedback=actor.strikeReaction?.seq===actor.punchSeq?actor.strikeReaction:null;
  const t=(p-contactEnd)/(1-contactEnd);
  return Math.sin(Math.PI*t)*(.48+(feedback?.power??.25)*.52)*(feedback?.blocked?.65:feedback?.evaded?1.22:1);
}
export function dodgePresentation(a){
  const active=a.dodgeTime>0,p=active?clamp(1-a.dodgeTime/.26):1;
  const recovery=active?0:clamp((a.dodgeRecoveryTime||0)/.18);
  const envelope=active?phase(0,.14,p)*(1-phase(.58,1,p)):0;
  // A successful avoided strike gets a sharper dip and upright recovery,
  // with no extra invulnerability or movement.
  const success=clamp((a.evadeSuccessTime||0)/.30);
  return {active,p,envelope:envelope*(1+.20*success),recovery:Math.sin(Math.PI*recovery)*.40*(1+.25*success),success};
}
export function syncReaction(state,snapshot,dt=0){
  const incoming=snapshot?.hitReaction,current=state.hitReaction;
  if(incoming&&(!current||incoming.seq>current.seq)){state.hitReaction={...incoming};state.hitReactionTime=snapshot.hitReactionTime??incoming.duration;}
  else if(incoming&&current?.seq===incoming.seq&&Number.isFinite(snapshot.hitReactionTime))state.hitReactionTime=Math.min(state.hitReactionTime??snapshot.hitReactionTime,snapshot.hitReactionTime);
  if(snapshot?.strikeReaction&&(!state.strikeReaction||snapshot.strikeReaction.seq>=state.strikeReaction.seq))state.strikeReaction={...snapshot.strikeReaction};
  if((snapshot?.evadeSuccessSeq||0)>(state.evadeSuccessSeq||0)){state.evadeSuccessSeq=snapshot.evadeSuccessSeq;state.evadeSuccessTime=snapshot.evadeSuccessTime||0;}
  else if(snapshot?.evadeSuccessSeq&&snapshot.evadeSuccessSeq===state.evadeSuccessSeq)state.evadeSuccessTime=Math.min(state.evadeSuccessTime??0,snapshot.evadeSuccessTime||0);
  for(const k of ['hitReactionTime','evadeSuccessTime'])state[k]=Math.max(0,(state[k]||0)-dt);
}
