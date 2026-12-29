// Presentation-only locomotion. Game movement, contact positions, ragdoll and
// authoritative simulation remain unchanged. Each foot is flat on the stance
// portion of a step; the return phase arcs upward instead of sliding.
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const smooth=t=>{t=clamp(t);return t*t*(3-2*t);};
const TAU=Math.PI*2;
export function stepTarget(gait,side,walk,maturity=0,run=0){
  const phase=((gait+(side===1?Math.PI:0))%TAU+TAU)%TAU/TAU;
  const speed=clamp(walk/1.5),stride=clamp(walk,0,1.3)*(.22+.06*maturity)+run*.07;
  // Longer ground contact, brief swing. Both endpoints meet continuously.
  const stance=0.59-.07*speed-.045*run;
  let z,lift,toe;
  if(phase<stance){
    const t=phase/stance;z=stride*(1-2*t);
    lift=0;toe=-.12*Math.sin(t*Math.PI)*smooth((t-.52)/.48)*speed;
  }else{
    const t=(phase-stance)/(1-stance),arc=Math.sin(Math.PI*t);
    z=stride*(-1+2*smooth(t));lift=arc*(.075+.08*speed+.055*run)*speed;
    toe=-.11*Math.cos(t*Math.PI)*speed*arc;
  }
  return {x:side*(.106+.026*maturity+.014*speed),y:.08+lift,z,toe,swing:phase>=stance};
}
export const mix=(a,b,t)=>a+(b-a)*clamp(t);
// Stagger is chosen once on entering guard, not each alternating punch.
// The stance anchors do not slide during load/drive; the rear ankle pivots
// over its planted toe when delivering force, then returns to flat.
export function attackFootTarget(side,lead,drive,load){
  const back=clamp((1+side*lead)*.5);
  const toe=back*.17*drive;
  return {
    x:side*.151,
    y:.08+.16*Math.sin(toe)+.025*(Math.cos(toe)-1),
    z:mix(.125,-.125,back)+.16*(1-Math.cos(toe))+.025*Math.sin(toe),
    toe
  };
}
// Knock direction in actor-local coordinates. Direction stays locked for
// the entire evade (a later impact can't suddenly reverse its animation).
export function localDodgeDirection(knockX,knockZ,yaw){
  const x=knockX*Math.cos(yaw)-knockZ*Math.sin(yaw),z=knockX*Math.sin(yaw)+knockZ*Math.cos(yaw);
  const length=Math.hypot(x,z);
  return length>.0001?{x:x/length,z:z/length}:{x:1,z:0};
}
export function dodgeWeight(direction,envelope){
  const {x,z}=direction;
  return {hipX:x*.045*envelope,hipY:-.09*envelope,hipZ:z*.045*envelope,
    leanX:z*.27*envelope,leanZ:-x*.25*envelope,twist:-x*.13*envelope};
}
export function dodgeFootTarget(side,direction,envelope,progress){
  const {x,z}=direction;
  // The destination-side leg steps through as the opposite leg pushes off.
  // Forward and backward evades stagger one leg; lateral evades choose side.
  const lead=Math.abs(x)>.35?Math.sign(x):Math.sign(z)||1;
  const isLead=side===lead;
  const p=clamp(progress),reach=isLead?.17:-.08;
  const lift=isLead?.09:.045,stepArc=isLead?Math.sin(Math.PI*clamp(p/.72)):Math.sin(Math.PI*clamp((p-.28)/.72));
  return {x:x*reach*envelope,z:z*reach*envelope,y:lift*stepArc*envelope,toe:isLead?0:.12*envelope};
}

