import {islandCandidates,encounterSpawn,OMEN_SECONDS,CORPSE_SECONDS} from './undying.js';
import {createActor} from './dynamics.js';
import {resizeActor} from './body.js';
import {absorbDamage} from './vitality.js';
import {heightAt,materialAt} from './terrain.js';

export const FORMS=[
 {id:'crest',name:'Crest Titan',role:'hunter',height:4.5,ultimate:'Growth surge',radius:0},
 {id:'stone',name:'Stone Titan',role:'ancient',height:6.2,ultimate:'Ground pulse',radius:12},
 {id:'ember',name:'Ember Titan',role:'hunter',height:5.6,ultimate:'Solar arc',radius:14},
 {id:'mist',name:'Mist Titan',role:'hunter',height:4.8,ultimate:'Mist escape',radius:0}
];
const alive=p=>!!p?.active&&!p.dead;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const packEvent=(emit,action,message,island)=>emit({type:'islandEncounter',action,message,island});
export function createIslandPacks(world,bosses){
 const {candidates,labelAt,startIsland,islandSizes}=islandCandidates(world);
 const islands=new Map();
 for(const site of candidates){
  if(islandSizes[site.island]<12)continue;
  let group=islands.get(site.island);
  if(!group){group={id:site.island,sites:[],actors:[],initialized:false,cleared:false,threatened:false,boss:null,spawnRetry:0};islands.set(site.island,group);}
  group.sites.push(site);
 }
 for(const e of bosses){const pack=islands.get(e.site.island);if(pack)pack.boss=e;}
 // On other substantial islands, a distinct guardian is unlocked after the pack.
 for(const group of islands.values()){
  if(group.boss)continue;
  const site=group.sites.find(p=>p.village)||group.sites[Math.floor(group.sites.length/2)];
  if(!site)continue;
  const spec={name:['Basalt Sovereign','Obsidian Sentinel','Twilight Monarch'][group.id%3],variant:['bone','relic','shadow'][group.id%3],role:['hunter','juggernaut','ancient'][group.id%3],minHeight:group.id===startIsland?5:12,height:group.id===startIsland?10:18,radius:78,omen:'A guardian answers the island’s silence. Read its wind-up and counter.'};
  const e={index:100+group.id,spec,site,state:'hidden',timer:0,departed:false,visits:0,actor:null,hinted:true};
  group.boss=e;bosses.push(e);
 }
 return {islands,labelAt,startIsland,current:null};
}
// Stable territorial spawn points, independent of where the player enters.
export function spawnPack(world,group,player,landmarks=[],extraAvoid=[]){
 const sites=group.sites.slice(),actors=[];
 const sanctuary=landmarks.filter(s=>s.kind==='rest').map(s=>({...s,height:38,active:true}));
 // Local exploration territories: broad enough for individual fights, close
 // enough to discover without trekking to the far side of a large island.
 const targets=[40,76,102,130,156];
 for(let i=0;i<5;i++){
  const form=FORMS[i%FORMS.length],desired=targets[i];
  const score=s=>{
   const separation=actors.length?Math.min(...actors.map(a=>distance(s,a))):desired;
   return Math.abs(distance(s,player)-desired)-Math.min(90,separation)*.38;
  };
  let point=null;
  // Relax the annulus in bounded steps, then use the rest of the island only
  // when its actual land geometry cannot accommodate this territory.
  for(const [min,max,gap] of [
   [Math.max(27,desired-28),desired+30,26],
   [27,Math.max(100,desired+55),23],
   [27,240,20],
   [27,330,17],
   [20,Infinity,14]
  ]){
   const ordered=sites.filter(s=>distance(s,player)>=min-10&&distance(s,player)<=max+10&&actors.every(a=>distance(a,s)>=gap*.65))
     .sort((a,b)=>score(a)-score(b)||a.x-b.x||a.z-b.z);
   for(const site of ordered.slice(0,48)){
    const candidate=encounterSpawn(world,site,[player,...extraAvoid,...actors,...sanctuary],{height:form.height,radius:17});
    if(candidate&&distance(candidate,player)>=min&&distance(candidate,player)<=max&&actors.every(a=>distance(a,candidate)>=gap)){
     point=candidate;break;
    }
   }
   if(point)break;
  }
  if(!point)continue;
  const a=createActor(`island-${group.id}-regular-${i}`,form.name,point);
  a.vitalityScale=.62;resizeActor(a,form.height);
  Object.assign(a,{npc:true,active:true,role:form.role,home:point,homeHeight:form.height,color:i+3,aiClock:i*.8,undyingVariant:form.id,sandboxRegular:true,regularForm:form.id,islandId:group.id,ultimatePhase:'ready',ultimateTimer:0,packDelay:0,packThreatened:false,aggroTimer:0});
  actors.push(a);
 }
 return actors;
}
export function updateIndividualAggro(a,player,dt){
 if(a.dead||!alive(player)||player.sanctuaryProtected){a.packThreatened=false;a.aggroTimer=0;return;}
 const d=distance(a,player),radius=Math.max(13,Math.min(25,a.height*1.5+player.height*.16));
 const attacked=a.health<(a.lastPatrolHealth??a.health)-.01;
 a.lastPatrolHealth=a.health;
 if(d<=radius||attacked&&d<=radius*1.65){a.packThreatened=true;a.aggroTimer=1.6;return;}
 if(d>radius*1.45||distance(a,a.home)>Math.max(32,radius*1.9)){a.packThreatened=false;a.aggroTimer=0;return;}
 a.aggroTimer=Math.max(0,(a.aggroTimer||0)-dt);
 if(a.aggroTimer===0)a.packThreatened=false;
}
function ultimateEvent(emit,a,form,action){
 emit({type:'titanUltimate',action,form:form.id,actor:a.id,x:a.x,y:a.y,z:a.z,height:a.height,radius:Math.max(4,form.radius),name:form.ultimate,yaw:a.yaw});
}
function pulse(actor,players,form,emit){
 for(const target of players){
  const dx=target.x-actor.x,dz=target.z-actor.z,d=Math.hypot(dx,dz);
  if(!alive(target)||target.sanctuaryProtected||target.dodgeTime>0||target.invulnerable>0||d>form.radius||target.y-actor.y>Math.max(3,target.height*.25))continue;
  if(form.id==='stone'&&!target.grounded)continue;
  if(form.id==='ember'&&(dx*Math.sin(actor.yaw)+dz*Math.cos(actor.yaw))/Math.max(.01,d)<.6)continue;
  const damage=Math.min(28,target.maxHealth*.045)*(target.blocking?.4:1);
  const before=target.health;
  const dealt=absorbDamage(target,Math.min(damage,Math.max(0,before-1)), 'ultimate',target.blocking);
  target.health=Math.max(Math.min(1,before),target.health);
  dealt.healthDamage=before-target.health;
  target.lastHit=.8;
  emit({type:'combat',attack:'ultimate',attacker:actor.id,target:target.id,...dealt,health:target.health,maxHealth:target.maxHealth,shield:target.shield,maxShield:target.maxShield,shieldDelay:target.shieldDelay,blocked:target.blocking,defeated:false,x:target.x,y:target.y,z:target.z,height:actor.height,force:0,impulse:0});
 }
}
export function updateUltimate(a,players,dt,emit){
 if(a.dead)return;
 const form=FORMS.find(f=>f.id===a.regularForm);
 if(!form)return;
 if(a.ultimatePhase==='ready'&&a.health<=a.maxHealth*.24){
  a.ultimatePhase='warning';a.ultimateTimer=2; a.punching=false;a.stompWindup=0;a.attackLock=0;a.walkSpeed=0;
  ultimateEvent(emit,a,form,'warning');return;
 }
 if(a.ultimatePhase!=='warning')return;
 a.ultimateTimer=Math.max(0,a.ultimateTimer-dt);
 if(a.ultimateTimer)return;
 a.ultimatePhase='spent';
 if(form.id==='crest'){resizeActor(a,a.height*1.35);}
 if(form.id==='mist'){a.dodgeTime=.55;a.dodgeCooldown=3;const nearest=players.filter(alive).sort((p,q)=>distance(p,a)-distance(q,a))[0];if(nearest){const d=Math.max(1,distance(nearest,a));a.knockX=(a.x-nearest.x)/d*7;a.knockZ=(a.z-nearest.z)/d*7;}}
 if(form.id==='stone'||form.id==='ember')pulse(a,players,form,emit);
 ultimateEvent(emit,a,form,'release');
}
export function advanceIslandPacks(session,players,dt,emit){
 const packs=session.islandPacks,player=players.find(alive);
 const island=player&&materialAt(session.terrain,player.x,player.z)>=4?packs.labelAt(player.x,player.z):null;
 // Keep previous pack visible over water close to its shore, but never spawn a new pack across water.
 if(island!=null&&packs.islands.has(island))packs.current=island;
 else if(!player||!packs.islands.get(packs.current)?.actors.some(a=>distance(a,player)<130))packs.current=null;
 const group=packs.islands.get(packs.current);
 if(!group)return [];
 if(!group.initialized&&player&&island===group.id){
  group.spawnRetry=Math.max(0,group.spawnRetry-dt);if(group.spawnRetry)return [];
  group.actors=spawnPack(session.terrain,group,player,session.landmarks??[]);
  if(group.actors.length!==5&&session.journey&&group.journeyAnchor)group.actors=spawnPack(session.terrain,group,group.journeyAnchor,session.landmarks??[],[player]);
  if(group.actors.length!==5){group.actors=[];group.spawnRetry=1;return [];}
  // Preserve partial player-caused victories without replaying death/loot on reload.
  if(session.journey)for(const actor of group.actors)if(session.journey.essenceClaimed.has(actor.id))Object.assign(actor,{dead:true,health:0,shield:0,deadTime:CORPSE_SECONDS+1,fallImpact:true,ultimatePhase:'spent'});
  group.initialized=true;packEvent(emit,'discovered','A pack of five Titans roams this island.',group.id);
 }
 if(!group.initialized)return [];
 for(const actor of group.actors){
  const was=actor.packThreatened;
  updateIndividualAggro(actor,player,dt);
  if(!was&&actor.packThreatened)packEvent(emit,'threatened',actor.name+' noticed you.',group.id);
  updateUltimate(actor,players,dt,emit);
 }
 if(!group.cleared&&group.actors.every(a=>a.dead)){
  group.cleared=true;const boss=group.boss;
  const dx=boss.site.x-(player?.x??boss.site.x),dz=boss.site.z-(player?.z??boss.site.z);
  const bearing=['north','northeast','east','southeast','south','southwest','west','northwest'][(Math.round(Math.atan2(dx,-dz)/(Math.PI/4))+8)%8];
  packEvent(emit,'cleared',`Island pack defeated. Explore ${bearing} at ${boss.spec.minHeight} m or taller to awaken its guardian.`,group.id);
 }
 return group.actors.filter(a=>!a.dead||a.deadTime<CORPSE_SECONDS);
}
export function resetIslandPacks(packs){
 packs.current=null;
 for(const g of packs.islands.values()){g.actors=[];g.initialized=false;g.cleared=false;g.threatened=false;g.spawnRetry=0;}
}

export function regularIdleInput(a,terrain){
 if(a.dead||a.ultimatePhase==='warning'||a.packThreatened)return {};
 const theta=a.aiClock*.21+Number(a.id.split('-').at(-1))*1.7;
 const leash=distance(a,a.home);const r=leash>12?0:8;
 const x=a.home.x+Math.sin(theta)*r,z=a.home.z+Math.cos(theta)*r;
 const dx=x-a.x,dz=z-a.z,d=Math.hypot(dx,dz);
 const step=Math.min(d,2),px=a.x+dx/Math.max(.1,d)*step,pz=a.z+dz/Math.max(.1,d)*step;
 if(d<1.2||materialAt(terrain,px,pz)<4||Math.abs(heightAt(terrain,px,pz)-a.y)>Math.max(1.6,a.height*.28))return {};
 return {yaw:Math.atan2(dx,dz)-Math.PI,forward:.35};
}
