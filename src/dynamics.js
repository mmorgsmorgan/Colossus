import {createFootPlant,advanceFootPlant,gaitBlend} from './locomotion.js';
import {shieldCapacity,rechargeShield} from './vitality.js';
import {heightAt,materialAt,clamp,HALF} from './terrain.js';
import {impactProfile,destructibleRadius,objectImpactDamage,structureDamageStage} from './impact-profile.js';
import {MIN_HEIGHT,MAX_HEIGHT,bodyMass,scaleOf,maxHealth,resizeActor,punchDuration,swingDuration} from './body.js';
import {punchProfile} from './punch.js';
import {updateSprint} from './movement.js';
import {tidewalkFloor} from './tide-sigil.js';
import {waterMotion,waterContactState,waterCrossing} from './environment-response.js';
import {TECHNIQUE_HEIGHT,GRAPPLE_COOLDOWN,grappleWindupTime,stompWindupTime} from './techniques.js';
export {MIN_HEIGHT,MAX_HEIGHT,bodyMass,scaleOf} from './body.js';
export function createActor(id,name,spawn) {
  return {id,name,x:spawn.x,z:spawn.z,y:Math.max(.2,spawn.y),yaw:Math.PI,height:1.8,vy:0,vx:0,vz:0,grounded:true,gait:0,stepIndex:0,stompCooldown:0,stompWindup:0,jumpLatch:false,stompLatch:false,distance:0,walkSpeed:0,stamina:100,sprinting:false,sprintExhausted:false,phase:0,health:maxHealth(1.8),maxHealth:maxHealth(1.8),shield:shieldCapacity(1.8),maxShield:shieldCapacity(1.8),shieldDelay:0,dead:false,deadTime:0,fallYaw:0,fallTime:0,fallImpact:false,knockX:0,knockZ:0,stagger:0,lastHit:0,guardHit:0,invulnerable:1.5,punching:false,punchTime:0,punchCooldown:0,punchSide:1,punchSeq:0,punchLatch:false,punchKind:'light',punchLength:0,grabTarget:null,grabbedBy:null,grabTime:0,grabWindup:0,grabCooldown:0,blocking:false,dodgeTime:0,dodgeCooldown:0,active:false,growthMode:'hold'};
}
export function phaseOf(h){return h<4?'HUMAN':h<12?'AWAKENING':h<30?'TITAN':h<60?'TOWERING':'COLOSSAL';}

export function locksFacing(actor){
  return actor.punching||actor.stompWindup>0||actor.grabWindup>0||actor.grabContact||actor.grabTarget||actor.grabbedBy||
    actor.rockWindup>0||actor.rockRelease>0||actor.dodgeTime>0||actor.fallTime>0;
}

