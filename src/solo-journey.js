import {restoreEssence,essenceData} from './titan-essence.js';
import {resizeShield} from './vitality.js';
import {spawnPack} from './island-packs.js';
import {heightAt} from './terrain.js';

export const SOLO_JOURNEY_SAVE='colossus:solo-journey:v1';
export const SOLO_JOURNEY_VERSION=2;
const validIds=(value,known)=>Array.isArray(value)?new Set(value.slice(0,128).filter(id=>Number.isSafeInteger(id)&&known.has(id))):new Set();
/** A journey promising every guardian must only count islands that can
 *  physically fit the existing five-titan formation. Small scenic islands
 *  stay in the terrain but aren't impossible objectives. Preserve each
 *  original named guardian by relocating it onto a viable territorial site. */
export function prepareJourneyIslands(session){
  const {islandPacks:packs,terrain:world}=session,all=[...packs.islands.values()];
  const playable=all.filter(g=>{
    const site=g.id===packs.startIsland?world.spawn:g.sites.find(s=>s.village)||g.sites[Math.floor(g.sites.length/2)];
    if(!site)return false;
    const probe={...site,y:heightAt(world,site.x,site.z),height:1.8,active:true,dead:false};
    const valid=spawnPack(world,g,probe,session.landmarks??[]).length===5;if(valid)g.journeyAnchor=probe;return valid;
  });
  const keep=new Set(playable.map(g=>g.id));
  for(const g of all)if(!keep.has(g.id)&&g.boss?.index<100){
    const displaced=g.boss,available=playable.filter(p=>p.boss?.index>=100);
    available.sort((a,b)=>{
      // The first named guardian makes a natural starter, if that slot is free.
      if(displaced.index===0){const first=Number(b.id===packs.startIsland)-Number(a.id===packs.startIsland);if(first)return first;}
      return Math.hypot(a.boss.site.x-displaced.site.x,a.boss.site.z-displaced.site.z)-Math.hypot(b.boss.site.x-displaced.site.x,b.boss.site.z-displaced.site.z)||a.id-b.id;
    });
    const destination=available[0];if(destination){displaced.site={...destination.boss.site,island:destination.id};destination.boss=displaced;}
  }
  for(const g of all)if(!keep.has(g.id))packs.islands.delete(g.id);
  session.undying=playable.map(g=>g.boss).filter(Boolean);
}
export function createSoloJourney(session,saved){
  prepareJourneyIslands(session);
  const known=session.islandPacks.islands,seed=session.terrain.seed;
  const valid=saved&&[1,SOLO_JOURNEY_VERSION].includes(saved.version)&&saved.seed===seed;
  const packs=valid?validIds(saved.packs,known):new Set();
  const earned=valid?validIds(saved.earned,known):new Set();
  for(const id of [...earned])if(!packs.has(id)||!known.get(id)?.boss)earned.delete(id);
  for(const id of packs){
    const g=known.get(id);g.initialized=true;g.cleared=true;g.actors=[];
    if(earned.has(id))Object.assign(g.boss,{state:'cleared',defeatedOnce:true,actor:null,hinted:true});
  }
  return {seed,packs,earned,...restoreEssence(valid&&saved.version===2?saved.essence:null,known)};
}
export function soloJourneyData(journey){
  return {version:SOLO_JOURNEY_VERSION,seed:journey.seed,packs:[...journey.packs].sort((a,b)=>a-b),earned:[...journey.earned],essence:essenceData(journey)};
}
export function journeyBonuses(count){
  const n=Math.max(0,Math.min(64,Number.isFinite(count)?Math.floor(count):0));
  return {shield:n?Math.min(.45,.25+Math.max(0,n-3)*.015):0,stamina:n>=2?.25:0,tide:n>=3?6:0};
}
export function applyJourneyBonuses(actor,journey,grant=false){
  const b=journeyBonuses(journey.earned.size),oldMax=actor.maxShield||0,oldShield=actor.shield||0;
  Object.assign(actor,{journeyShieldBonus:b.shield,journeyStaminaBonus:b.stamina,journeyTideBonus:b.tide});
  resizeShield(actor);
  // A real earned shield addition is immediately usable at the current size.
  // Never refill lost shield or restore health as a side-effect of travel.
  if(grant&&!actor.dead)actor.shield=Math.min(actor.maxShield,oldShield+Math.max(0,actor.maxShield-oldMax));
}
export function rewardName(count){
  if(count===1)return 'Titan Aegis · +25% maximum shield at every size';
  if(count===2)return 'Windstride · +25% stamina recovery';
  if(count===3)return 'Tideheart · Tidewalk lasts 6 s longer';
  return 'Aegis reinforced · '+Math.round(journeyBonuses(count).shield*100)+'% maximum shield bonus';
}
export function waystoneFor(session,id){
  if(!session.journey?.earned.has(id))return null;
  const g=session.islandPacks.islands.get(id);
  // A secured guardian site was already traversable, and is on its own island.
  return g?.boss?.site||null;
}
export function islandLabel(session,id){return 'Island '+([...session.islandPacks.islands.keys()].indexOf(id)+1);}
export function updateSoloJourney(session,emit){
  const j=session.journey;if(!j)return;
  let changed=false;
  for(const g of session.islandPacks.islands.values()){
    if(g.cleared&&!j.packs.has(g.id)){j.packs.add(g.id);changed=true;}
    const boss=g.boss;
    if(!g.cleared||!boss||j.earned.has(g.id)||!(boss.defeatedOnce||boss.state==='cleared'||boss.state==='fallen'||boss.actor?.dead))continue;
    j.packs.add(g.id);j.earned.add(g.id);changed=true;
    for(const p of session.players.values()){
      applyJourneyBonuses(p.actor,j,true);
      if(!p.actor.dead&&session.sigils&&p.sigilCharge!==1&&!(p.actor.tidewalkTime>0))p.sigilCharge=1;
    }
    emit({type:'journeyReward',island:g.id,count:j.earned.size,message:rewardName(j.earned.size)+' · '+islandLabel(session,g.id)+' Waystone unlocked.'});
  }
  if(changed)emit({type:'journeySave',data:soloJourneyData(j)});
}
export function clearSoloJourney(session){
  const j=session.journey;if(!j)return;
  j.earned.clear();j.packs.clear();j.essenceClaimed.clear();j.essenceSpent=0;
}