// Shared numerical gait: authority advances persistent world foot anchors;
// renderer reads the same immutable snapshot, with fallback for pose tests.
export function createFootPlant(){return {phase:0,feet:[],last:null,settle:0,walk:0,run:0,distanceSinceContact:0};}
export function gaitBlend(state,a,dt){
  const requested=clamp((a.walkSpeed||0)/(4.4*Math.sqrt(a.height/1.8)),0,1.65);
  state.walk+=(requested-state.walk)*(1-Math.exp(-dt*(requested>state.walk?11:7)));
  const t=smooth(clamp((state.walk-1.03)/(.55)));state.run+=(t-state.run)*(1-Math.exp(-dt*8));
  return state;
}
const wrap01=v=>((v%1)+1)%1;
const angleDiff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
export function advanceFootPlant(state,a,dt,scale,walk,run,ground,enabled=true,initialFeet=null){
  const maturity=clamp(Math.log(Math.max(1,scale))/Math.log(50));
  const c=Math.cos(a.yaw),s=Math.sin(a.yaw),width=.106+.026*maturity+.012*clamp(walk);
  const transform=(x,z)=>({x:a.x+(c*x+s*z)*scale,z:a.z+(-s*x+c*z)*scale});
  const local=(x,z)=>({x:((x-a.x)*c-(z-a.z)*s)/scale,z:((x-a.x)*s+(z-a.z)*c)/scale});
  const sample=(x,z)=>ground?clamp(ground(x,z),a.y-.16*scale,a.y+.14*scale):a.y;
  const previous=state.last,dx=previous?a.x-previous.x:0,dz=previous?a.z-previous.z:0,dyaw=previous?angleDiff(a.yaw,previous.yaw):0;
  const moved=Math.hypot(dx,dz);
  // Pivot cadence is angular, not a tiny equivalent forward distance. A
  // fast direction change must pick up and replant feet before they cross.
  const angularRate=dyaw/Math.max(.001,dt);
  state.turnRate=(state.turnRate||0)+(angularRate-(state.turnRate||0))*(1-Math.exp(-dt*15));
  const turnDemand=clamp(Math.abs(state.turnRate)/2.4);
  const turnDistance=Math.abs(dyaw)*scale*(.22+.77*turnDemand);
  state.last={x:a.x,z:a.z,yaw:a.yaw,scale};
  const entering=enabled&&!state.wasEnabled;state.wasEnabled=enabled;
  const reset=entering||!previous||Math.abs(scale/previous.scale-1)>.12||moved>scale*.65||!enabled;
  if(reset){
    state.feet=[-1,1].map((side,index)=>{const seed=entering&&previous&&initialFeet?.[index],point=seed&&Math.hypot(seed.x-a.x,seed.z-a.z)<scale*.6?seed:transform(side*width,0);return {x:point.x,z:point.z,y:sample(point.x,point.z),yaw:a.yaw,swing:false};});
    state.phase=0;state.settle=0;state.distanceSinceContact=0;state.turnRate=0;
  }
  if(!enabled){state.moving=false;return {active:false,phase:state.phase*TAU,targets:[],contacts:[]};}
  const stepLength=.48+.28*clamp(walk)+.23*run+.045*maturity;
  const duty=.53-.10*run;
  const travel=reset?0:moved+turnDistance;
  const moving=travel>scale*.002||walk>.09||Math.abs(state.turnRate)>.20;state.moving=moving;
  state.distanceSinceContact=(state.distanceSinceContact||0)+(reset?0:moved);
  if(moving){
    // Two steps per cycle. Walking and sprinting use physically reachable
    // step lengths instead of the much longer impact/footprint cadence.
    const strideAdvance=travel/(2*scale*stepLength);
    // Look at actual local support during a turn. Force earlier pickup of
    // a trailing/crossing leg, not sliding a contact across the ground.
    const strain=state.feet.reduce((max,foot,index)=>{
      const point=local(foot.x,foot.z),side=index===0?-1:1;
      return foot.swing?max:Math.max(max,Math.abs(angleDiff(foot.yaw,a.yaw))/.85,
        Math.max(0,.025-point.x*side)/.08);
    },0);
    const pivotAdvance=turnDemand>.12?dt*(1.15*turnDemand+Math.min(3.2,Math.max(0,strain-.35))):0;
    state.phase+=Math.min(.20,Math.max(strideAdvance,pivotAdvance)+Math.min(.035,strideAdvance*turnDemand*.36));
    state.settle=0;
  }else state.settle=Math.min(1,state.settle+dt*5);
  const dir=moved>scale*.001?{x:dx/moved,z:dz/moved}:{x:s,z:c};
  const targets=[],contacts=[];
  for(const [index,side] of [[0,-1],[1,1]]){
    const foot=state.feet[index],phase=wrap01(state.phase+(side===1?.5:0));
    foot.settling=false;
    const swing=phase>=duty&&moving;
    if(swing&&!foot.swing){foot.from={x:foot.x,z:foot.z,y:foot.y,yaw:foot.yaw};}
    if(swing){
      const t=clamp((phase-duty)/(1-duty)),mixT=smooth(t);
      const lead=(duty*stepLength+2*stepLength*(1-phase))*scale;
      const base=transform(side*width,0),future={x:base.x+dir.x*lead,z:base.z+dir.z*lead};
      // Never aim a stepping foot across the centre line. During a tight
      // turn/reversal shorten the fore-aft stride; orient the airborne
      // foot toward the next body heading so both knees track the hips.
      const next=local(future.x,future.z);
      const sideReach=side*clamp(side*next.x,width*1.08,width+.14);
      const forwardReach=clamp(next.z,-(.18+.04*run),.22+.055*run);
      const headingMismatch=Math.abs(Math.atan2(dir.x*c-dir.z*s,dir.x*s+dir.z*c));
      const pivot=clamp(Math.max(turnDemand,headingMismatch/1.6));
      const anticipatedYaw=clamp(state.turnRate*.11,-.48,.48)*pivot;
      const ax=Math.cos(anticipatedYaw),az=Math.sin(anticipatedYaw);
      const tx=sideReach,tz=mix(next.z,forwardReach,Math.min(1,pivot*1.6));
      const dest=pivot>.08?transform(ax*tx+az*tz,-az*tx+ax*tz):future;
      const destY=sample(dest.x,dest.z);
      foot.x=mix(foot.from.x,dest.x,mixT);foot.z=mix(foot.from.z,dest.z,mixT);
      // A lifted foot arcs around the support leg rather than through it.
      // Apply the outward correction only in flight; ground anchors stay fixed.
      if(pivot>.08){
        const lifted=local(foot.x,foot.z),clearance=width*.84*Math.sin(Math.PI*t);
        if(lifted.x*side<clearance){
          const outside=transform(side*clearance,lifted.z);
          const correction=smooth(Math.min(1,t*5))*pivot;
          foot.x=mix(foot.x,outside.x,correction);foot.z=mix(foot.z,outside.z,correction);
        }
      }
      foot.y=mix(foot.from.y,destY,mixT)+Math.sin(Math.PI*t)*(.10+.09*run)*scale;
      foot.yaw=foot.from.yaw+angleDiff(a.yaw+anticipatedYaw,foot.from.yaw)*mixT;
    }else if(foot.swing&&moving){
      // Touch down at the last swing's actual location, then keep it fixed.
      foot.y=sample(foot.x,foot.z);
      contacts.push({side,x:foot.x,z:foot.z,yaw:foot.yaw});
    }else if(!moving&&state.settle>0){
      // Settle one foot at a time; lift it rather than slide into idle.
      const t=clamp(state.settle*2-index),neutral=transform(side*width,0);
      if(!foot.idleFrom){foot.idleFrom={x:foot.x,z:foot.z,y:foot.y,yaw:foot.yaw};foot.idleContact=false;}
      foot.settling=t>0&&t<1;
      const u=smooth(t);foot.x=mix(foot.idleFrom.x,neutral.x,u);foot.z=mix(foot.idleFrom.z,neutral.z,u);
      foot.y=mix(foot.idleFrom.y,sample(neutral.x,neutral.z),u)+Math.sin(Math.PI*t)*.045*scale;
      foot.yaw=foot.idleFrom.yaw+angleDiff(a.yaw,foot.idleFrom.yaw)*u;
      if(t===1&&!foot.idleContact){foot.idleContact=true;if(Math.hypot(neutral.x-foot.idleFrom.x,neutral.z-foot.idleFrom.z)>.035*scale)contacts.push({side,x:foot.x,z:foot.z,yaw:foot.yaw,settled:true});}
    }
    if(moving)foot.idleFrom=null;
    foot.swing=swing;
    const point=local(foot.x,foot.z);
    // Ankle above sampled ground; modest foot pitch follows local slope.
    const fs=Math.sin(foot.yaw),fc=Math.cos(foot.yaw);
    const terrainPitch=ground&&!swing?clamp(Math.atan2(sample(foot.x-fs*.08*scale,foot.z-fc*.08*scale)-sample(foot.x+fs*.08*scale,foot.z+fc*.08*scale),.16*scale),-.28,.28):0;
    targets.push({side,x:point.x,z:point.z,y:(foot.y-a.y)/scale+.08,toe:terrainPitch,yaw:angleDiff(foot.yaw,a.yaw),swing:swing||foot.settling,phase});
  }
  // Damage budget follows distance, not the increased number of visible
  // footfalls. A turn-in-place emits a sound/contact but no destruction.
  if(contacts.length){
    const weight=clamp(state.distanceSinceContact/(Math.max(1.1,a.height*.67)*contacts.length),0,1);
    for(const contact of contacts){contact.weight=weight;contact.centerX=contact.x+Math.sin(contact.yaw)*.065*scale;contact.centerZ=contact.z+Math.cos(contact.yaw)*.065*scale;}
    state.distanceSinceContact=0;
  }
  return {active:true,phase:state.phase*TAU,targets,moving,contacts};
}

