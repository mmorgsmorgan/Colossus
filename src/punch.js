import {RIG} from './anatomy.js';

const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=a=>Math.hypot(...a);
const unit=a=>mul(a,1/(length(a)||1));
const mix=(a,b,t)=>add(mul(a,1-t),mul(b,t));
const smooth=(a,b,p)=>{const t=Math.max(0,Math.min(1,(p-a)/(b-a)));return t*t*t*(t*(t*6-15)+10);};
const identity=[0,0,0,1];
const inverse=q=>[-q[0],-q[1],-q[2],q[3]];
function product(a,b){return [
  a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],
  a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
  a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],
  a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]
];}
function rotate(q,v){const t=mul(cross(q.slice(0,3),v),2);return add(v,add(mul(t,q[3]),cross(q.slice(0,3),t)));}
function euler(x=0,y=0,z=0){return product(product([Math.sin(x/2),0,0,Math.cos(x/2)],[0,Math.sin(y/2),0,Math.cos(y/2)]),[0,0,Math.sin(z/2),Math.cos(z/2)]);}
function align(a,b){a=unit(a);b=unit(b);const d=dot(a,b);if(d<-.999999){const axis=unit(cross(a,Math.abs(a[0])<.8?[1,0,0]:[0,1,0]));return [...axis,0];}return unit([...cross(a,b),1+d]);}

// Correct pronation around an existing limb axis. Alignment alone determines
// reach but leaves an arbitrary wrist roll. Preserve the original contact
// point: the twist axis is exactly the transformed FIST_OFFSET vector.
function twistToward(q,axis,localNormal,desired,weight=1){
  axis=unit(axis);
  const projected=v=>unit(sub(v,mul(axis,dot(v,axis))));
  const a=projected(rotate(q,localNormal)),b=projected(desired);
  if(length(a)<.01||length(b)<.01)return q;
  const angle=Math.atan2(dot(axis,cross(a,b)),dot(a,b))*weight;
  return product([...mul(axis,Math.sin(angle*.5)),Math.cos(angle*.5)],q);
}
export function strikeWrist(side,direction,drive,grapple=false){
  const axis=unit(direction);
  const desired=grapple?[-side,.10,.06]:mix([-side*.72,.22,-.68],[-side*.12,-1,.06],drive);
  return twistToward(align(FIST_OFFSET(side),axis),axis,[0,0,1],desired);
}
export function palmNormal(rotation){return rotate(rotation,[0,0,1]);}
// Separate timing gives the torso a small lead and the fist a fast drive,
// followed by a slower, fully eased return. Endpoints have zero velocity.
const LIGHT={time:1,contactStart:.23,contactEnd:.52};
const HEAVY={time:1.52,contactStart:.43,contactEnd:.64};
const COUNTER={...LIGHT,time:.78};
export const punchProfile=kind=>kind==='heavy'?HEAVY:kind==='counter'?COUNTER:LIGHT;

export function punchEnvelope(progress,kind){
  const p=Math.max(0,Math.min(1,progress));
  if(kind==='heavy')return {
    load:smooth(0,.28,p)*(1-smooth(.32,.48,p)),
    extension:smooth(.34,.54,p)*(1-smooth(.57,.92,p)),
    shoulder:smooth(.29,.48,p)*(1-smooth(.61,.96,p)),
    hip:smooth(.25,.45,p)*(1-smooth(.57,.97,p))
  };
  return {
    load:smooth(0,.16,p)*(1-smooth(.16,.34,p)),
    extension:smooth(.16,.39,p)*(1-smooth(.43,.88,p)),
    shoulder:smooth(.11,.34,p)*(1-smooth(.46,.94,p)),
    hip:smooth(.07,.30,p)*(1-smooth(.44,.96,p))
  };
}

export const FIST_OFFSET=side=>[side*.005,-.085,.026];

