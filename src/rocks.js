import { HALF, clamp, heightAt, materialAt } from './terrain.js';
import { hittable, resolveRockHit } from './combat.js';
import { ROCK_FOLLOW_THROUGH, ROCK_HEIGHT, ROCK_WINDUP, ROCK_LIFT } from './techniques.js';

const GRAVITY=19;
const MAX_FLIGHTS=12;

export function canLiftRock(actor,rock) {
  return Number.isFinite(rock?.size)&&rock.size>0&&actor.height>=ROCK_HEIGHT&&rock.size<=actor.height*.25*(actor.rockLeverage||1);
}

export function throwable(rock){return rock.supply||rock.kind%2===0;}

export function nearbyRock(terrain,actor,occupied) {
  if(actor.height<ROCK_HEIGHT)return;
  let nearest,distance=Infinity;
  const reach=Math.max(2.6,actor.height*.29);
  for(const rock of terrain.rocks||[]){
    if(!throwable(rock)||occupied.has(rock.id)||!canLiftRock(actor,rock))continue;
    const d=Math.hypot(rock.x-actor.x,rock.z-actor.z);
    if(d>reach+Math.min(rock.size*.45,actor.height*.12)||Math.abs(heightAt(terrain,rock.x,rock.z)-actor.y)>Math.max(1.5,actor.height*.23))continue;
    // Prefer an equally close stone already in front of the actor, but
    // never require precise facing just to acquire a nearby rock.
    const ahead=((rock.x-actor.x)*Math.sin(actor.yaw)+(rock.z-actor.z)*Math.cos(actor.yaw))/Math.max(.01,d);
    const score=d+(1-ahead)*Math.min(.5,actor.height*.035);
    if(score>=distance)continue;
    nearest=rock;distance=score;
  }
  return nearest;
}

export function stepRockFlight(rock,dt){
  return {x:rock.x+rock.vx*dt,y:rock.y+rock.vy*dt-GRAVITY*dt*dt*.5,z:rock.z+rock.vz*dt,vy:rock.vy-GRAVITY*dt};
}

export function rockCarryPoint(actor,size){
  const load=Math.min(1,(actor.rockWindup||0)/ROCK_WINDUP);
  const reach=actor.height*(.35-.17*load)+size*.46;
  return {x:actor.x+Math.sin(actor.yaw)*reach,y:actor.y+actor.height*(.69+.08*load),z:actor.z+Math.cos(actor.yaw)*reach};

}

export function rockState(session){return [...session.rocks.values()];}

function flightAvailable(session){
  let active=0;
  for(const rock of session.rocks.values())if(rock.action==='throw'&&++active>=MAX_FLIGHTS)return false;
  return true;
}

function changeRock(session,rock,emit){
  if(rock.action==='return')session.rocks.delete(rock.id);
  else session.rocks.set(rock.id,rock);
  emit({type:'rock',...rock});
}

export function dropRock(session,actor,emit){
  if(!actor.rockId)return;
  const id=actor.rockId;
  actor.rockId=null;
  actor.rockWindup=0;
  actor.rockLift=0;
  actor.rockSize=0;
  if(session.rocks.get(id)?.owner===actor.id)changeRock(session,{id,action:'return',owner:actor.id},emit);
}

export function updateRockInput(session,actor,input,dt,emit){
  const edge=!!input.rock&&!actor.rockLatch;
  actor.rockLatch=!!input.rock;
  if(actor.rockLift>0)actor.rockLift=Math.max(0,actor.rockLift-dt);
  if(actor.rockRelease>0)actor.rockRelease=Math.max(0,actor.rockRelease-dt);
  const canAct=actor.active&&!actor.dead&&!actor.fallTime&&!actor.grabTarget&&!actor.grabbedBy&&actor.stagger<.2&&actor.grounded;
  if(actor.rockId){
    const held=session.rocks.get(actor.rockId);
    if(!held||!canLiftRock(actor,held)||actor.dead||!actor.active||actor.grabbedBy){dropRock(session,actor,emit);return;}
    if(actor.rockWindup>0){
      actor.rockWindup=canAct?Math.max(0,actor.rockWindup-dt):0;
      if(canAct&&!actor.rockWindup&&flightAvailable(session)){
        const yaw=actor.yaw;
        const position=rockCarryPoint(actor,held.size),speed=22+Math.sqrt(actor.height)*4.2;
        actor.rockRelease=ROCK_FOLLOW_THROUGH;
        actor.rockId=null;
        actor.rockLift=0;
        const vy=-Math.sqrt(actor.height);
        changeRock(session,{...held,...position,action:'throw',age:0,vx:Math.sin(yaw)*speed,vy,vz:Math.cos(yaw)*speed,thrower:{id:actor.id,name:actor.name,height:actor.height}},emit);
      }
    }else if(edge&&canAct&&flightAvailable(session)){
      actor.rockWindup=ROCK_WINDUP;
    }
    return;
  }
  if(!edge||!canAct||actor.punching||actor.grabWindup||actor.stompWindup||actor.rockRelease>0)return;
  const source=nearbyRock(session.terrain,actor,session.rocks);
  if(!source)return;
  actor.rockId=source.id;
  actor.rockSize=source.size;
  actor.rockLift=ROCK_LIFT;
  changeRock(session,{id:source.id,action:'hold',owner:actor.id,size:source.size,x:source.x,y:heightAt(session.terrain,source.x,source.z)+source.size*.45,z:source.z},emit);
}