// Terrain support across the actual heel, lateral edge, ball and toe span.
// Sample the sole footprint after its authored ankle pitch and local yaw,
// rather than treating the ankle as the only ground contact. The bind sole
// lies at y=.002, ankle y=.08. A small normalized clearance prevents seams.
export function footprintGroundSupport(target,actor,scale,ground){
  if(!ground)return target.y;
  const yaw=target.yaw||0,pitch=target.toe||0,cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const c=Math.cos(actor.yaw),s=Math.sin(actor.yaw);
  let support=-Infinity;
  for(const x of [-.043,0,.043])for(const z of [-.054,.015,.080,.145,.204]){
    const yy=-.078,rx=x*cy+z*sy,rz=-x*sy+z*cy;
    const py=yy*cp-rz*sp,pz=yy*sp+rz*cp;
    const wx=actor.x+(c*(target.x+rx)+s*(target.z+pz))*scale;
    const wz=actor.z+(-s*(target.x+rx)+c*(target.z+pz))*scale;
    support=Math.max(support,(ground(wx,wz)-actor.y)/scale-py+.002);
  }
  return support;
}
export function footprintSlope(target,actor,scale,ground){
  const angle=actor.yaw+(target.yaw||0),s=Math.sin(angle),c=Math.cos(angle);
  const ax=actor.x+(Math.cos(actor.yaw)*target.x+Math.sin(actor.yaw)*target.z)*scale;
  const az=actor.z+(-Math.sin(actor.yaw)*target.x+Math.cos(actor.yaw)*target.z)*scale;
  const front=ground(ax+s*.14*scale,az+c*.14*scale),back=ground(ax-s*.045*scale,az-c*.045*scale);
  return clamp(Math.atan2(back-front,.185*scale),-.36,.36);
}

