/** Circular dead zone prevents thumb jitter from becoming movement or footsteps.
 *  The thumb travels to the physical edge, while the remaining radial range is
 *  normalized to full analog input without changing camera-relative steering. */
export function radialStick(x,y,radius,deadZone=.13){
  if(![x,y,radius,deadZone].every(Number.isFinite)||radius<=0)return {forward:0,right:0,thumbX:0,thumbY:0};
  const d=Math.hypot(x,y);if(d===0)return {forward:0,right:0,thumbX:0,thumbY:0};
  const n=Math.min(1,d/radius),dead=Math.max(0,Math.min(.85,deadZone));
  const strength=n<=dead?0:(n-dead)/(1-dead),physical=Math.min(radius,d);
  return {right:(x/d*strength)||0,forward:(-y/d*strength)||0,thumbX:x/d*physical,thumbY:y/d*physical};
}
/** Release only captured pointers owned by this game, even after orientation or
 *  an interruption hides the target. Clear first so late lostcapture is inert. */
export function releaseOwnedPointers(owners){
  const entries=[...owners];owners.clear();
  for(const [id,element] of entries)try{if(element.hasPointerCapture?.(id))element.releasePointerCapture(id);}catch{}
}
