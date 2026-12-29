import { clamp, deformTerrain, heightAt, materialAt } from './terrain.js';
import { createActor, simulateActor, affectedObjects, indexDestructibles } from './dynamics.js';
import { resizeActor } from './body.js';
import { resolveCombat, resolveGrapples, resolveStomp, resolveLanding, rivalInput } from './combat.js';
import {assistPunch,commandManualLock,validateManualLock,updateGroupProtection,groupAttackSlots,pacedRivalInput} from './group-combat.js';
import { createExpedition, restoreExpedition, RIVAL_STAGE, updateExpedition } from './expedition.js';
import { advanceRocks, updateRockInput } from './rocks.js';
import { advanceDefense, damageWard, defenseAvailable, defenseInput, startDefense } from './defense.js';
import {createIslandPacks,advanceIslandPacks,resetIslandPacks,regularIdleInput} from './island-packs.js';
import { createUndyingEncounters,advanceUndying,resetUndying } from './undying.js';
import { createTideSigils,collectTideSigil,activateTidewalk } from './tide-sigil.js';

import {landingProfile} from './landing-combat.js';
import {awardTitanEssence,spendTitanEssence} from './titan-essence.js';
import {createSoloJourney,applyJourneyBonuses,updateSoloJourney,clearSoloJourney,soloJourneyData,waystoneFor} from './solo-journey.js';
import {createLandmarks,interactLandmark,advanceLandmarks,sanctuaryEligible} from './landmarks.js';

const MODES = {grow:1,hold:0,shrink:-1};
const TRAVEL = ['village','coast','forest','rival','restart'];
const ACTIONS = ['jump','stomp','punch','dodge','rock'];
const HELD = [...ACTIONS,'run','grow','shrink','block'];

export function cleanName(value) {
  return typeof value==='string'?value.replace(/[\x00-\x1f<>]/g,'').trim().slice(0,18)||'Wanderer':'Wanderer';
}

export function createSession(base, {rivalLimit=3, expedition=false, checkpoint, sigils=false, undying=false, landmarks=false, islandPacks=false, journey=false, journeySave=null}={}) {
  const terrain={...base,deformation:new Float32Array(base.heights.length),destroyed:new Set(),trees:base.trees.map(tree=>({...tree})),buildings:base.buildings.map(building=>({...building}))};
  indexDestructibles(terrain);
  const session={terrain,sandboxCombat:(islandPacks||undying)&&!expedition,players:new Map(),rocks:new Map(),events:0,tick:0,stats:{footprints:0,fallen:0,broken:0}};
  if(landmarks)session.landmarks=createLandmarks(terrain);
  if(sigils)session.sigils=createTideSigils(terrain);
  if(expedition){
    session.expedition=createExpedition(terrain,checkpoint);
    if(terrain.watchpost)session.defense={status:session.expedition.watchpost?'cleared':'ready'};
  }
  if(undying&&!expedition){session.undying=createUndyingEncounters(terrain,rivalLimit);if(islandPacks){session.islandPacks=createIslandPacks(terrain,session.undying);if(journey)session.journey=createSoloJourney(session,journeySave);}session.rivals=[];return session;}
  const plazas=terrain.villages.filter(v=>Math.hypot(v.x-terrain.spawn.x,v.z-terrain.spawn.z)>120);
  session.rivals=[6,18,40].slice(0,rivalLimit).map((height,i)=>{
    const plaza=plazas[i%plazas.length]||{x:terrain.spawn.x+180,z:terrain.spawn.z};
    const point=i===0&&expedition?session.expedition.den:{x:plaza.x+6+i*9,z:plaza.z+8};
    const home={...point,y:heightAt(terrain,point.x,point.z)};
    return createRival(i,home,expedition&&i===0?4:height,expedition);
  });
  return session;
}

function createRival(index,home,height,expedition,spec){
  const actor=createActor(`rival-${index}`,spec?.name??['The Stray','Ironjaw','The Hollow'][index],home);
  actor.vitalityScale=expedition?[.22,.76,.78][index]:1;
  resizeActor(actor,height);
  return {...actor,npc:true,active:true,role:spec?.role??['hunter','juggernaut','ancient'][index],undyingVariant:spec?.variant??['bone','relic','shadow'][index],undying:!!spec,home,homeHeight:height,color:index+3,aiClock:index*2,unlockStage:RIVAL_STAGE[index]};
}

