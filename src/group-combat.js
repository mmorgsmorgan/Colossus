import {fistAt} from './body.js';
import {punchProfile} from './punch.js';
import {heightAt,clamp} from './terrain.js';
import {defenseFactor} from './vitality.js';
import {TECHNIQUE_HEIGHT} from './techniques.js';
const delta=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const alive=(a,b)=>b.npc&&!b.dead&&b.active!==false&&!b.invulnerable&&b!==a;
const capBudget=a=>a.maxHealth*.08;
export function updateGroupProtection(a,dt){
  if(!a.sandboxCombat||a.npc)return;
  a.groupDamageBudget=Math.min(capBudget(a),(a.groupDamageBudget??capBudget(a))+a.maxHealth*.055*dt);
}
export function fairNpcStrike(attacker,target,damage,impulse){
  if(!attacker.npc||target.npc||!target.sandboxCombat)return {damage,impulse};
  // Player's shield and defense remain authoritative. Spend the budget in
  // post-defense damage units so five simultaneous contacts cannot burstkill.
  const factor=defenseFactor(target.height),budget=target.groupDamageBudget??capBudget(target);
  const applied=Math.min(damage*.44,target.maxHealth*.042/factor,budget/factor);
  target.groupDamageBudget=Math.max(0,budget-applied*factor);
  return {damage:applied,impulse:Math.min(4.5,impulse*.38)*(applied>0?1:0)};
}
export function groupAttackSlots(bots,players,now){
  const slots=new Set();
  for(const target of players){
    if(target.dead||!target.active)continue;
    const nearby=bots.filter(b=>!b.dead&&dist(b,target)<b.height*.70+target.height*.22);
    const committed=nearby.filter(b=>b.punching||b.stompWindup||b.grabWindup||b.grabTarget||b.rockWindup);
    committed.forEach(b=>slots.add(b.id));
    const free=Math.max(0,2-committed.length);
    nearby.filter(b=>!committed.includes(b)&&!b.attackLock&&!b.punchCooldown&&!b.stompWindup&&!b.stagger)
      .sort((a,b)=>(a.lastGroupAttack??-Infinity)-(b.lastGroupAttack??-Infinity)||dist(a,target)-dist(b,target)||String(a.id).localeCompare(String(b.id)))
      .slice(0,free).forEach(b=>slots.add(b.id));
  }
  return slots;
}
export function pacedRivalInput(bot,input,slots,now){
  if(bot.punching||bot.stompWindup||bot.grabWindup||bot.grabTarget||bot.grabbedBy)return input;
  if(input.punch||input.stomp){
    if(slots.has(bot.id)){bot.lastGroupAttack=now;return input;}
    // Remain mobile and threatening rather than freezing everyone outside
    // active attack slots. Keep the existing navigation/guard/dodge behavior.
    return {...input,punch:false,stomp:false,heavy:false,grab:false,recovery:undefined};
  }
  return input;
}
// Exact physical reach: simulate the player's existing articulated fist
// path at each contact sample, in the hypothetical heading towards target.
function reachable(a,b,kind){
  const distance=dist(a,b);
  if(distance<.02||distance>a.height*.56+b.height*.13)return false;
  const yaw=Math.atan2(b.x-a.x,b.z-a.z);
  const probe={...a,yaw,punchSide:(a.punchSeq+1)%2?1:-1,punchKind:kind};
  const {contactStart,contactEnd}=punchProfile(kind);
  const radius=b.height*.13+a.height*.055;
  for(let i=0;i<=10;i++){
    const f=fistAt(probe,contactStart+(contactEnd-contactStart)*i/10);
    if(f.y>=b.y-b.height*.03&&f.y<=b.y+b.height*1.03){
      // Match the resolver's shoulder-to-fist swept collision.
      const sx=a.x+Math.sin(yaw)*a.height*.1,sz=a.z+Math.cos(yaw)*a.height*.1;
      const dx=f.x-sx,dz=f.z-sz,den=dx*dx+dz*dz,t=den?clamp(((b.x-sx)*dx+(b.z-sz)*dz)/den,0,1):0;
      if(Math.hypot(sx+dx*t-b.x,sz+dz*t-b.z)<=radius)return true;
    }
  }
  return false;
}
export function clearStrikePath(a,b,terrain){
  if(!terrain)return true;
  const distance=dist(a,b),steps=Math.min(64,Math.max(4,Math.ceil(distance/1.25)));
  const startY=a.y+a.height*.72,endY=b.y+b.height*.68;
  // Exact line-vs-oriented building prism slabs, including narrow walls.
  for(const obj of terrain.buildings??[]){
    if(terrain.destroyed?.has(obj.id))continue;
    const c=Math.cos(obj.angle||0),s=Math.sin(obj.angle||0);
    const origin=[(a.x-obj.x)*c-(a.z-obj.z)*s,startY-obj.y,(a.x-obj.x)*s+(a.z-obj.z)*c];
    const vector=[(b.x-a.x)*c-(b.z-a.z)*s,endY-startY,(b.x-a.x)*s+(b.z-a.z)*c];
    const low=[-obj.w*.5,0,-obj.d*.5],high=[obj.w*.5,obj.h,obj.d*.5];
    let near=.001,far=.999;
    for(let axis=0;axis<3;axis++){
      if(Math.abs(vector[axis])<1e-9){if(origin[axis]<low[axis]||origin[axis]>high[axis]){near=1;far=0;break;}continue;}
      const t1=(low[axis]-origin[axis])/vector[axis],t2=(high[axis]-origin[axis])/vector[axis];
      near=Math.max(near,Math.min(t1,t2));far=Math.min(far,Math.max(t1,t2));
      if(near>far)break;
    }
    if(near<=far)return false;
  }
  for(let i=1;i<steps;i++){
    const t=i/steps,x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t,y=startY+(endY-startY)*t;
    if(heightAt(terrain,x,z)>y-.10)return false;
  }
  return true;
}
export function selectStrikeTarget(a,bots,terrain,kind='light'){
  const candidates=bots.filter(b=>alive(a,b)&&reachable(a,b,kind)&&clearStrikePath(a,b,terrain));
  const history=Array.isArray(a.lockHistory)?a.lockHistory:a.lastLockTarget?[a.lastLockTarget]:[];
  // Least recently targeted reachable rival first; cycle the entire crowd.
  candidates.sort((x,y)=>history.indexOf(x.id)-history.indexOf(y.id)||
    (dist(a,x)/a.height+Math.abs(delta(Math.atan2(x.x-a.x,x.z-a.z),a.yaw))*.075)-
    (dist(a,y)/a.height+Math.abs(delta(Math.atan2(y.x-a.x,y.z-a.z),a.yaw))*.075)||String(x.id).localeCompare(String(y.id)));
  return candidates[0]??null;
}
// Deliberate lock is independent of the transient automatic strike assist.
export const manualLockRange=(a,b)=>clamp(22+a.height*2.4+b.height*.55,28,240);
export function lockEligible(a,b,retaining=false){
  return !!b&&!!a.active&&!a.dead&&!a.sanctuaryProtected&&b.npc&&!b.dead&&b.active!==false&&b!==a&&(!b.invulnerable||retaining)&&dist(a,b)<=manualLockRange(a,b)*(retaining?1.12:1);
}
function clearManualLock(a){a.manualLockTarget=null;a.lockTarget=null;a.lockPreparing=false;a.lockBuffer=0;a.lockStatus='';}
export function commandManualLock(a,bots,action,id){
  if(!a.sandboxCombat||a.dead||!a.active)return false;
  if(action==='next'&&!a.manualLockTarget)return false;
  if(action==='unlock'||(action==='toggle'&&a.manualLockTarget)){clearManualLock(a);a.manualLockLost=false;return true;}
  const list=bots.filter(b=>lockEligible(a,b)).sort((x,y)=>dist(a,x)-dist(a,y)||String(x.id).localeCompare(String(y.id)));
  const current=list.findIndex(b=>b.id===a.manualLockTarget);
  const target=action==='select'?list.find(b=>b.id===id):action==='next'?list[(current+1)%list.length]:list[0];
  if(!target)return false;
  a.manualLockLost=false;a.manualLockTarget=target.id;a.lockTarget=target.id;a.lockPreparing=false;a.lockBuffer=0;a.lockStatus='locked';return true;
}
export function validateManualLock(a,bots){
  if(!a.manualLockTarget)return null;
  const target=bots.find(b=>b.id===a.manualLockTarget);
  if(!lockEligible(a,target,true)){clearManualLock(a);a.manualLockLost=true;return null;}
  return target;
}
function manualPunch(a,input,target,terrain,dt){
  a.lockTarget=target.id;
  const busy=a.rockId||a.rockWindup||a.rockRelease||a.grabTarget||a.grabbedBy||a.grabWindup||a.stompWindup||input.stomp||input.dodge||a.dodgeTime||a.fallTime||a.stagger>=.2;
  if(busy||a.punching||a.punchCooldown>0){a.lockPreparing=false;a.lockBuffer=0;a.lockStatus='locked';return a.rockId||a.grabTarget||a.grabbedBy?input:{...input,punch:false,punchPressed:false};}
  if(!input.punch&&!a.lockPreparing){a.lockStatus='locked';return input;}
  const kind=a.lockPreparing?a.lockKind:(input.block||input.heavy)&&a.height>=TECHNIQUE_HEIGHT?'heavy':'light';
  if(!a.lockPreparing){a.lockBuffer=.85;a.lockKind=kind;}
  a.lockBuffer=Math.max(0,a.lockBuffer-dt);
  const aim=Math.atan2(target.x-a.x,target.z-a.z),remaining=delta(aim,a.yaw),change=clamp(remaining,-dt*9,dt*9);
  a.yaw+=change;
  const aligned=Math.abs(remaining-change)<=.095;
  const ready=aligned&&alive(a,target)&&reachable(a,target,kind)&&clearStrikePath(a,target,terrain);
  if(!ready){
    a.lockStatus=!aligned?'turning':target.invulnerable?'protected':'approach';
    a.lockPreparing=!aligned&&a.lockBuffer>0;
    return {...input,punch:false,punchPressed:false,assistTurning:!aligned};
  }
  a.lockPreparing=false;a.lockBuffer=0;a.lockStatus='striking';return {...input,punch:true,punchPressed:true,heavy:kind==='heavy',assistTurning:true};
}
export function assistPunch(a,input,bots,terrain,dt){
  const deliberate=validateManualLock(a,bots);
  if(deliberate)return manualPunch(a,input,deliberate,terrain,dt);
  // A defeated/out-of-range target never redirects a held button to the next rival.
  if(a.manualLockLost){if(input.punch)return {...input,punch:false,punchPressed:false};a.manualLockLost=false;}
  if(!a.sandboxCombat||a.dead)return input;
  const busy=a.rockId||a.rockWindup||a.rockRelease||a.grabTarget||a.grabbedBy||a.grabWindup||a.stompWindup||input.stomp||input.dodge||a.dodgeTime||a.fallTime||a.stagger>=.2;
  if(busy){a.lockTarget=null;a.lockPreparing=false;a.lockBuffer=0;return input;}
  if(a.punching){a.lockPreparing=false;return input;}
  if(a.punchCooldown>0){a.lockPreparing=false;a.lockTarget=null;return input;}
  if(!input.punch&&!a.lockPreparing){a.lockTarget=null;return input;}
  const kind=a.lockPreparing?a.lockKind:input.block&&a.height>=TECHNIQUE_HEIGHT?'heavy':'light';
  let target=a.lockPreparing?bots.find(b=>b.id===a.lockTarget):null;
  if(!target||!alive(a,target)||!reachable(a,target,kind)||!clearStrikePath(a,target,terrain)){
    target=selectStrikeTarget(a,bots,terrain,kind);
    if(!target){a.lockTarget=null;a.lockBuffer=0;a.lockPreparing=false;return input;}
    a.lockTarget=target.id;a.lockKind=kind;a.lockBuffer=.75;
  }
  a.lockBuffer=Math.max(0,(a.lockBuffer??0)-dt);
  const aim=Math.atan2(target.x-a.x,target.z-a.z),remaining=delta(aim,a.yaw);
  // Physical yaw rotates at bounded angular velocity, even for a rear target.
  // Suppress attack until lined up; the same existing swing resolves contact.
  const change=clamp(remaining,-dt*7,dt*7);
  a.yaw+=change;
  if(Math.abs(remaining-change)>.095&&a.lockBuffer>0){
    a.lockPreparing=true;return {...input,punch:false,punchPressed:false,assistTurning:true};
  }
  if(Math.abs(remaining-change)>.095){a.lockPreparing=false;a.lockTarget=null;return input;}
  a.lockPreparing=false;a.lastLockTarget=target.id;a.lockHistory=[...(a.lockHistory||[]).filter(id=>id!==target.id),target.id].slice(-8);return {...input,punch:true,punchPressed:true,heavy:kind==='heavy',assistTurning:true};
}