// Positions and quaternions use the existing 1.8 m skeleton. Both the renderer
// and authoritative hit detection sample this same two-bone arm solution.
export function punchPose(progress,side=1,low=0,kind='light',rock=null,compactGuard=false,guardRecoil=0){
  const heavy=kind==='heavy',grapple=kind==='grapple';
  const motion=punchEnvelope(progress,kind),{extension,load,shoulder,hip}=motion;
  low=Math.max(0,Math.min(.85,low))*extension;
  const positions=RIG.map((r,i)=>r[1]<0?[...r[2]]:sub(r[2],RIG[r[1]][2]));
  const rotations=RIG.map(()=>[...identity]);
  positions[0][1]-=low*.22;
  const twist=grapple?0:side*(heavy?1.75:1);
  // A planted punch loads the rear hip, then transfers the center of mass
  // toward the lead foot. The arm IK below still solves to the same fist target.
  if(!grapple&&!rock){
    positions[0][0]+=side*(.026*load-(heavy?.042:.031)*hip);
    // Slight guard crouch gives both staggered legs enough IK reach
    // to actually plant on the ground, rather than hover at full extension.
    positions[0][1]-=.025+.030*load+(heavy?.028:.018)*hip;
    positions[0][2]+=(heavy?.060:.044)*hip-.022*load;
  }
  rotations[0]=euler(!grapple&&!rock?hip*.055-load*.022:0,-twist*(hip*.065-load*.025),!grapple&&!rock?side*(.04*load-.035*hip):0);
  rotations[1]=euler(low*.35+shoulder*(grapple?.15:.045)+(!grapple&&!rock?.075*hip-.045*load:0),-twist*(hip*.105-load*(heavy?.15:.04)));
  rotations[2]=euler(.025*shoulder,-twist*(shoulder*.19-load*(heavy?.19:.07)));
  rotations[4]=euler(0,twist*(shoulder*.22-load*.08));
  if(rock){
    positions[0][1]-=rock.lift*.13;
    rotations[1]=euler(rock.lift*.38-rock.load*.14+rock.release*.18);
    rotations[2]=euler(rock.lift*.18-rock.load*.10);
  }
  const spineQ=product(rotations[0],rotations[1]),chestQ=product(spineQ,rotations[2]);
  const spine=add(positions[0],rotate(rotations[0],positions[1]));
  const chest=add(spine,rotate(spineQ,positions[2]));
  const arms={};
  for(const s of [-1,1]){
    const arm=s===1?8:5,elbow=arm+1,hand=arm+2,active=grapple||s===side;
    const drive=active?extension:0,protract=active?shoulder:-shoulder*.16;
    positions[arm]=add(positions[arm],[-s*.016*protract,.012*protract,.034*protract-.012*(active?load:0)]);
    const shoulderPoint=add(chest,rotate(chestQ,positions[arm]));
    const guard=[s*((.19-.055*compactGuard)+(active?(heavy?.075:.014)*load:0)),(1.44+.07*compactGuard+.026*guardRecoil)-low*.25,.255-.065*guardRecoil-(active?(heavy?.11:.034)*load:.025*shoulder)];
    const reachTarget=grapple?[s*.21,1.28,.66]:[s*.085,1.385-low*.52,heavy?.78:.73];
    const target=rock?[s*(rock.radius*.76+.035),rock.y-rock.radius*.21,rock.z-rock.radius*.30]:mix(guard,reachTarget,drive);
    if(rock&&rock.release)target[2]+=.09*rock.release;
    target[0]+=s*.016*Math.sin(Math.PI*drive);
    const plannedDirection=unit(mix([s*.04,.86,.51],[0,-.02,1],drive));
    const upperRest=positions[elbow],lowerRest=positions[hand],upperLength=length(upperRest),lowerLength=length(lowerRest);
    const pole=sub([s*(.42-.025*drive),1.12-low*.4,.12+.16*drive],shoulderPoint);
    function solve(direction){
      const handWorld=rock?twistToward(align(FIST_OFFSET(s),[s*.04,.50,.86]),[s*.04,.50,.86],[0,0,1],[-s,.25,.05]):strikeWrist(s,direction,drive,grapple);
      const wristTarget=sub(target,rotate(handWorld,FIST_OFFSET(s)));
      const reach=sub(wristTarget,shoulderPoint),distance=Math.min(length(reach),upperLength+lowerLength-.006),axis=unit(reach);
      const wrist=add(shoulderPoint,mul(axis,distance));
      const bend=unit(sub(pole,mul(axis,dot(pole,axis))));
      const along=(upperLength**2-lowerLength**2+distance**2)/(2*distance);
      const elbowPoint=add(shoulderPoint,add(mul(axis,along),mul(bend,Math.sqrt(Math.max(0,upperLength**2-along**2)))));
      return {handWorld,wrist,elbowPoint};
    }
    let direction=plannedDirection,solution=solve(direction);
    // Solve the arm and wrist together. Align the knuckles to the actual
    // distal forearm, especially at impact; pronation still controls palm roll.
    // Keep the fist target fixed and preserve the special grab/rock poses.
    if(!grapple&&!rock){
      const alignment=.63+.32*drive;
      for(let i=0;i<8;i++){
        const lower=unit(sub(solution.wrist,solution.elbowPoint));
        const next=unit(mix(plannedDirection,lower,alignment));
        if(length(sub(next,direction))<.00005)break;
        direction=next;solution=solve(direction);
      }
    }
    const {handWorld,wrist,elbowPoint}=solution;
    const upperWorld=align(upperRest,sub(elbowPoint,shoulderPoint));
    const lowerAxis=sub(wrist,elbowPoint);
    const lowerWorld=twistToward(align(lowerRest,lowerAxis),lowerAxis,[0,0,1],palmNormal(handWorld),.68);
    rotations[arm]=product(inverse(chestQ),upperWorld);
    rotations[elbow]=product(inverse(upperWorld),lowerWorld);
    rotations[hand]=product(inverse(lowerWorld),handWorld);
    arms[s]={shoulder:shoulderPoint,elbow:elbowPoint,wrist,fist:add(wrist,rotate(handWorld,FIST_OFFSET(s)))};
  }
  return {positions,rotations,arms,motion,low};
}

// Snapshot reconciliation must not restart or rewind a confirmed swing.
export function syncPunch(state,snapshot){
  const same=state.punchSeq===snapshot.punchSeq&&state.punchKind===snapshot.punchKind;
  state.punchTime=same&&snapshot.punching?Math.max(state.punchTime||0,snapshot.punchTime||0):snapshot.punchTime;
  for(const key of ['punchSeq','punchSide','punching','punchCooldown','punchKind','punchLength'])state[key]=snapshot[key];
}