export function seatPlayer(session,id,name,_unused=null,now=performance.now()) {
  if(session.players.size)throw new Error('This edition supports one local explorer.');
  const home=session.terrain.spawn,spawn={x:home.x,z:home.z};
  spawn.y=heightAt(session.terrain,spawn.x,spawn.z);
  const actor=createActor(id,cleanName(name),spawn);
  if(session.expedition)restoreExpedition(actor,session.expedition);
  if(session.journey)applyJourneyBonuses(actor,session.journey);
  const player={actor,input:{},pending:{},rate:0,lastInput:now,color:0};
  if(session.sigils)player.sigilCharge=0;
  session.players.set(id,player);
  return player;
}

export function snapshot(session) {
  const {tick,rivals,stats}=session;
  const players=[...session.players.values()].map(({actor,color,rate})=>({...actor,color,rate}));
  const enemies=session.defense?.status==='active'?[session.defense.raider]:rivals;
  return {type:'snapshot',tick,players,enemies,stats};
}

function movePlayer(session,player,place,send,islandId) {
  const {terrain,expedition}=session,previous=player.actor;
  let destination=terrain.spawn;
  if(place==='forest'){
    destination=terrain.trees.reduce((best,tree)=>Math.hypot(tree.x-destination.x,tree.z-destination.z)<Math.hypot(best.x-destination.x,best.z-destination.z)?tree:best,terrain.trees[0]||destination);
  }
  if(place==='waystone')destination=waystoneFor(session,islandId);
  if(place==='lookout')destination=session.landmarks.find(s=>s.id==='lookout'&&s.visited);
  if(!destination)return;
  if(place==='coast')destination=terrain.coast;
  if(place==='village')destination=terrain.villages[0]||destination;
  if(place==='watchpost')destination=terrain.watchpost.start;
  if(place==='rival'){
    if(session.undying)return;
    const eligible=session.rivals.filter(r=>!r.dead&&(!expedition||r.unlockStage<=expedition.stage));
    const rival=eligible.sort((a,b)=>Math.abs(a.height-previous.height)-Math.abs(b.height-previous.height))[0];
    if(!rival)return;
    destination={x:rival.x,z:rival.z+Math.max(5,rival.height*.7)};
  }
  const spawnOffset=place!=='rival'&&place!=='respawn'&&place!=='watchpost'&&place!=='lookout'&&place!=='waystone'&&place!=='home'&&!(expedition&&place==='restart');
  const x=destination.x+(spawnOffset?6:0),z=destination.z+(spawnOffset?8:0);
  const next=createActor(previous.id,previous.name,{x,z,y:heightAt(terrain,x,z)});
  if(place==='watchpost')next.yaw=terrain.watchpost.yaw;
  next.active=place==='respawn'||previous.active;
  if(expedition)restoreExpedition(next,expedition);
  if(session.journey)applyJourneyBonuses(next,session.journey);
  if(place==='respawn'){
    next.growthMode='grow';
    player.rate=1;
  }else if(place!=='restart'){
    resizeActor(next,previous.height);
    next.health=next.maxHealth*(previous.health/previous.maxHealth);
    next.shield=next.maxShield*(previous.maxShield?previous.shield/previous.maxShield:1);
    next.shieldDelay=previous.shieldDelay||0;if(session.journey)next.stamina=previous.stamina;
    next.growthMode=previous.growthMode;
    if(place==='watchpost'){next.health=next.maxHealth;next.shield=next.maxShield;next.shieldDelay=0;}
  }
  if(session.sigils){
    next.tidewalkTime=0;
    if(place==='restart'||place==='respawn')player.sigilCharge=0;
    if(place==='restart')for(const item of session.sigils)item.found=false;
  }
  if(place==='restart'&&session.undying&&!session.journey){resetUndying(session);if(session.islandPacks)resetIslandPacks(session.islandPacks);}
  player.rest=null;
  player.actor=next;
  player.input={};
  player.pending={};
  send({type:'travelled',actor:next});
}