export function simulateActor(a,input,dt,world,emit=()=>{},rate=1) {
  const prevX=a.x,prevZ=a.z,scale=scaleOf(a.height),mass=bodyMass(a.height);
  for(const key of ['stagger','lastHit','guardHit','invulnerable','punchCooldown','dodgeCooldown','dodgeTime','fallTime','hitReactionTime','dodgeRecoveryTime','evadeSuccessTime'])a[key]=Math.max(0,(a[key]||0)-dt);
  rechargeShield(a,dt);
  if(a.tidewalkTime>0)a.tidewalkTime=Math.max(0,a.tidewalkTime-dt);
  const tidewalk=!a.npc&&!a.dead&&a.tidewalkTime>0;
  if(a.dead&&a.tidewalkTime)a.tidewalkTime=0;
  if(a.grabCooldown>0)a.grabCooldown=Math.max(0,a.grabCooldown-dt);
  if(a.attackLock>0)a.attackLock=Math.max(0,a.attackLock-dt);
  if(a.counterTime>0){
    a.counterTime=Math.max(0,a.counterTime-dt);
    if(!a.counterTime)a.counterTarget=null;
  }
  if(a.counterBuffer>0)a.counterBuffer=Math.max(0,a.counterBuffer-dt);
  a.grabContact=false;
  if(a.dead) {
    a.deadTime+=dt;a.walkSpeed=0;a.sprinting=false;if(a.footPlant){a.footPlant.wasEnabled=false;a.footPlant.walk=a.footPlant.run=0;}a.punching=false;a.blocking=false;
    a.x=clamp(a.x+a.knockX*dt,-HALF+20,HALF-20);a.z=clamp(a.z+a.knockZ*dt,-HALF+20,HALF-20);
    a.knockX*=Math.exp(-dt*3);a.knockZ*=Math.exp(-dt*3);a.y=heightAt(world,a.x,a.z);
    if(a.deadTime>Math.max(1.15,.6+Math.sqrt(a.height/9.81)*.9)&&!a.fallImpact){a.fallImpact=true;emit({kind:'fall',x:a.x+Math.sin(a.fallYaw)*a.height*.35,z:a.z+Math.cos(a.fallYaw)*a.height*.35,height:a.height,yaw:a.fallYaw,force:mass*Math.sqrt(9.81*a.height),actor:a.id});}
    return;
  }
  const carrying=!!a.rockId,throwing=carrying||a.rockRelease>0;
  const punchEdge=input.punchPressed??(input.punch&&!a.punchLatch),stompEdge=input.stomp&&!a.stompLatch;
  if(a.grabTarget||a.grabbedBy){
    a.punchLatch=!!input.punch;
    a.stompLatch=!!input.stomp;
    a.jumpLatch=!!input.jump;
    a.grabRelease=!!punchEdge;
    a.grabEscape=!!input.dodge&&a.dodgeCooldown===0;
    a.blocking=false;
    a.walkSpeed=0;a.sprinting=false;if(a.footPlant){a.footPlant.wasEnabled=false;a.footPlant.walk=a.footPlant.run=0;}
    return;
  }
  const skilled=a.height>=TECHNIQUE_HEIGHT,canAct=a.stagger<.2&&a.fallTime===0;
  const grapple=skilled&&stompEdge&&(input.block||input.grab);
  if(a.grabWindup>0){
    a.grabWindup=canAct&&a.grounded?Math.max(0,a.grabWindup-dt):0;
    a.grabContact=canAct&&a.grounded&&a.grabWindup===0;
  }else if(grapple&&a.grounded&&canAct&&!throwing&&!a.punching&&!a.stompWindup&&!a.grabCooldown){
    a.grabWindup=grappleWindupTime(a);
    a.grabCooldown=GRAPPLE_COOLDOWN;
    if(input.recovery)a.attackLock=a.grabWindup+input.recovery;
  }
  const reaching=a.grabWindup>0||a.grabContact;
  const heavy=skilled&&punchEdge&&(input.block||input.heavy)&&a.grounded;
  if(punchEdge&&a.counterTime>0&&!input.block&&!input.heavy)a.counterBuffer=.18;
  const counter=a.counterTime>0&&a.counterBuffer>0&&a.grounded&&!input.block&&!input.heavy;
  a.blocking=!!input.block&&!throwing&&!a.punching&&!reaching&&canAct;
  if((input.punch||counter)&&!throwing&&(!a.blocking||heavy)&&!reaching&&!a.punching&&!a.stompWindup&&a.punchCooldown===0&&canAct) {
    a.blocking=false;
    a.punchKind=heavy?'heavy':counter?'counter':'light';
    a.punchLength=punchDuration(a.height,a.punchKind);
    a.punchCounterTarget=counter?a.counterTarget:null;
    if(counter){
      a.counterTarget=null;
      a.counterTime=a.counterBuffer=0;
    }
    if(input.recovery){
      a.attackLock=a.punchLength+input.recovery;
      a.lastRivalAttack=a.punchKind;
    }
    a.punching=true;
    a.punchTime=0;
    a.punchSeq++;
    a.punchSide=a.punchSeq%2?1:-1;
    a.hitTargets=[];
    a.punchCooldown=a.punchLength*(heavy?1.2:1.12);
  }
  a.punchLatch=!!input.punch;
  const committed=a.punching&&a.punchKind==='heavy';
  if(a.punching){
    const length=swingDuration(a);
    if(committed&&!canAct&&a.punchTime/length<punchProfile(a.punchKind).contactStart)a.punching=false;
    a.punchTime+=dt;
    if(a.punchTime>=length)a.punching=false;
  }
  let f=clamp(Number(input.forward)||0,-1,1),r=clamp(Number(input.right)||0,-1,1),len=Math.hypot(f,r);
  if(len>1){f/=len;r/=len;}len=Math.min(1,len);
  // AI supplies a navigation heading. Clients transform visible camera input to world axes.
  const moveYaw=a.npc?Number(input.yaw)||0:0;
  const mobility=(reaching||committed||a.rockWindup>0?.46:carrying?.75:a.blocking?.64:a.punching?.82:1)*(a.stagger>.2?.25:1)*(a.fallTime>0?.15:1);
  const running=updateSprint(a,input.run,len>.12,dt);
  const pace=running?7.4:4.4;
  const speed=pace*Math.sqrt(scale)*len*mobility;
  const dx=-Math.sin(moveYaw)*f+Math.cos(moveYaw)*r,dz=-Math.cos(moveYaw)*f-Math.sin(moveYaw)*r;
  const accel=1-Math.exp(-dt*(a.grounded?9:2.5)/Math.pow(scale,.15));
  a.vx+=(dx*pace*Math.sqrt(scale)*mobility-a.vx)*accel;
  a.vz+=(dz*pace*Math.sqrt(scale)*mobility-a.vz)*accel;
  if(input.dodge&&!reaching&&!committed&&a.dodgeCooldown===0&&a.grounded&&a.fallTime===0){a.dodgeTime=.26;a.dodgeRecoveryTime=.44;a.dodgeDirX=len?dx:Math.cos(a.yaw);a.dodgeDirZ=len?dz:-Math.sin(a.yaw);a.dodgeCooldown=1.3;a.knockX+=(len?dx:Math.cos(a.yaw))*Math.max(7,speed*1.8);a.knockZ+=(len?dz:-Math.sin(a.yaw))*Math.max(7,speed*1.8);}
  const water=waterMotion(world,a);
  const oldWaterContact=!!a.waterContact,oldVy=a.vy,wasAirborne=!a.grounded;
  const stepX=clamp(a.x+(a.vx+a.knockX)*dt*water.drag,-HALF+20,HALF-20),stepZ=clamp(a.z+(a.vz+a.knockZ)*dt*water.drag,-HALF+20,HALF-20);
  a.knockX*=Math.exp(-dt*4);a.knockZ*=Math.exp(-dt*4);
  const ground=tidewalk?tidewalkFloor(world,stepX,stepZ):heightAt(world,stepX,stepZ),previousGround=tidewalk?tidewalkFloor(world,a.x,a.z):heightAt(world,a.x,a.z),maxRise=Math.max(.8,a.height*.33);
  if(ground-previousGround<maxRise||!a.grounded){a.x=stepX;a.z=stepZ;}else{a.vx*=.4;a.vz*=.4;}
  // Low mass cannot simply pass through buildings; a giant applies collision stress.
  for(const b of world.buildings) {
    if(world.destroyed?.has(b.id))continue;
    const vx=a.x-b.x,vz=a.z-b.z,cs=Math.cos(b.angle),sn=Math.sin(b.angle),lx=vx*cs-vz*sn,lz=vx*sn+vz*cs,rad=a.height*.085;
    if(Math.abs(lx)<b.w*.5+rad&&Math.abs(lz)<b.d*.5+rad&&a.y<b.y+b.h) {
      if(a.height>5){
        const contactSpeed=Math.hypot(a.x-prevX,a.z-prevZ)/Math.max(.001,dt);
        if(contactSpeed>.18)emit({kind:'collision',x:b.x,z:b.z,height:a.height,yaw:a.yaw,force:mass*contactSpeed*.25*Math.min(1,dt*20),actor:a.id,objectId:b.id});
      }
      else{a.x=prevX;a.z=prevZ;a.vx*=.2;a.vz*=.2;}
    }
  }
  const moved=Math.hypot(a.x-prevX,a.z-prevZ);a.distance+=moved;
  a.walkSpeed=Math.hypot(a.vx,a.vz);
  let aim;
  if(a.npc){
    if(input.faceYaw!==undefined||a.walkSpeed>.15||a.punching||a.blocking||reaching||throwing){
      aim=input.faceYaw??(a.punching||a.blocking||reaching||throwing?moveYaw+Math.PI:Math.atan2(a.vx,a.vz));
    }
  }else if(!locksFacing(a)&&!input.assistTurning){
    // Compatibility for direct protocol clients. Native UI no longer sends
    // turn; X recenters the camera once and never rotates the body.
    const turn=clamp(Number(input.turn)||0,-1,1);
    if(turn){
      const yaw=a.yaw-turn*dt*3.8;
      a.yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw));
    }else if(len>.02&&!a.blocking){
      // Turn toward the travel velocity, which continuously follows the
      // held world-relative camera direction. This stops shoulders instantly
      // rotating opposite their moving feet during a full reversal.
      aim=a.sandboxCombat&&Math.hypot(a.vx,a.vz)>.32*Math.sqrt(scale)?Math.atan2(a.vx,a.vz):Math.atan2(dx,dz);
    }
  }
  if(aim!==undefined){
    const diff=Math.atan2(Math.sin(aim-a.yaw),Math.cos(aim-a.yaw));
    const change=diff*(1-Math.exp(-dt*8));
    a.yaw+=a.sandboxCombat?clamp(change,-dt*4.4,dt*4.4):change;
  }
  const growth=rate<0?-dt*.26:rate>0?dt*.009*rate+moved*.001/Math.sqrt(scale)*rate:0;
  resizeActor(a,a.height*Math.exp(input.shrink?-dt*.4:input.grow?dt*.7:growth));
  a.stompCooldown=Math.max(0,a.stompCooldown-dt);
  const stomping=a.stompWindup>0;
  a.stompWindup=Math.max(0,(a.stompWindup||0)-dt);
  const surface=heightAt(world,a.x,a.z),atWater=waterMotion(world,a),floor=Math.max(tidewalk?tidewalkFloor(world,a.x,a.z,surface):surface,atWater.swim?-.25-a.height*.34:-a.height*.58);
  const canJump=!committed&&!reaching&&a.grounded&&a.fallTime===0;
  const jumpEdge=input.jump&&!a.jumpLatch;
  // Solo Journey uses a short buffered compression before takeoff. A tap
  // is retained through the windup, including touch. Existing shared-mode
  // jump authority and all flight/landing physics remain unchanged.
  if(a.sandboxCombat){
    if(a.jumpWindup>0){
      if(!canJump)a.jumpWindup=0;
      else{
        a.jumpWindup=Math.max(0,a.jumpWindup-dt);
        if(a.jumpWindup===0){a.vy=Math.sqrt(2*9.81*Math.max(1.15,a.height*.55));a.grounded=false;a.jumpTakeoff=.18;}
      }
    }else if(jumpEdge&&canJump){
      a.jumpWindupDuration=.09+.06*Math.min(1,Math.log(Math.max(1,a.height/1.8))/Math.log(50));
      a.jumpWindup=a.jumpWindupDuration;
    }
  }else if(jumpEdge&&canJump){a.vy=Math.sqrt(2*9.81*Math.max(1.15,a.height*.55));a.grounded=false;a.jumpTakeoff=.18;}
  a.jumpTakeoff=Math.max(0,(a.jumpTakeoff||0)-dt);
  a.jumpLatch=!!input.jump;
  if(!a.grounded) {
    a.vy-=9.81*dt;a.y+=a.vy*dt;
    if(a.y<=floor) {
      const impactSpeed=-a.vy;a.y=floor;a.vy=0;a.grounded=true;
      if(impactSpeed>2)emit({kind:'landing',x:a.x,z:a.z,height:a.height,yaw:a.yaw,force:bodyMass(a.height)*impactSpeed,actor:a.id});
    }
  } else if(a.y-floor>Math.max(.6,a.height*.18)){a.grounded=false;}
  else a.y+=(floor-a.y)*(1-Math.exp(-dt*18));
  const surfaceContact=waterContactState(world,a),crossing=waterCrossing(oldWaterContact,surfaceContact,oldVy,a.height,wasAirborne);
  a.waterContact=surfaceContact.groundedWet;a.waterMode=surfaceContact.mode;a.waterSubmerged=surfaceContact.submerged;a.waterDepth=surfaceContact.depth;a.waterDrag=surfaceContact.drag;a.waterSpeed=moved/Math.max(.001,dt);a.swimming=surfaceContact.mode==='swim'&&a.grounded;
  if(crossing)emit({kind:crossing,x:a.x,z:a.z,y:.45,height:a.height,yaw:a.yaw,force:bodyMass(a.height)*Math.max(.2,crossing==='water-landing'?Math.abs(oldVy):a.waterSpeed),actor:a.id,visualOnly:true,waterSpeed:a.waterSpeed,submerged:a.waterSubmerged});
  // Swimmers produce one non-damaging surface stroke for each driven
  // half-cycle, not land footprints or additional authoritative damage.
  if(a.swimming&&moved>.002){
    const oldPhase=a.swimPhase||0;a.swimPhase=oldPhase+moved/Math.max(.85,a.height*.38)*Math.PI;
    if(Math.floor(a.swimPhase/Math.PI)>Math.floor(oldPhase/Math.PI)){
      const side=Math.floor(a.swimPhase/Math.PI)%2?1:-1;
      emit({kind:'water-stroke',x:a.x+Math.cos(a.yaw)*a.height*.13*side,z:a.z-Math.sin(a.yaw)*a.height*.13*side,y:.45,height:a.height,yaw:a.yaw,force:bodyMass(a.height)*Math.max(.2,a.waterSpeed),actor:a.id,visualOnly:true,waterSpeed:a.waterSpeed,submerged:a.waterSubmerged});
    }
  }else if(!a.swimming)a.swimPhase=0;
  const beginStomp=stompEdge&&!throwing&&!grapple&&!reaching&&!committed&&a.stompUnlocked!==false&&a.grounded&&a.stompCooldown===0&&a.fallTime===0;
  if(beginStomp) {
    a.stompCooldown=1.3*Math.pow(scale,.12);
    a.stompWindup=a.height>=4?stompWindupTime(a):0;
    if(input.recovery){
      a.attackLock=a.stompWindup+input.recovery;
      a.lastRivalAttack='stomp';
    }
  }
  if(a.grounded&&((beginStomp&&!a.stompWindup)||(stomping&&a.stompWindup===0))) {
    a.phase=1;
    emit({kind:'stomp',x:a.x,z:a.z,height:a.height,yaw:a.yaw,force:bodyMass(a.height)*9,actor:a.id});
  }
  a.stompLatch=!!input.stomp;a.phase=Math.max(0,a.phase-dt*2);
  // Exactly one authority-owned event at each actual visual touchdown.
  // Cosmetic pose readers never emit an impact. Preserve aggregate pressure
  // per traveled distance with contactWeight; terrain/structures apply it.
  a.footPlant??=createFootPlant();
  gaitBlend(a.footPlant,a,dt);
  const walk=a.footPlant.walk,run=a.footPlant.run;
  const plantEnabled=a.grounded&&!a.swimming&&!a.dead&&!a.fallTime&&!a.dodgeTime&&!a.stompWindup&&!a.jumpWindup&&
    (!(a.punching||a.blocking||a.grabTarget||a.rockId)||walk>.22||a.lockPreparing);
  const planted=advanceFootPlant(a.footPlant,a,dt,a.height/1.8,walk,run,(x,z)=>tidewalk?tidewalkFloor(world,x,z):heightAt(world,x,z),plantEnabled);
  if(planted.active)a.gait=planted.phase;
  for(const contact of planted.contacts||[]){
    a.stepIndex=(a.stepIndex||0)+1;
    emit({kind:'step',x:contact.centerX,z:contact.centerZ,footX:contact.x,footZ:contact.z,side:contact.side,contactSeq:a.stepIndex,
      height:a.height,yaw:contact.yaw,force:bodyMass(a.height)*(2.2+speed*.16),contactWeight:contact.weight,actor:a.id});
  }
}
const IMPACT_CELL=32;

