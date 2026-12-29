import {heightAt,materialAt,HALF,random,clamp} from './terrain.js';

export const REST_SECONDS=4,REST_RECHARGE=90;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export function createLandmarks(world){
  const sites=[],rng=random((world.seed||7)*321+159),phase=rng()*Math.PI*2;
  function open(x,z,r=3){
    const y=heightAt(world,x,z);
    if(Math.abs(x)>HALF-30||Math.abs(z)>HALF-30||y<1||materialAt(world,x,z)<4)return false;
    for(let a=0;a<8;a++){
      const nx=x+r*Math.cos(a*Math.PI/4),nz=z+r*Math.sin(a*Math.PI/4);
      if(materialAt(world,nx,nz)<4||Math.abs(heightAt(world,nx,nz)-y)>1.1)return false;
    }
    return !world.buildings.some(b=>dist({x,z},b)<Math.max(b.w,b.d)*.75+r)&&
      !world.trees.some(t=>dist({x,z},t)<r+2)&&
      !world.rocks?.some(t=>dist({x,z},t)<r+t.size)&&
      !sites.some(s=>dist({x,z},s)<45)&&
      !(world.watchpost&&dist({x,z},world.watchpost.start)<40);
  }
  function find(anchor,radii,preferHigh=false){
    if(!anchor)return;
    let best=null,score=-Infinity;
    for(const r of radii)for(let i=0;i<32;i++){
      const a=phase+i*Math.PI/16,x=anchor.x+Math.cos(a)*r,z=anchor.z+Math.sin(a)*r;
      if(!open(x,z,3))continue;
      const y=heightAt(world,x,z);
      let reachable=true,last=anchor.y??heightAt(world,anchor.x,anchor.z);
      for(let j=1;j<=Math.ceil(r/2);j++){
        const f=Math.min(1,j*2/r),px=anchor.x+(x-anchor.x)*f,pz=anchor.z+(z-anchor.z)*f,h=heightAt(world,px,pz);
        if(materialAt(world,px,pz)<4||Math.abs(h-last)>1.65){reachable=false;break;}last=h;
      }
      if(!reachable)continue;
      if(!preferHigh)return {x,z,y};
      const value=y-r*.03;
      if(value>score){best={x,z,y};score=value;}
    }
    return best;
  }
  const refuge=find(world.spawn,[10,12,15,18,22,27,34,44]);
  if(refuge)sites.push({...refuge,id:'refuge',kind:'rest',name:'Lantern Refuge',cooldown:0,visited:false});
  const villages=[...(world.villages||[])].sort((a,b)=>dist(b,world.spawn)-dist(a,world.spawn));
  for(const anchor of [...villages,world.coast]){
    const lookout=find(anchor,[38,50,64,78,90],true);
    if(lookout&&dist(lookout,world.spawn)>120){
      sites.push({...lookout,id:'lookout',kind:'signal',name:'Windward Observatory',cooldown:0,visited:false});break;
    }
  }
  return sites;
}
function valid(actor,site,terrain){
  if(!actor?.active||actor.dead||!actor.grounded||actor.grabbedBy||actor.grabTarget||actor.lastHit>0)return false;
  return dist(actor,site)<=clamp(actor.height*.27+2.5,3,10)&&Math.abs(actor.y-heightAt(terrain,site.x,site.z))<=Math.max(1.3,actor.height*.3);
}
// The refuge is a localized sanctuary, not a general invulnerability flag.
export function sanctuaryEligible(session,player,input={}){
 if(!session.islandPacks||!player?.actor)return false;
 const a=player.actor,site=session.landmarks?.find(s=>s.kind==='rest');
 if(!site||!a.active||a.dead||!a.grounded||a.height>5||a.grabbedBy||a.grabTarget)return false;
 // The sanctuary remains peaceful even when healing is full or recharging.
 if(input.punch||input.stomp||input.rock||a.punching||a.stompWindup||a.rockWindup||a.rockRelease||a.grabWindup||a.rockId)return false;
 // Recent damage or movement must not prevent retreat into the refuge.
 // Actual recovery still requires stillness and all existing rest checks.
 return dist(a,site)<=clamp(a.height*.27+2.5,3,10)&&Math.abs(a.y-heightAt(session.terrain,site.x,site.z))<=Math.max(1.3,a.height*.3);
}
function quiet(actor){return Math.hypot(actor.vx||0,actor.vz||0,actor.knockX||0,actor.knockZ||0)<.65&&!actor.punching&&!actor.stompWindup&&!actor.dodgeTime&&!actor.rockId;}
export function landmarkPrompt(session,player){
  if(!session?.landmarks||!player?.actor)return null;
  const a=player.actor;
  if(a.dead||!a.active)return null;
  const site=session.landmarks.find(s=>dist(a,s)<Math.max(13,a.height*.42));
  if(!site)return null;
  const result={site,enabled:false};
  if(player.rest?.id===site.id)return {...result,text:'Resting · '+Math.ceil(REST_SECONDS-player.rest.elapsed)+' s'};
  if(!valid(a,site,session.terrain))return {...result,text:'Move closer on the ground'};
  if(site.kind==='signal'){
    if(site.visited)return {...result,text:'Signal lit · Return from pause menu'};
    if(a.height<6)return {...result,text:'Grow to 6 m to reach the signal bell'};
    return {...result,enabled:true,text:'Light signal · unlock return route'};
  }
  if(a.height>5)return {...result,text:'Shrink to 5 m or less'};
  if(site.cooldown>0)return {...result,text:(a.sanctuaryProtected?'Sheltered · ':'')+'Lantern recharging · '+Math.ceil(site.cooldown)+' s'};
  if(a.health>=a.maxHealth-.01)return {...result,text:a.sanctuaryProtected?'Sheltered · Vitality full':'Vitality full · Shelter for later'};
  if(!quiet(a))return {...result,text:'Stand still to rest'};
  return {...result,enabled:true,text:'Rest · recover 40% vitality'};
}
export function interactLandmark(session,player,emit){
  const prompt=landmarkPrompt(session,player);
  if(!prompt?.enabled)return false;
  const {site}=prompt,a=player.actor;
  site.visited=true;
  if(site.kind==='signal'){
    a.health=Math.min(a.maxHealth,a.health+a.maxHealth*.2);
    emit({type:'landmark',action:'signal',message:'Observatory lit. Return here from the pause menu; 20% vitality recovered.'});
  }else{
    player.rest={id:site.id,elapsed:0,health:a.health,height:a.height};
    emit({type:'landmark',action:'rest',message:'Keep still and hold your size while the lantern restores you.'});
  }
  return true;
}
export function advanceLandmarks(session,dt,emit){
  if(!session.landmarks)return;
  for(const site of session.landmarks)site.cooldown=Math.max(0,site.cooldown-dt);
  for(const player of session.players.values()){
    if(!player.rest)continue;
    const a=player.actor,s=session.landmarks.find(s=>s.id===player.rest.id);
    const input=player.input||{};
    if(!s||!valid(a,s,session.terrain)||!quiet(a)||a.height>5||Math.abs(a.height-player.rest.height)>.15||a.health<player.rest.health-.01||Math.hypot(input.forward||0,input.right||0)>.1){
      player.rest=null;emit({type:'landmark',action:'interrupted',message:'Rest interrupted. Find stillness to try again.'});continue;
    }
    player.rest.elapsed+=dt;
    if(player.rest.elapsed>=REST_SECONDS){
      a.health=Math.min(a.maxHealth,a.health+a.maxHealth*.4);s.cooldown=REST_RECHARGE;player.rest=null;
      emit({type:'landmark',action:'healed',message:'Refuge restored 40% vitality. Lantern recharges in 90 seconds.'});
    }
  }
}
