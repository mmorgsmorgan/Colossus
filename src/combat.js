import {landingProfile,landingStrike} from './landing-combat.js';
import {recordHitReaction,recordEvade} from './reactions.js';
import {punchStrength,absorbDamage} from './vitality.js';
import {fairNpcStrike} from './group-combat.js';
import {clamp,heightAt,materialAt} from './terrain.js';
import {bodyMass,scaleOf,fistAt,swingDuration} from './body.js';
import {punchProfile} from './punch.js';
import {GRAPPLE_HOLD,TECHNIQUE_HEIGHT,THROW_HEIGHT} from './techniques.js';

function segmentDistance(a,b,p) {
  const vx=b.x-a.x,vz=b.z-a.z,den=vx*vx+vz*vz;
  const t=den?clamp(((p.x-a.x)*vx+(p.z-a.z)*vz)/den,0,1):0;
  return Math.hypot(a.x+vx*t-p.x,a.z+vz*t-p.z);
}

function combatTarget(target,attacker) {
  return target!==attacker&&!(attacker.npc&&!target.npc&&target.sanctuaryProtected)&&!(target.npc&&attacker.npc&&attacker.sandboxCombat)&&!target.dead&&(target.npc||target.active!==false)&&!(target.invulnerable>0);
}

export function hittable(target,attacker) {
  return combatTarget(target,attacker)&&!(target.dodgeTime>0);
}

function openCounter(attacker,target) {
  if(target.npc||attacker.role!=='juggernaut'||!(attacker.attackLock>0))return false;
  target.counterTarget=attacker.id;
  target.counterTime=1.05;
  target.counterBuffer=0;
  return true;
}

export function resolveRockHit(rock,target,at,emit) {
  if(rock.thrower.npc&&!target.npc&&target.sanctuaryProtected)return;
  const dx=rock.vx,dz=rock.vz,distance=Math.hypot(dx,dz);
  const damage=18+rock.size*25;
  const impulse=clamp((3+rock.size*4)*Math.sqrt(rock.thrower.height/target.height),2,16);
  strike(rock.thrower,target,{dx,dz,distance,damage,impulse,force:rock.size**3*9500,...at,attack:'rock'},emit);
}

