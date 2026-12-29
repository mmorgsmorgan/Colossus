export const ESSENCE_COST=3;
export const essenceBalance=j=>Math.max(0,(j?.essenceClaimed?.size||0)-(j?.essenceSpent||0));
export function restoreEssence(saved,known){
 const valid=new Set();
 for(const id of Array.isArray(saved?.claimed)?saved.claimed.slice(0,500):[]){
  const m=typeof id==='string'&&/^island-(\d+)-regular-([0-4])$/.exec(id);
  if(m&&known.has(Number(m[1]))&&id===`island-${Number(m[1])}-regular-${Number(m[2])}`)valid.add(id);
 }
 const spent=Number.isSafeInteger(saved?.spent)&&saved.spent>=0?Math.min(Math.floor(valid.size/ESSENCE_COST)*ESSENCE_COST,Math.floor(saved.spent/ESSENCE_COST)*ESSENCE_COST):0;
 return {essenceClaimed:valid,essenceSpent:spent};
}
export const essenceData=j=>({claimed:[...(j.essenceClaimed||[])].sort(),spent:j.essenceSpent||0});
export function awardTitanEssence(session,event,emit){
 const j=session.journey;
 if(!j||!event.defeated||!session.players.has(event.attacker)||event.attacker===event.target)return false;
 const target=session.rivals.find(a=>a.id===event.target);
 if(!target?.sandboxRegular||!target.dead||target.undying||j.essenceClaimed.has(target.id)||!session.islandPacks.islands.has(target.islandId))return false;
 if(!new RegExp('^island-'+target.islandId+'-regular-[0-4]$').test(target.id))return false;
 j.essenceClaimed.add(target.id);
 emit({type:'essence',action:'earned',amount:1,balance:essenceBalance(j),target:target.id,message:'+1 Titan Essence · '+target.name+' defeated. Save 3 to recover vitality and shield.'});return true;
}
export function spendTitanEssence(session,player,emit){
 const j=session.journey,a=player.actor;if(!j||!a?.active||a.dead||essenceBalance(j)<ESSENCE_COST)return false;
 const health=Math.min(a.maxHealth-a.health,a.maxHealth*.20),shield=Math.min(a.maxShield-a.shield,a.maxShield*.30);
 if(health<.01&&shield<.01)return false;
 a.health+=Math.max(0,health);a.shield+=Math.max(0,shield);j.essenceSpent+=ESSENCE_COST;
 emit({type:'essence',action:'spent',amount:ESSENCE_COST,balance:essenceBalance(j),actor:a.id,health:a.health,shield:a.shield,message:'3 Essence restored '+Math.round(health)+' vitality and '+Math.round(shield)+' shield.'});return true;
}
