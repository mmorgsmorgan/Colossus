import { resizeActor } from './body.js';
import { stompRadius } from './combat.js';
import { createActor } from './dynamics.js';
import { clamp, heightAt } from './terrain.js';

const WAVES=[{height:8,name:'Watchpost Raider',vitality:.22},{height:9.5,name:'Watchpost Breaker',vitality:.24}];

export function defenseAvailable(session){
  return !!session.defense&&session.expedition.stage>=2&&['ready','failed'].includes(session.defense.status);
}

function spawnRaider(terrain,wave){
  const template=WAVES[wave-1],source=terrain.watchpost.gate;
  const raider=createActor(`watchpost-raider-${wave}`,template.name,{...source,y:heightAt(terrain,source.x,source.z)});
  Object.assign(raider,{active:true,npc:true,invulnerable:0,aiClock:0,vitalityScale:template.vitality,unlockStage:2});
  resizeActor(raider,template.height);
  return raider;
}

export function startDefense(session){
  session.defense={status:'active',health:100,wave:1,ward:session.terrain.watchpost.ward,raider:spawnRaider(session.terrain,1)};
}

export function defenseInput(raider,player,ward){
  const offsetX=ward.x-raider.x,offsetZ=ward.z-raider.z,distance=Math.hypot(offsetX,offsetZ);
  const nearRaid=Math.hypot(player.x-raider.x,player.z-raider.z)<raider.height*.54+player.height*.08;
  if(nearRaid&&player.punching&&Math.sin(raider.aiClock*2.1)>.45&&!raider.stompWindup){
    const yaw=Math.atan2(player.x-raider.x,player.z-raider.z)-Math.PI;
    return {yaw,block:true};
  }
  const yaw=Math.atan2(offsetX,offsetZ)-Math.PI;
  const attack=distance<stompRadius(raider.height)*.66;
  return {yaw,forward:attack?0:.72,stomp:attack&&raider.stompCooldown===0};
}

export function damageWard(defense,event){
  if(defense?.status!=='active')return;
  const raid=event.actor===defense.raider.id;
  const ranges={stomp:stompRadius(event.height),rock:event.height*.44,landing:event.height*.35,fall:event.height*.42};
  const radius=ranges[event.kind];
  if(!radius)return;
  const distance=Math.hypot(event.x-defense.ward.x,event.z-defense.ward.z);
  if(distance>radius||Number.isFinite(event.y)&&Math.abs(event.y-defense.ward.y)>5)return;
  const amount=raid&&event.kind==='stomp'?14:event.kind==='rock'?13:clamp(event.height*1.55,8,44);
  defense.health=Math.max(0,defense.health-amount*(1-.5*distance/radius));
}

export function advanceDefense(session,player,emit){
  const defense=session.defense;
  if(defense?.status!=='active')return;
  const {actor}=player;
  const outside=Math.hypot(actor.x-defense.ward.x,actor.z-defense.ward.z)>68;
  if(defense.health<=0||actor.dead||outside){
    defense.status='failed';
    emit({type:'defense',status:'failed',reason:defense.health<=0?'The ward shattered.':actor.dead?'Your Titan fell.':'You left the watchpost behind.'});
    return;
  }
  if(!defense.raider.dead||!defense.raider.fallImpact||defense.raider.deadTime<1.45)return;
  if(defense.wave<WAVES.length){
    defense.raider=spawnRaider(session.terrain,++defense.wave);
    emit({type:'defense',status:'reinforcements'});
    return;
  }
  defense.status='cleared';
  session.expedition.watchpost=true;
  actor.rockLeverage=1.3;
  emit({type:'discovery',item:'watchpost'});
}