function strike(attacker,target,{dx,dz,distance,damage,impulse,force,x,y,z,attack,directCrush=false},emit) {
  const facing=(-dx*Math.sin(target.yaw)-dz*Math.cos(target.yaw))/distance;
  const blocked=target.blocking&&facing>.25;
  // Encounter-specific weaknesses reward reading an attack rather than
  // simply increasing your height. Legacy expedition balance is unchanged.
  if(target.undying&&!blocked){
    if(target.undyingVariant==='bone'&&target.dodgeCooldown>0&&!target.dodgeTime)damage*=1.24;
    if(target.undyingVariant==='relic'&&attack==='counter')damage*=1.35;
    if(target.undyingVariant==='shadow'&&target.stompCooldown>0&&!target.stompWindup)damage*=1.28;
  }
  damage*=blocked?(attack==='heavy'?.48:.22):1;
  impulse*=blocked?(attack==='heavy'?.4:.23):1;
  ({damage,impulse}=fairNpcStrike(attacker,target,damage,impulse));
  if(damage<=0)return 0;
  const beforeHealth=target.health;
  const dealt=absorbDamage(target,damage,attack,blocked);
  damage=dealt.damage;
  target.lastHit=2;
  target.guardHit=blocked?.35:0;
  target.knockX+=(dx/distance)*impulse;
  target.knockZ+=(dz/distance)*impulse;
  const stability=target.role==='juggernaut'&&impulse<10?.55:1;
  target.stagger=Math.max(target.stagger,blocked?.12:clamp(impulse*.055,.18,target.sandboxCombat&&attacker.npc?.25:1.1)*stability);
  target.fallYaw=Math.atan2(dx,dz);
  recordHitReaction(attacker,target,{dx,dz,distance,impulse,damage,y,blocked,attack});
  if(!blocked&&impulse>14){target.fallTime=1.4;target.vy=Math.max(target.vy,Math.min(6,impulse*.18));target.grounded=false;}
  if(target.sandboxRegular&&target.ultimatePhase!=='spent'&&target.health===0){if(attack==='landing'&&directCrush&&!blocked)target.ultimatePhase='spent';else target.health=1;}
  if(attack==='landing'){dealt.healthDamage=Math.max(0,beforeHealth-target.health);damage=dealt.healthDamage+dealt.shieldDamage;}
  if(target.health===0){target.dead=true;target.deadTime=0;target.blocking=false;target.punching=false;target.fallTime=0;target.killedBy=attacker.name;}
  emit({type:'combat',attack,attacker:attacker.id,target:target.id,damage,shieldDamage:dealt.shieldDamage,healthDamage:dealt.healthDamage,shield:target.shield,maxShield:target.maxShield,shieldDelay:target.shieldDelay,blocked,defeated:target.dead,health:target.health,maxHealth:target.maxHealth,x,y,z,height:attacker.height,force,impulse,hitReaction:target.hitReaction,hitReactionTime:target.hitReactionTime,strikeReaction:attacker.strikeReaction});
  return impulse;
}
export function resolveCombat(actors,dt,emit=()=>{},impact=()=>{}) {
  for(const attacker of actors) {
    if(attacker.dead||!attacker.punching)continue;
    const duration=swingDuration(attacker),progress=attacker.punchTime/duration;
    const {contactStart,contactEnd}=punchProfile(attacker.punchKind),heavy=attacker.punchKind==='heavy';
    if(attacker.npc&&progress<contactStart+.02){
      const focus=actors.filter(a=>a.id!==attacker.id&&!a.dead&&(a.npc||a.active)&&Math.hypot(a.x-attacker.x,a.z-attacker.z)<attacker.height*.7+a.height*.15).sort((a,b)=>Math.hypot(a.x-attacker.x,a.z-attacker.z)-Math.hypot(b.x-attacker.x,b.z-attacker.z))[0];
      attacker.punchAimY=focus?focus.y+Math.min(attacker.height*.73,focus.height*.68):attacker.y+attacker.height*.73;attacker.punchLow=focus?clamp(1-focus.height/attacker.height,0,.85):0;
    }
    if(progress<contactStart||progress>contactEnd)continue;
    const prev=fistAt(attacker,Math.max(contactStart,(attacker.punchTime-dt)/duration)),fist=fistAt(attacker,progress);
    attacker.hitTargets??=[];
    for(const target of actors) {
      if(!combatTarget(target,attacker)||attacker.hitTargets.includes(target.id))continue;
      const radius=target.height*.13+attacker.height*.055;
      const shoulder={x:attacker.x+Math.sin(attacker.yaw)*attacker.height*.1,z:attacker.z+Math.cos(attacker.yaw)*attacker.height*.1};
      if(fist.y<target.y-target.height*.03||fist.y>target.y+target.height*1.03||Math.min(segmentDistance(prev,fist,target),segmentDistance(shoulder,fist,target))>radius)continue;
      const dx=target.x-attacker.x,dz=target.z-attacker.z,distance=Math.max(.01,Math.hypot(dx,dz));
      if((dx*Math.sin(attacker.yaw)+dz*Math.cos(attacker.yaw))/distance<.05)continue;
      if(target.dodgeTime>0){
        recordEvade(attacker,target);
        // A dodged Ironjaw swing stays resolved for this target through follow-through.
        if(heavy&&openCounter(attacker,target))attacker.hitTargets.push(target.id);
        continue;
      }
      attacker.hitTargets.push(target.id);
      const counter=attacker.punchKind==='counter'&&attacker.punchCounterTarget===target.id;
      const momentum=1+Math.min(1.1,attacker.walkSpeed/(7.4*Math.sqrt(scaleOf(attacker.height))))*.45;
      const damage=punchStrength(attacker.height)*momentum*(heavy?1.62:counter?1.32:1);
      const ratio=Math.sqrt(bodyMass(attacker.height)/bodyMass(target.height));
      const rawImpulse=clamp((1.8+Math.sqrt(attacker.height)*1.3)*ratio*(heavy?1.58:counter?1.27:1),.8,32);
      const impulse=strike(attacker,target,{dx,dz,distance,damage,impulse:rawImpulse,force:bodyMass(attacker.height)*momentum,...fist,attack:heavy?'heavy':counter?'counter':'punch'},emit);
      // A fist that drives a giant into its surroundings transfers momentum.
      if(impulse>5)impact({kind:'collision',x:target.x,z:target.z,height:Math.max(target.height,attacker.height*.5),yaw:target.fallYaw,force:bodyMass(attacker.height)*impulse*.18,actor:attacker.id});
    }
  }
}

