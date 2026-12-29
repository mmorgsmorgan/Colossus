import { resizeActor } from './body.js';
import { heightAt, materialAt } from './terrain.js';

const STAGES = [
  { name:'Find the Awakening Shard', hint:'Follow the marker on foot. Step into its light to gain your first power.', height:1.8 },
  { name:'Drive off The Stray', hint:'Face the rival. Punch when it closes in. Guard or dodge when it winds up.', height:4.8 },
  { name:'Break the Stone Seal', hint:'Stand inside the marked ring and use Stomp. You can now hold Guard and press Punch for a heavy strike.', height:12 },
  { name:'Challenge Ironjaw', hint:'Hold Guard and press Stomp to grapple a rival in reach. Press Punch to shove.', height:18 },
  { name:'Face The Hollow', hint:'Cross the island to challenge its oldest rival. Keep your distance when it braces.', height:30 },
  { name:'The archipelago is yours', hint:'You earned Colossal growth. Explore, rematch rivals, or grow all the way to 90 m.', height:60 }
];
const LAST_STAGE = STAGES.length-1;
const HEARTSTONE_VITALITY = 1.15;
export const EXPEDITION_SAVE = 'colossus:expedition:v1';
export const RIVAL_STAGE = [1,3,4];

function validCheckpoint(value) {
  return value?.version===1&&Number.isInteger(value.stage)&&value.stage>=0&&value.stage<=LAST_STAGE;
}

export const decodeCheckpoint=value=>validCheckpoint(value)?value.stage:0;
export const checkpointData=({stage,heartstone,watchpost})=>({version:1,stage,heartstone,...(watchpost?{watchpost:true}:{})});

function landmark(terrain, from, distances, heading) {
  for(const distance of distances)for(const offset of [0,.35,-.35,.7,-.7,1.15,-1.15,1.65,-1.65,2.3,-2.3,Math.PI]){
    const dx=Math.sin(heading+offset)*distance,dz=-Math.cos(heading+offset)*distance;
    let y=heightAt(terrain,from.x,from.z),clear=true;
    const segments=Math.ceil(distance/2);
    for(let step=1;step<=segments;step++){
      const ratio=step/segments,x=from.x+dx*ratio,z=from.z+dz*ratio,next=heightAt(terrain,x,z);
      if(materialAt(terrain,x,z)<4||Math.abs(next-y)>.66||terrain.buildings.some(b=>Math.hypot(b.x-x,b.z-z)<Math.max(b.w,b.d)*.78+1)){
        clear=false;
        break;
      }
      y=next;
    }
    if(clear)return {x:from.x+dx,z:from.z+dz,y};
  }
  return {...from};
}

export function createExpedition(terrain, checkpoint) {
  const shard=landmark(terrain,terrain.spawn,[17,13,9],0);
  const den=landmark(terrain,shard,[15,12,8],.4);
  const seal=landmark(terrain,den,[19,15,10],-1.2);
  const heartstoneAt=landmark(terrain,terrain.spawn,[34,30,25,21],Math.PI);
  const stage=decodeCheckpoint(checkpoint);
  return {stage,shard,den,seal,heartstoneAt,heartstone:validCheckpoint(checkpoint)&&checkpoint.heartstone===true,watchpost:stage>=2&&checkpoint.watchpost===true};
}

export function restoreExpedition(actor, expedition) {
  actor.heightCap=expedition.stage===LAST_STAGE?90:STAGES[expedition.stage].height;
  actor.stompUnlocked=expedition.stage>0;
  actor.vitalityScale=expedition.heartstone?HEARTSTONE_VITALITY:1;
  actor.rockLeverage=expedition.watchpost?1.3:1;
  resizeActor(actor,STAGES[expedition.stage].height);
  actor.health=actor.maxHealth;actor.shield=actor.maxShield;actor.shieldDelay=0;
}

export function objectiveFor(session) {
  const {stage,shard,seal,heartstoneAt,heartstone}=session.expedition;
  const rival=session.rivals.find(a=>a.unlockStage===stage);
  const defense=session.defense?.status==='active'?session.defense:null;
  return {...STAGES[stage],stage,complete:stage===LAST_STAGE,point:defense?defense.ward:stage===0?shard:stage===2?seal:rival,heartstoneAt,heartstone,defense};
}

export function updateExpedition(session, player, {stomps, defeated}, emit) {
  const {expedition}=session,actor=player.actor,stage=expedition.stage;
  if(!actor.active||actor.dead)return;
  const close=(point,radius)=>Math.hypot(actor.x-point.x,actor.z-point.z)<=radius&&Math.abs(actor.y-heightAt(session.terrain,point.x,point.z))<=2;
  if(!expedition.heartstone&&actor.height<4&&actor.grounded&&close(expedition.heartstoneAt,1.75)){
    expedition.heartstone=true;
    actor.vitalityScale=HEARTSTONE_VITALITY;
    resizeActor(actor,actor.height);
    emit({type:'discovery',item:'heartstone'});
  }
  if(stage===LAST_STAGE)return;
  const reached=stage===0&&actor.grounded&&close(expedition.shard,2.8);
  const struckSeal=stage===2&&stomps.some(event=>event.actor===actor.id&&Math.hypot(event.x-expedition.seal.x,event.z-expedition.seal.z)<=6);
  const defeatedRival=defeated.some(event=>event.attacker===actor.id&&session.rivals.some(rival=>rival.id===event.target&&rival.unlockStage===stage));
  if(!reached&&!struckSeal&&!defeatedRival)return;
  expedition.stage++;
  restoreExpedition(actor,expedition);
  actor.invulnerable=Math.max(.8,actor.invulnerable);
  emit({type:'checkpoint',stage:expedition.stage,height:actor.height});
}