export function applyPlayerCommand(session,player,msg,send,now=performance.now()) {
  const actor=player.actor;
  if(msg.type==='target-lock'&&['toggle','next','unlock','select'].includes(msg.action)){commandManualLock(actor,session.rivals,msg.action,msg.id);return;}
  if(msg.type==='essence-spend'&&session.journey){if(spendTitanEssence(session,player,send))send({type:'journeySave',data:soloJourneyData(session.journey)});return;}
  if(msg.type==='rename')actor.name=cleanName(msg.name);
  if(msg.type==='landmark')interactLandmark(session,player,send);
  if(msg.type==='return-lookout'&&actor.active&&!actor.dead&&session.landmarks?.some(s=>s.id==='lookout'&&s.visited))movePlayer(session,player,'lookout',send);
  if(msg.type==='sigil')activateTidewalk(session,player,send);
  if(msg.type==='input'){
    for(const key of ACTIONS)if(msg[key]&&!player.input[key])player.pending[key]=true;
    if(msg.block&&msg.punch&&!player.input.punch)player.pending.heavy=true;
    if(msg.block&&msg.stomp&&!player.input.stomp)player.pending.grab=true;
    const input={};
    for(const axis of ['forward','right','turn'])input[axis]=Number.isFinite(msg[axis])?clamp(msg[axis],-1,1):0;
    for(const key of HELD)input[key]=!!msg[key];
    player.input=input;
    player.lastInput=now;
  }
  if(msg.type==='settings'){
    if(typeof msg.active==='boolean')actor.active=msg.active;
    if(actor.dead)return;
    if(typeof msg.mode==='string'&&Object.hasOwn(MODES,msg.mode)){
      actor.growthMode=msg.mode;
      player.rate=MODES[msg.mode];
    }
    if([0,1,3].includes(msg.rate)&&msg.mode!=='shrink')player.rate=msg.rate;
    if(!session.expedition&&Number.isFinite(msg.height)){
      resizeActor(actor,msg.height);
      actor.vy=0;
    }
  }
  if(msg.type==='waystone'&&session.journey&&actor.active&&!actor.dead&&!actor.grabTarget&&!actor.grabbedBy)movePlayer(session,player,'waystone',send,msg.island);
  if(msg.type==='reset-journey'&&session.journey&&msg.confirmed===true&&!actor.dead){
    clearSoloJourney(session);resetUndying(session);resetIslandPacks(session.islandPacks);movePlayer(session,player,'restart',send);
    send({type:'journeySave',data:soloJourneyData(session.journey)});
  }
  if(msg.type==='respawn'&&actor.dead&&actor.deadTime>2&&actor.fallImpact)movePlayer(session,player,'respawn',send);
  if(msg.type==='travel'&&!actor.dead){if(session.journey&&['restart','home'].includes(msg.place))movePlayer(session,player,'home',send);else if(TRAVEL.includes(msg.place))movePlayer(session,player,msg.place,send);}
  if(msg.type==='defend'&&actor.active&&!actor.dead&&actor.height>=4&&defenseAvailable(session)){
    for(const source of session.terrain.rocks){
      if(source.supply&&session.rocks.get(source.id)?.action==='break'){
        session.rocks.delete(source.id);
        send({type:'rock',id:source.id,action:'return'});
      }
    }
    startDefense(session);
    movePlayer(session,player,'watchpost',send);
    send({type:'defense',status:'active'});
  }
}

function applyImpact(session,event,emit) {
  if(event.visualOnly){emit({type:'impact',event:{...event,id:++session.events,broken:[]},stats:session.stats});return;}
  if(event.kind==='collision'&&event.height<5)return;
  const {terrain,stats}=session;
  damageWard(session.defense,event);
  if(event.kind!=='collision'&&deformTerrain(terrain,event))stats.footprints++;
  const damaged=[],broken=affectedObjects(terrain,event,damaged);
  for(const id of broken){if(id[0]==='t')stats.fallen++;else stats.broken++;}
  if(event.kind==='collision'&&!broken.length&&!damaged.length)return;
  emit({type:'impact',event:{...event,id:++session.events,broken,damaged},stats});
}

