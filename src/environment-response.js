import {heightAt,materialAt,clamp} from './terrain.js';
export const WATER_LINE=.45,MAX_ENV_SOURCES=4;
const smooth=(x)=>{x=clamp(x,0,1);return x*x*(3-2*x);};
const finite=(v)=>Number.isFinite(v)?v:0;
/** Wading drag varies with water depth relative to body height. Deep swimming
 * retains the original .48 movement factor; a charged Tidewalk is exempt. */
export function waterMotion(world,actor,x=actor.x,z=actor.z){
  const h=Math.max(1.8,actor.height||1.8),floor=heightAt(world,x,z);
  const wet=(materialAt(world,x,z)<4||floor<WATER_LINE-.12)&&floor<WATER_LINE;
  const depth=wet?Math.max(0,WATER_LINE-floor):0;
  const tide=!!actor.tidewalkTime&&actor.tidewalkTime>0;
  const relative=depth/h,swim=wet&&!tide&&relative>.65;
  const airborne=Number.isFinite(actor.y)&&actor.y>WATER_LINE+Math.min(.25,h*.02);
  const drag=!wet||tide||airborne?1:1-.52*smooth(relative/.65);
  return {wet,depth,relative,drag,swim,tide,floor};
}
export function waterContactState(world,a){
  const m=waterMotion(world,a),h=Math.max(1.8,a.height);
  const groundedWet=m.wet&&!m.tide&&a.y<=WATER_LINE+Math.min(.25,h*.02);
  const submerged=groundedWet?clamp((WATER_LINE-a.y)/h,0,1):0;
  return {...m,groundedWet,submerged,mode:m.tide&&m.wet?'tide':!groundedWet?'dry':m.swim?'swim':'wade'};
}
/** Distinct, render-only surface crossings; never terrain damage or new
 * gameplay impact impulse. A descent across the surface takes precedence. */