function dropGrip(holder,target){
  if(target?.grabbedBy===holder.id)target.grabbedBy=null;
  holder.grabTarget=null;
  holder.grabTime=0;
}

function releaseGrapple(holder,target,emit){
  const thrown=holder.height>=THROW_HEIGHT;
  const dx=Math.sin(holder.yaw),dz=Math.cos(holder.yaw);
  const ratio=Math.sqrt(holder.height/target.height);
  const impulse=clamp((thrown?9+Math.sqrt(holder.height)*2:4+Math.sqrt(holder.height))*ratio,5,30);
  const damage=(thrown?12+Math.sqrt(holder.height)*4:5+Math.sqrt(holder.height)*2)*ratio;
  dropGrip(holder,target);
  strike(holder,target,{dx,dz,distance:1,damage,impulse,force:bodyMass(holder.height)*impulse,x:target.x,y:target.y+target.height*.55,z:target.z,attack:thrown?'throw':'shove'},emit);
  if(thrown&&!target.dead){
    target.vy=Math.max(target.vy,4.5+Math.sqrt(holder.height)*.65);
    target.grounded=false;
    target.fallTime=Math.max(target.fallTime,1.2);
  }
}

function grappleRange(holder,target){
  return holder.height*.36+target.height*.12;
}

export function resolveGrapples(actors,dt,emit=()=>{}){
  for(const target of actors){
    if(target.grabbedBy&&!actors.some(holder=>holder.id===target.grabbedBy&&holder.grabTarget===target.id))target.grabbedBy=null;
  }
  for(const holder of actors){
    if(!holder.grabTarget)continue;
    const target=actors.find(actor=>actor.id===holder.grabTarget);
    holder.grabTime=Math.max(0,holder.grabTime-dt);
    const clear=target?.grabbedBy===holder.id&&!target.dead&&!holder.dead&&holder.active&&target.active&&holder.height>=TECHNIQUE_HEIGHT&&
      Math.hypot(holder.x-target.x,holder.z-target.z)<=grappleRange(holder,target)*1.15&&target.height<=holder.height*1.2;
    if(!clear||holder.stagger>.35||holder.fallTime||target.fallTime||!holder.grabTime){dropGrip(holder,target);continue;}
    if(target.grabEscape){
      dropGrip(holder,target);
      target.dodgeCooldown=1.3;
      target.dodgeTime=.26;target.dodgeRecoveryTime=.44;target.dodgeDirX=Math.cos(target.yaw);target.dodgeDirZ=-Math.sin(target.yaw);
      target.knockX=Math.cos(target.yaw)*Math.max(7,target.height*.28);
      target.knockZ=-Math.sin(target.yaw)*Math.max(7,target.height*.28);
      emit({type:'grapple',action:'escape',attacker:holder.id,target:target.id});
      continue;
    }
    if(holder.grabRelease)releaseGrapple(holder,target,emit);
  }
  for(const holder of actors){
    if(!holder.grabContact||holder.dead||holder.grabTarget||holder.grabbedBy||holder.stagger>=.2||holder.height<TECHNIQUE_HEIGHT)continue;
    let nearest,range=Infinity;
    for(const target of actors){
      if(!hittable(target,holder)||!target.grounded||target.grabTarget||target.grabbedBy||target.height>holder.height*1.18||target.height<holder.height*.42)continue;
      const dx=target.x-holder.x,dz=target.z-holder.z,d=Math.hypot(dx,dz);
      if(d<.1||d>=range||d>grappleRange(holder,target)||Math.abs(target.y-holder.y)>holder.height*.18)continue;
      if((dx*Math.sin(holder.yaw)+dz*Math.cos(holder.yaw))/d<.62)continue;
      nearest=target;
      range=d;
    }
    if(!nearest)continue;
    holder.grabTarget=nearest.id;
    holder.grabTime=GRAPPLE_HOLD;
    nearest.grabbedBy=holder.id;
    const angle=Math.atan2(nearest.x-holder.x,nearest.z-holder.z);
    if(holder.npc)holder.yaw=angle;
    if(nearest.npc)nearest.yaw=angle+Math.PI;
    for(const actor of [holder,nearest]){
      actor.vx=actor.vz=actor.knockX=actor.knockZ=actor.walkSpeed=0;
      actor.punching=actor.blocking=false;
      actor.grabWindup=actor.stompWindup=0;
    }
    emit({type:'grapple',action:'hold',attacker:holder.id,target:nearest.id});
  }
}