export function advanceSession(session,dt,emit,now=performance.now()) {
  if(!session.players.size)return;
  session.tick++;
  const stomps=[],defeated=[],actors=[];
  const impact=event=>{
    if(event.kind==='stomp')stomps.push(event);
    if(session.journey&&event.kind==='landing'&&session.players.has(event.actor)&&materialAt(session.terrain,event.x,event.z)>=4){
      const owner=session.players.get(event.actor).actor,profile=landingProfile(event);
      if(profile&&!owner.dead&&!owner.sanctuaryProtected&&owner.y>=.36){event.combatRadius=profile.radius;}
    }
    applyImpact(session,event,emit);
    // Resolve before other actors advance from the newly deformed ground;
    // a Titan grounded at the impact instant must not evade by falling in its crater.
    if(event.combatRadius){const owner=session.players.get(event.actor)?.actor;resolveLanding(event,[owner,...session.rivals],combat);}
  };
  const combat=event=>{
    if(event.defeated)defeated.push(event);
    emit(event);
    if(event.defeated&&session.journey&&awardTitanEssence(session,event,emit))emit({type:'journeySave',data:soloJourneyData(session.journey)});
  };
  const playerActors=[];
  for(const player of session.players.values()){
    if(now-player.lastInput>500)player.input={};
    let input={...player.input,...player.pending,punchPressed:!!player.pending.punch};
    player.actor.sandboxCombat=!!session.sandboxCombat;
    updateGroupProtection(player.actor,dt);
    updateRockInput(session,player.actor,input,dt,emit);
    if(session.sandboxCombat)input=assistPunch(player.actor,input,session.rivals,session.terrain,dt);
    simulateActor(player.actor,input,dt,session.terrain,impact,player.rate);
    player.actor.sanctuaryProtected=sanctuaryEligible(session,player,input);
    validateManualLock(player.actor,session.rivals);
    collectTideSigil(session,player,emit);
    player.pending={};
    playerActors.push(player.actor);
  }
  actors.push(...playerActors);
  const defending=session.defense?.status==='active';
  if(defending){
    const {raider,ward}=session.defense;
    raider.aiClock+=dt;
    simulateActor(raider,defenseInput(raider,playerActors[0],ward),dt,session.terrain,impact,0);
    actors.push(raider);
  }
  const pack=session.islandPacks&&!defending?advanceIslandPacks(session,playerActors,dt,emit):[];
  if(session.undying&&!defending)advanceUndying(session,playerActors,dt,emit,createRival);
  if(session.islandPacks){
    // Only present local bosses and regular pack members; off-island actors persist dormant.
    session.rivals=session.undying.filter(e=>e.actor&&e.site.island===session.islandPacks.current).map(e=>e.actor).concat(pack);
  }
  const combatPlayers=session.islandPacks?playerActors.filter(p=>!p.sanctuaryProtected):playerActors;
  const attackSlots=session.sandboxCombat?groupAttackSlots(session.rivals.filter(r=>!r.sandboxRegular||r.packThreatened),combatPlayers,now):null;
  for(let i=0;!defending&&i<session.rivals.length;i++){
    const rival=session.rivals[i];
    if(session.expedition&&rival.unlockStage>session.expedition.stage)continue;
    rival.aiClock+=dt;
    if(!session.undying&&rival.dead&&rival.deadTime>20)Object.assign(rival,createRival(i,rival.home,rival.homeHeight,!!session.expedition));
    rival.sandboxCombat=!!session.sandboxCombat;
    const sanctuaryDisengage=session.islandPacks&&combatPlayers.length===0&&playerActors.some(p=>p.sanctuaryProtected);
    if(sanctuaryDisengage){
      rival.punching=false;rival.stompWindup=0;rival.grabWindup=0;rival.attackLock=0;
      rival.punchLatch=false;rival.stompLatch=false;rival.packThreatened=false;
    }
    const rivalCommand=rival.sandboxRegular&&(!rival.packThreatened||rival.packDelay>0||rival.ultimatePhase==='warning')?regularIdleInput(rival,session.terrain):rivalInput(rival,combatPlayers,session.terrain);
    simulateActor(rival,attackSlots?pacedRivalInput(rival,rivalCommand,attackSlots,now):rivalCommand,dt,session.terrain,impact,0);
    actors.push(rival);
  }
  resolveCombat(actors,dt,combat,impact);
  resolveGrapples(actors,dt,event=>{if(event.type==='combat')combat(event);else emit(event);});
  for(const stomp of stomps)resolveStomp(stomp,actors,combat);
  advanceRocks(session,actors,dt,emit,combat,impact);
  advanceLandmarks(session,dt,emit);
  for(const a of playerActors)validateManualLock(a,session.rivals);
  updateSoloJourney(session,emit);
  if(defending)advanceDefense(session,session.players.values().next().value,emit);
  else if(session.expedition)updateExpedition(session,session.players.values().next().value,{stomps,defeated},emit);
}