export function waterCrossing(previous,current,vy,height,wasAirborne){
  if(current.tide||!current.groundedWet&&!previous)return null;
  if(!previous&&current.groundedWet)return wasAirborne&&vy<-2?'water-landing':'water-entry';
  if(previous&&!current.groundedWet)return 'water-exit';
  return null;
}
export function waterWake(actor){
  const h=Math.max(1.8,finite(actor.height)),speed=Math.max(0,Number.isFinite(actor.waterSpeed)?actor.waterSpeed:Math.hypot(finite(actor.vx),finite(actor.vz))),sub=clamp(finite(actor.waterSubmerged),0,1);
  if(actor.dead||actor.waterMode==='tide'||!['wade','swim'].includes(actor.waterMode)||speed<.15||sub<=0)return null;
  // Water crossing area increases with immersion and the velocity term is
  // bounded so tiny/slow actors do not generate enormous wakes.
  const pressure=speed*speed/(speed*speed+24),immersion=smooth(Math.min(1,sub*4));
  const radius=clamp(h*.10*(.65+immersion*.65),.55,11),amplitude=clamp((.13+h*.021)*pressure*(.2+.8*immersion),.02,2.5);
  const vx=finite(actor.vx),vz=finite(actor.vz),l=Math.hypot(vx,vz);
  return {id:actor.id,x:actor.x,z:actor.z,y:WATER_LINE,radius,amplitude,dx:l>.05?vx/l:Math.sin(actor.yaw||0),dz:l>.05?vz/l:Math.cos(actor.yaw||0),strength:pressure,submerged:sub};
}
export function airGust(actor){
  if(!actor||actor.dead||actor.active===false)return null;
  let vx=finite(actor.vx)+finite(actor.knockX),vz=finite(actor.vz)+finite(actor.knockZ);const vy=finite(actor.vy),h=Math.max(1.8,finite(actor.height));
  const desired=Math.hypot(vx,vz),actual=Number.isFinite(actor.waterSpeed)?Math.max(0,actor.waterSpeed):desired;if(desired>actual&&desired>.01){vx*=actual/desired;vz*=actual/desired;}
  const speed=Math.hypot(vx,vz,vy),horizontal=Math.hypot(vx,vz);
  if(speed<.18||h<3.5)return null;
  // Dynamic pressure ~ velocity squared; cross section controls radius,
  // not damage. No radial gust from mere stationary proximity.
  const q=speed*speed,pressure=q/(q+100),size=clamp(h/45,0,1);
  return {id:actor.id,x:actor.x,z:actor.z,y:actor.y,top:actor.y+h,height:h,radius:clamp(h*.34+speed*.45,2,55),strength:pressure*size,dx:horizontal>.1?vx/horizontal:0,dz:horizontal>.1?vz/horizontal:0,vy:clamp(vy/25,-1,1),speed};
}
export function environmentSources(actors,observer,max=MAX_ENV_SOURCES){
  const all=(actors||[]).filter(a=>a&&!a.dead&&Math.hypot(a.x-observer.x,a.z-observer.z)<Math.max(140,observer.height*5));
  all.sort((a,b)=>Math.hypot(a.x-observer.x,a.z-observer.z)-Math.hypot(b.x-observer.x,b.z-observer.z));
  return {gusts:all.map(airGust).filter(Boolean).slice(0,max),wakes:all.map(waterWake).filter(Boolean).slice(0,max)};
}
export function gustAt(sources,x,y,z,{cloud=false,fish=false,bird=false}={}){
  let gx=0,gz=0,gy=0,strength=0;
  for(const g of sources||[]){
    const dx=x-g.x,dz=z-g.z,d=Math.hypot(dx,dz),heightGap=y<g.y?g.y-y:y>g.top?y-g.top:0;
    // Only low cloud/mist actually intersecting the local body/wake can move.
    if(heightGap>(cloud?Math.max(2,g.radius*.25):bird?g.radius*.6:fish?g.radius:g.radius*.8))continue;
    const behind=-(dx*g.dx+dz*g.dz),side=Math.abs(dx*g.dz-dz*g.dx);
    const near=Math.max(0,1-d/g.radius);
    const tail=behind>0&&behind<g.radius*1.7?Math.max(0,1-side/(g.radius*.55))*Math.max(0,1-behind/(g.radius*1.7))*.55:0;
    const v=Math.max(near,tail)*g.strength;
    if(v<=0)continue;
    const outX=d>.01?dx/d:0,outZ=d>.01?dz/d:0;
    gx+=(outX*.65+g.dx*.7)*v;gz+=(outZ*.65+g.dz*.7)*v;gy+=(cloud?.55:bird?.8:.2+Math.max(0,g.vy)*.45)*v;strength=Math.max(strength,v);
  }
  return {x:gx,y:gy,z:gz,strength};
}

/** Short wake memory; bounded to the nearest four current or recent sources. */
export class TemporalResponse{
  constructor(){this.gusts=[];this.wakes=[];}
  update(next,dt){
    const smoothList=(old,live,field,decay)=>{
      const fresh=live.map((v,i)=>{
        const previous=old.find(o=>o.id===v.id);
        const value=previous?previous[field]+(v[field]-previous[field])*(1-Math.exp(-dt*9)):v[field]*(1-Math.exp(-dt*9));
        return {...v,[field]:value};
      });
      for(const v of old)if(!live.some(n=>n.id===v.id)){
        const value=v[field]*Math.exp(-dt*decay);if(value>.015)fresh.push({...v,[field]:value});
      }
      return fresh.slice(0,MAX_ENV_SOURCES);
    };
    this.gusts=smoothList(this.gusts,next.gusts,'strength',2.5);this.wakes=smoothList(this.wakes,next.wakes,'amplitude',1.8);
    return {gusts:this.gusts,wakes:this.wakes};
  }
}

export function impactAirBurst(event,y){
  if(!['landing','stomp','fall','water-landing'].includes(event.kind)||event.height<5)return null;
  const h=event.height,mass=75*Math.pow(h/1.8,3),speed=Math.max(0,finite(event.force)/Math.max(1,mass));
  if(speed<2.5)return null;
  const strength=clamp(speed*speed/(speed*speed+100)*h/36,.04,1);
  return {id:'impact-'+event.id,x:event.x,z:event.z,y,top:y+Math.min(13,h*.16),height:h,radius:clamp(h*.44*Math.sqrt(speed/9),3,65),strength,dx:0,dz:0,vy:.3,speed};
}