export function readFootPlant(state,a,scale,ground){
  if(!state?.wasEnabled||state.feet?.length!==2)return {active:false,phase:0,targets:[],moving:false};
  const c=Math.cos(a.yaw),s=Math.sin(a.yaw),duty=.53-.10*(state.run||0);
  const sample=(x,z)=>ground?clamp(ground(x,z),a.y-.16*scale,a.y+.14*scale):a.y;
  const targets=state.feet.map((foot,i)=>{
    const side=i===0?-1:1,phase=wrap01(state.phase+(side===1?.5:0)),fs=Math.sin(foot.yaw),fc=Math.cos(foot.yaw);
    const pitch=ground&&!foot.swing?clamp(Math.atan2(sample(foot.x-fs*.08*scale,foot.z-fc*.08*scale)-sample(foot.x+fs*.08*scale,foot.z+fc*.08*scale),.16*scale),-.28,.28):0;
    return {side,x:((foot.x-a.x)*c-(foot.z-a.z)*s)/scale,z:((foot.x-a.x)*s+(foot.z-a.z)*c)/scale,y:(foot.y-a.y)/scale+.08,toe:pitch,yaw:angleDiff(foot.yaw,a.yaw),swing:foot.swing||foot.settling,phase};
  });
  return {active:true,phase:state.phase*TAU,targets,moving:!!state.moving};
}
