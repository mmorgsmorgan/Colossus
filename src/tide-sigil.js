import {clamp,HALF,heightAt,materialAt} from './terrain.js';

export const TIDEWALK_SECONDS=14;
export const TIDE_SURFACE=.45;

/** Pure deterministic placement, only used for an explicitly enabled solo run. */
export function createTideSigils(world){
  const items=[];
  function findNear(anchor,minimum,radii,coastal){
    if(!anchor)return;
    function open(x,z){
      const y=heightAt(world,x,z);
      return Math.abs(x)<HALF-24&&Math.abs(z)<HALF-24&&Number.isFinite(y)&&y>=.5&&materialAt(world,x,z)>=4&&
        !world.buildings.some(b=>Math.hypot(x-b.x,z-b.z)<Math.max(b.w,b.d)*.72+1.4)&&
        !world.trees.some(t=>Math.hypot(x-t.x,z-t.z)<1.45)&&
        !items.some(t=>Math.hypot(x-t.x,z-t.z)<minimum);
    }
    for(const radius of radii)for(let i=0;i<24;i++){
      const a=Math.PI+i*Math.PI/12,x=anchor.x+Math.sin(a)*radius,z=anchor.z+Math.cos(a)*radius;
      if(!open(x,z))continue;
      const y=heightAt(world,x,z);
      if(coastal&&![0,1,2,3,4,5,6,7].some(k=>materialAt(world,x+Math.cos(k*Math.PI/4)*18,z+Math.sin(k*Math.PI/4)*18)<4))continue;
      // The starting sigil must be reachable on foot at 1.8 m, not atop a cliff.
      let last=anchor.y??heightAt(world,anchor.x,anchor.z),walkable=true;
      for(let t=1;t<=Math.ceil(radius/.5);t++){
        const f=Math.min(1,t*.5/Math.max(.5,radius)),px=anchor.x+(x-anchor.x)*f,pz=anchor.z+(z-anchor.z)*f,h=heightAt(world,px,pz);
        if(Math.abs(last-h)>.77||materialAt(world,px,pz)<4||
          world.buildings.some(b=>Math.hypot(px-b.x,pz-b.z)<Math.max(b.w,b.d)*.67+.35)){walkable=false;break;}
        last=h;
      }
      if(!walkable)continue;
      items.push({id:'tide-'+items.length,x,z,y,found:false});
      return true;
    }
  }
  findNear(world.spawn,24,[6,8,10,12,16,20,26],false);
  findNear(world.coast,30,[3,6,9,12,18,24,30],true);
  // Secondary coastal search for unusual seed geography; still reachable terrain.
  for(const village of world.villages||[]){
    if(items.length>=3)break;
    findNear(village,75,[12,18,24,30,36],true);
  }
  return items;
}

export function collectTideSigil(session,player,emit){
  if(!session.sigils)return;
  const a=player.actor;
  if(a.dead){a.tidewalkTime=0;player.sigilCharge=0;return;}
  if(!a.active||!a.grounded||player.sigilCharge||a.tidewalkTime>0)return;
  const reach=clamp(a.height*.27,1.8,7);
  const item=session.sigils.find(i=>!i.found&&Math.hypot(i.x-a.x,i.z-a.z)<=reach&&
    Math.abs(heightAt(session.terrain,i.x,i.z)-a.y)<=Math.max(2,a.height*.65));
  if(!item)return;
  item.found=true;player.sigilCharge=1;
  emit({type:'sigil',action:'collected',id:item.id});
}

export function activateTidewalk(session,player,emit){
  if(!session.sigils)return false;
  const a=player.actor;
  if(!a.active||a.dead||a.grabTarget||a.grabbedBy||player.sigilCharge!==1||a.tidewalkTime>0)return false;
  player.sigilCharge=0;a.tidewalkTime=TIDEWALK_SECONDS+Math.max(0,Math.min(6,a.journeyTideBonus||0));
  if(materialAt(session.terrain,a.x,a.z)<4&&a.y<TIDE_SURFACE){
    a.y=Math.max(TIDE_SURFACE,heightAt(session.terrain,a.x,a.z));a.vy=0;a.grounded=true;
  }
  emit({type:'sigil',action:'activated',duration:a.tidewalkTime});
  return true;
}

export function tidewalkFloor(world,x,z,surface=heightAt(world,x,z)){
  return materialAt(world,x,z)<4?Math.max(surface,TIDE_SURFACE):surface;
}
