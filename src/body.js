import {vitalityCapacity,resizeShield} from './vitality.js';
import {clamp} from './terrain.js';
import {punchPose,punchProfile} from './punch.js';
export const MIN_HEIGHT=1.8,MAX_HEIGHT=90;
export const scaleOf=height=>height/MIN_HEIGHT;
export const bodyMass=height=>75*scaleOf(height)**3;
export const maxHealth=vitalityCapacity;
export function resizeActor(actor,height) {
  const fraction=actor.maxHealth?clamp(actor.health/actor.maxHealth,0,1):1;
  actor.height=clamp(height,MIN_HEIGHT,actor.heightCap??MAX_HEIGHT);
  actor.maxHealth=maxHealth(actor.height)*(actor.vitalityScale??1);
  actor.health=actor.dead?0:actor.maxHealth*fraction;
  resizeShield(actor);
}
export const punchDuration=(height,kind)=>.7*scaleOf(height)**.12*punchProfile(kind).time;
export const swingDuration=actor=>actor.punchLength||punchDuration(actor.height,actor.punchKind);
export function fistAt(actor,progress) {
  const side=actor.punchSide||1,low=actor.npc?actor.punchLow||0:0;
  const pose=punchPose(progress,side,low,actor.punchKind),[x,y,z]=pose.arms[side].fist,s=scaleOf(actor.height);
  // Players use the animated fist at its natural height. Rivals retain their low strike.
  const aimY=actor.npc&&Number.isFinite(actor.punchAimY)?actor.y+actor.height*.73+(actor.punchAimY-(actor.y+actor.height*.73))*pose.motion.extension:actor.y+y*s;
  return {x:actor.x+(Math.sin(actor.yaw)*z+Math.cos(actor.yaw)*x)*s,y:aimY,z:actor.z+(Math.cos(actor.yaw)*z-Math.sin(actor.yaw)*x)*s};
}