function sphereContact(start,end,x,y,z,radius){
  const dx=end.x-start.x,dy=end.y-start.y,dz=end.z-start.z;
  const ox=start.x-x,oy=start.y-y,oz=start.z-z;
  const c=ox*ox+oy*oy+oz*oz-radius*radius;
  if(c<=0)return 0;
  const a=dx*dx+dy*dy+dz*dz,b=ox*dx+oy*dy+oz*dz,disc=b*b-a*c;
  if(!a||disc<0)return Infinity;
  const time=(-b-Math.sqrt(disc))/a;
  return time>=0&&time<=1?time:Infinity;
}

function groundContact(terrain,start,end,radius){
  const steps=Math.max(1,Math.ceil(Math.hypot(end.x-start.x,end.z-start.z)/1.25));
  for(let i=1;i<=steps;i++){
    const t=i/steps,x=start.x+(end.x-start.x)*t,z=start.z+(end.z-start.z)*t;
    const floor=Math.max(materialAt(terrain,x,z)<4?.45:-Infinity,heightAt(terrain,x,z));
    const y=start.y+(end.y-start.y)*t;
    if(y-radius<=floor)return t;
    for(const building of terrain.buildings){
      if(Math.abs(x-building.x)>building.w+radius||Math.abs(z-building.z)>building.d+radius||terrain.destroyed.has(building.id))continue;
      const dx=x-building.x,dz=z-building.z,cs=Math.cos(building.angle),sn=Math.sin(building.angle);
      if(Math.abs(dx*cs-dz*sn)<=building.w*.5+radius&&Math.abs(dx*sn+dz*cs)<=building.d*.5+radius&&y+radius>=building.y&&y-radius<=building.y+building.h)return t;
    }
  }
  return Infinity;
}

export function advanceRocks(session,actors,dt,emit,combat,impact){
  for(const rock of session.rocks.values()){
    if(rock.action==='hold'){
      const owner=actors.find(actor=>actor.id===rock.owner&&actor.rockId===rock.id);
      if(!owner){changeRock(session,{id:rock.id,action:'return',owner:rock.owner},emit);continue;}
      if(owner.dead||owner.grabbedBy)dropRock(session,owner,emit);
    }
    if(rock.action!=='throw')continue;
    const end=stepRockFlight(rock,dt);
    let time=groundContact(session.terrain,rock,end,rock.size*.63),target;
    for(const actor of actors){
      if(actor.id===rock.owner||!hittable(actor,rock.thrower))continue;
      for(const level of [.31,.63]){
        const contact=sphereContact(rock,end,actor.x,actor.y+actor.height*level,actor.z,actor.height*.21+rock.size*.63);
        if(contact<time){time=contact;target=actor;}
      }
    }
    const ward=session.defense?.status==='active'?session.defense.ward:null;
    if(ward){
      const contact=sphereContact(rock,end,ward.x,heightAt(session.terrain,ward.x,ward.z)+2,ward.z,2+rock.size*.63);
      if(contact<time){time=contact;target=null;}
    }
    rock.age+=dt;
    if(time!==Infinity||rock.age>=3.5||Math.max(Math.abs(end.x),Math.abs(end.z))>=HALF-2){
      const fraction=clamp(time,0,1),at={x:rock.x+(end.x-rock.x)*fraction,y:rock.y+(end.y-rock.y)*fraction,z:rock.z+(end.z-rock.z)*fraction};
      changeRock(session,{id:rock.id,action:'break',owner:rock.owner},emit);
      if(target)resolveRockHit(rock,target,at,combat);
      if(time!==Infinity)impact({kind:'rock',actor:rock.owner,...at,height:Math.max(4,rock.size*3.2),yaw:Math.atan2(rock.vx,rock.vz),force:rock.size**3*9500});
      continue;
    }
    Object.assign(rock,end);
  }
}