export function stompRadius(height) {
  return Math.max(2.8,height*(height>=30?.67:.53));
}

export function resolveStomp(event,actors,emit) {
  const attacker=actors.find(actor=>actor.id===event.actor);
  if(!attacker||attacker.dead||attacker.height<4)return;
  const radius=stompRadius(attacker.height);
  for(const target of actors){
    if(!combatTarget(target,attacker)||!target.grounded||Math.abs(target.y-attacker.y)>Math.max(1.3,attacker.height*.18))continue;
    const dx=target.x-event.x,dz=target.z-event.z,distance=Math.max(.01,Math.hypot(dx,dz));
    if(distance>radius+target.height*.08)continue;
    if(target.dodgeTime>0){recordEvade(attacker,target,'stomp');openCounter(attacker,target);continue;}
    const power=1-.55*Math.min(1,distance/radius);
    const massRatio=Math.sqrt(bodyMass(attacker.height)/bodyMass(target.height));
    const damage=(10+12*Math.sqrt(scaleOf(attacker.height)))*power;
    const impulse=clamp((3+Math.sqrt(attacker.height))*massRatio*power,1,24);
    strike(attacker,target,{dx,dz,distance,damage,impulse,force:event.force,x:target.x,y:target.y,z:target.z,attack:'stomp'},emit);
  }
}

// Called only for a server/local-session authoritative, grounded player landing.
export function resolveLanding(event,actors,emit){
 const profile=landingProfile(event),attacker=actors.find(actor=>actor.id===event.actor);
 if(!profile||!attacker||attacker.npc||!attacker.active||attacker.dead||!attacker.grounded||attacker.sanctuaryProtected)return 0;
 let count=0;
 for(const target of actors){
  if(!target.npc||!combatTarget(target,attacker)||!target.grounded||target.sanctuaryProtected||target.active===false||Math.abs(target.y-attacker.y)>Math.max(1.6,Math.min(7,profile.height*.11)))continue;
  let dx=target.x-event.x,dz=target.z-event.z;const actual=Math.hypot(dx,dz);
  const hit=landingStrike(profile,target,actual);if(!hit||hit.damage<1)continue;
  if(target.dodgeTime>0){recordEvade(attacker,target,'landing');continue;}
  let distance=actual;if(distance<.01){dx=-Math.sin(target.yaw);dz=-Math.cos(target.yaw);distance=1;}
  // Low contact / ground recoil, not an extra environmental collision or a second landing.
  strike(attacker,target,{dx,dz,distance,damage:hit.damage,impulse:hit.impulse,force:event.force,x:target.x,y:target.y+target.height*.16,z:target.z,attack:'landing',directCrush:hit.crush},emit);
  count++;
 }
 return count;
}

function steer(bot,input,terrain) {
  if(!terrain||(!input.forward&&!input.right))return input;
  const y=heightAt(terrain,bot.x,bot.z),step=Math.max(2,bot.height*.29),s=Math.sin(input.yaw),c=Math.cos(input.yaw);
  const fromWater=materialAt(terrain,bot.x,bot.z)<4;
  const clear=(f,r)=>{
    const x=bot.x+(-s*f+c*r)*step,z=bot.z+(-c*f-s*r)*step;
    return heightAt(terrain,x,z)-y<Math.max(.7,bot.height*.29)&&(fromWater||materialAt(terrain,x,z)>=4);
  };
  if(clear(input.forward??0,input.right??0))return input;
  const right=[1,-1].find(side=>clear(0,side))||0;
  return {...input,forward:0,right};
}

function ironjawInput(bot,target,yaw,distance,reach,level) {
  const approach={yaw,faceYaw:yaw+Math.PI,forward:clamp((distance-reach*.78)/(reach*.38),0,1),run:distance>reach*1.75};
  const linedUp=Math.cos(approach.faceYaw-bot.yaw)>.988;
  if(!level||!linedUp||!bot.grounded||bot.stagger>=.2||bot.fallTime||target.invulnerable>0)return approach;

  const commit={yaw,faceYaw:bot.yaw};
  const heightGap=Math.abs(target.y-bot.y);
  if(target.blocking&&target.grounded&&!target.grabTarget&&!target.grabbedBy&&
    target.height>=bot.height*.42&&target.height<=bot.height*1.18&&heightGap<bot.height*.18&&
    distance<grappleRange(bot,target)*.93&&!bot.grabCooldown&&!bot.stompLatch){
    return {...commit,block:true,stomp:true,recovery:.8};
  }
  const heavy=distance<reach&&!bot.punchCooldown&&!bot.punchLatch;
  const stomp=target.grounded&&heightGap<=Math.max(1.3,bot.height*.18)&&distance<stompRadius(bot.height)*.84&&
    !bot.stompCooldown&&!bot.stompLatch;
  if(stomp&&(!heavy||bot.lastRivalAttack==='heavy'))return {...commit,stomp:true,recovery:.72};
  if(heavy)return {...commit,block:true,punch:true,recovery:.45};
  return approach;
}

