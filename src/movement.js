// Input is camera-relative on every device. Convert it to the existing world
// axis wire format (positive forward = world -Z, right = world +X).
// Use the requested orbit heading for movement; the rendered camera may lag.
// visibleCameraYaw is retained for QA against actual displayed orientation.
export function visibleCameraYaw(cameraPosition,target,fallback=0){
  const x=(cameraPosition?.x??0)-(target?.x??0),z=(cameraPosition?.z??0)-(target?.z??0);
  return Math.hypot(x,z)>1e-4?Math.atan2(x,z):fallback;
}
export function cameraRelativeInput(input,yaw=0){
  let f=Number(input.forward)||0,r=Number(input.right)||0;
  const length=Math.hypot(f,r);if(length>1){f/=length;r/=length;}
  const c=Math.cos(yaw),s=Math.sin(yaw);
  return {...input,forward:f*c+r*s,right:r*c-f*s,turn:0};
}
// Sprint is a movement-only resource; no cost/change to punches, dodges,
// jumps, guards, NPC decisions, or technique cooldowns. Exhaustion requires
// releasing sprint before starting again, preventing repeated micro bursts.
export function updateSprint(actor,requested,moving,dt){
  if(actor.npc)return !!requested;
  actor.stamina=Number.isFinite(actor.stamina)?actor.stamina:100;
  if(!requested)actor.sprintExhausted=false;
  const active=!!requested&&moving&&actor.grounded&&!actor.sprintExhausted&&actor.stamina>0;
  if(active){
    const sizeFactor=Math.min(1.5,1+Math.log(Math.max(1,actor.height/1.8))*.12);
    actor.stamina=Math.max(0,actor.stamina-11*sizeFactor*dt);
    if(actor.stamina===0)actor.sprintExhausted=true;
  }else actor.stamina=Math.min(100,actor.stamina+15*(1+Math.max(0,Math.min(.25,actor.journeyStaminaBonus||0)))*dt);
  actor.sprinting=active&&!actor.sprintExhausted;
  return actor.sprinting;
}