export function indexDestructibles(world) {
  const cells=new Map();
  let margin=.3;
  for(const object of [...world.trees,...world.buildings]){
    margin=Math.max(margin,destructibleRadius(object));
    const key=`${Math.floor(object.x/IMPACT_CELL)},${Math.floor(object.z/IMPACT_CELL)}`;
    const cell=cells.get(key)||[];
    if(!cell.length)cells.set(key,cell);
    cell.push(object);
  }
  world.impactCells={cells,margin};
}

function* impactCandidates(world,x,z,radius){
  if(!world.impactCells){yield* world.trees;yield* world.buildings;return;}
  const {cells,margin}=world.impactCells,r=radius+margin;
  for(let row=Math.floor((z-r)/IMPACT_CELL);row<=Math.floor((z+r)/IMPACT_CELL);row++){
    for(let col=Math.floor((x-r)/IMPACT_CELL);col<=Math.floor((x+r)/IMPACT_CELL);col++){
      const cell=cells.get(`${col},${row}`);
      if(cell)yield* cell;
    }
  }
}

export function affectedObjects(world,event,damaged=[]) {
  const profile=impactProfile(event),broken=[];
  if(!profile.destructive)return broken;
  for(const obj of impactCandidates(world,event.x,event.z,profile.radius)) {
    if(world.destroyed?.has(obj.id))continue;
    if(event.kind==='collision'&&event.objectId&&obj.id!==event.objectId)continue;
    const distance=Math.hypot(obj.x-event.x,obj.z-event.z),damage=objectImpactDamage(obj,profile,distance);
    if(!(damage>0))continue;
    const previous=Number.isFinite(obj.health)?obj.health:1;
    obj.health=Math.max(0,previous-damage);
    if(obj.w&&obj.health>0&&structureDamageStage(obj.health)>structureDamageStage(previous))damaged.push({id:obj.id,stage:structureDamageStage(obj.health)});
    if(obj.health<=0){world.destroyed?.add(obj.id);broken.push(obj.id);}
  }
  return broken;
}