export function ironjawAttack(bot) {
  if(bot.role!=='juggernaut'||bot.dead||bot.grabTarget||bot.grabbedBy||!(bot.attackLock>0))return null;
  if(bot.grabWindup>0)return 'grab';
  if(bot.stompWindup>0)return 'stomp';
  if(bot.punching&&bot.punchTime<swingDuration(bot)*punchProfile(bot.punchKind).contactEnd)return 'heavy';
  return 'recovering';
}

export function rivalInput(bot,actors,terrain) {
  if(bot.dead)return {};
  if(bot.grabTarget)return {punch:bot.grabTime<.79};
  if(bot.grabbedBy)return {dodge:bot.role==='hunter'||Math.sin(bot.aiClock*1.8)>.62};
  if((bot.role==='juggernaut'||bot.undyingVariant==='shadow'&&bot.undying)&&bot.attackLock>0)return {faceYaw:bot.yaw};
  const awareness=Math.max(bot.role==='hunter'?32:45,bot.height*1.7);
  let target,d=awareness;
  for(const actor of actors){
    if(actor.dead||!actor.active)continue;
    const distance=Math.hypot(actor.x-bot.x,actor.z-bot.z);
    if(distance<d){target=actor;d=distance;}
  }
  const homeDistance=bot.home?Math.hypot(bot.x-bot.home.x,bot.z-bot.home.z):0;
  if(!target||homeDistance>awareness*1.6){
    if(homeDistance<3)return {};
    const yaw=Math.atan2(bot.home.x-bot.x,bot.home.z-bot.z)-Math.PI;
    return steer(bot,{yaw,forward:1},terrain);
  }
  const dx=target.x-bot.x,dz=target.z-bot.z,yaw=Math.atan2(dx,dz)-Math.PI;
  const reach=bot.height*.42+target.height*.12;
  const level=Math.abs(target.y-bot.y)<bot.height*.75;
  if(bot.role==='juggernaut')return steer(bot,ironjawInput(bot,target,yaw,d,reach,level),terrain);
  const threat=target.punching&&target.punchTime<swingDuration(target)*.48&&d<target.height*.61+bot.height*.2&&
    (-dx*Math.sin(target.yaw)-dz*Math.cos(target.yaw))/Math.max(.01,d)>.3;
  const strikeRange=level&&d<reach*1.16;
  const pulse=Math.sin(bot.aiClock*1.3);
  const right=pulse<0?-1:1;
  const low=bot.health<bot.maxHealth*.3;
  let input;
  if(bot.role==='hunter'){
    const evade=threat&&bot.dodgeCooldown===0&&(bot.undyingVariant==='bone'&&bot.undying||pulse>-.5);
    const retreat=low&&pulse>.58&&d<reach*2.3;
    const orbit=!retreat&&!evade&&!strikeRange&&d<reach*2.7;
    input={yaw,forward:retreat?-.8:orbit?.66:d>reach*.91?1:0,right:evade?right:orbit?right*.68:0,run:evade||d>reach*2,dodge:evade,punch:strikeRange&&!retreat&&!evade,block:threat&&!evade&&pulse<.15};
  }else if(bot.role==='ancient'){
    const wave=level&&d<stompRadius(bot.height)*.82&&bot.stompCooldown===0&&!bot.punching&&!bot.stompWindup&&(!threat||low);
    input={yaw,forward:wave?0:d>reach*.9?1:0,right:!wave&&low&&d>reach*.8&&d<reach*1.3?right*.45:0,punch:strikeRange&&!wave&&!bot.stompWindup,stomp:wave,block:threat&&!wave&&!bot.stompWindup&&!low,...(wave&&bot.undying?{faceYaw:bot.yaw,recovery:1.1}:{})};
  }else return {};
  return steer(bot,input,terrain);
}
