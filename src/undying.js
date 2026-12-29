import {SIZE,HALF,heightAt,materialAt} from './terrain.js';

// Sandbox-only exploration encounters. The authoritative simulation owns
// their timers; clients only receive visible actors and human-readable omens.
export const UNDYING = [
  {name:'The Bonebound',variant:'bone',role:'hunter',minHeight:5,height:8,radius:54,omen:'Bonebound: beware the evasive hunter. Strike after its dodge.'},
  {name:'The Relic Warden',variant:'relic',role:'juggernaut',minHeight:16,height:22,radius:72,omen:'Relic Warden: watch the heavy wind-up, dodge then counter.'},
  {name:'The Hollow',variant:'shadow',role:'ancient',minHeight:34,height:42,radius:90,omen:'The Hollow: leap over its ground shockwave and punish recovery.'}
];
export const OMEN_SECONDS=2.4, RETURN_SECONDS=45, CORPSE_SECONDS=6;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

// Coarse connected land components distinguish islands without scanning
// every terrain vertex. Village sites are preferred, then open inland points.
export function islandCandidates(world){
  const step=16,n=SIZE/step,labels=new Int32Array(n*n);
  labels.fill(-1);
  const candidates=[],islandSizes=[];
  const cell=(x,z)=>({x:x*step-HALF+step/2,z:z*step-HALF+step/2});
  const land=(x,z)=>{const p=cell(x,z);return materialAt(world,p.x,p.z)>=4;};
  const labelAt=(x,z)=>labels[Math.max(0,Math.min(n-1,Math.floor((z+HALF)/step)))*n+Math.max(0,Math.min(n-1,Math.floor((x+HALF)/step)))];
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const start=j*n+i;
    if(labels[start]!==-1||!land(i,j))continue;
    const id=islandSizes.length,queue=[start];labels[start]=id;
    for(let q=0;q<queue.length;q++){
      const k=queue[q],x=k%n,z=Math.floor(k/n);
      for(const [a,b] of [[x-1,z],[x+1,z],[x,z-1],[x,z+1]]){
        if(a<0||b<0||a>=n||b>=n)continue;
        const next=b*n+a;
        if(labels[next]===-1&&land(a,b)){labels[next]=id;queue.push(next);}
      }
      if(x>1&&z>1&&x<n-2&&z<n-2&&land(x-1,z)&&land(x+1,z)&&land(x,z-1)&&land(x,z+1)){
        const point=cell(x,z);candidates.push({...point,island:id,village:false});
      }
    }
    islandSizes.push(queue.length);
  }
  for(const village of world.villages??[]){
    const island=labelAt(village.x,village.z);
    if(island>=0)candidates.push({x:village.x,z:village.z,island,village:true});
  }
  const startIsland=labelAt(world.spawn.x,world.spawn.z);
  return {candidates:candidates.filter(p=>islandSizes[p.island]>=12),startIsland,labelAt,islandSizes};
}

export function createUndyingEncounters(world,limit=3){
  const {candidates,startIsland}=islandCandidates(world),chosen=[];
  for(const [index,spec] of UNDYING.slice(0,limit).entries()){
    // Spread out, preferring a different landmass for each encounter.
    const pool=candidates.filter(p=>distance(p,world.spawn)>145&&chosen.every(s=>distance(s.site,p)>160));
    const score=p=>(p.island===startIsland?0:3000)+(chosen.some(s=>s.site.island===p.island)?0:5000)+(p.village?400:0)-distance(p,world.spawn)*(index===0?1:.22);
    pool.sort((a,b)=>score(b)-score(a)||a.x-b.x||a.z-b.z);
    const site=pool[0];
    if(!site)continue;
    chosen.push({index,spec,site,state:'hidden',timer:0,departed:false,visits:0,actor:null,hinted:false});
  }
  return chosen;
}

export function encounterSpawn(world,site,players,spec){
  // Avoid material below water, buildings, and living players. Recheck on
  // every summon because the player may move during the omen.
  const candidates=[];
  for(const radius of [spec.radius*.38,spec.radius*.66,spec.radius*.88,spec.radius*1.05]){
    for(let i=0;i<16;i++){
      const angle=i*Math.PI/8,point={x:site.x+Math.sin(angle)*radius,z:site.z+Math.cos(angle)*radius};
      if(Math.abs(point.x)>HALF-8||Math.abs(point.z)>HALF-8||materialAt(world,point.x,point.z)<4)continue;
      // Don't emerge across a channel on a neighboring island.
      if([.2,.4,.6,.8].some(k=>materialAt(world,site.x+(point.x-site.x)*k,site.z+(point.z-site.z)*k)<4))continue;
      const y=heightAt(world,point.x,point.z);
      if([0,Math.PI/2,Math.PI,Math.PI*1.5].some(a=>{
        const x=point.x+Math.sin(a)*spec.height*.17,z=point.z+Math.cos(a)*spec.height*.17;
        return materialAt(world,x,z)<4||Math.abs(heightAt(world,x,z)-y)>spec.height*.18+1;
      }))continue;
      if((world.buildings??[]).some(b=>distance(point,b)<Math.max(b.w,b.d)*.7+spec.height*.24))continue;
      if(players.some(p=>!p.dead&&distance(point,p)<spec.height*.35+p.height*.28+5))continue;
      const nearest=Math.min(...players.filter(living).map(p=>distance(point,p)));
      // Prefer summons within sensing range, never right inside the player.
      candidates.push({...point,y,nearest});
    }
  }
  candidates.sort((a,b)=>a.nearest-b.nearest);
  const best=candidates[0];
  return best?{x:best.x,z:best.z,y:best.y}:null;
}
const living=p=>p.active&&!p.dead;
const eligible=(player,encounter,session)=>living(player)&&player.height>=encounter.spec.minHeight&&distance(player,encounter.site)<encounter.spec.radius&&(!session.islandPacks||session.islandPacks.islands.get(encounter.site.island)?.cleared&&session.islandPacks.labelAt(player.x,player.z)===encounter.site.island);
const alert=(emit,action,encounter,message)=>emit({type:'undying',action,name:encounter.spec.name,message});

export function advanceUndying(session,players,dt,emit,createRival){
  const world=session.terrain;
  const guide=players.find(living);
  if(guide){
    const ready=session.undying.filter(e=>e.state==='hidden'&&!e.hinted&&(!session.islandPacks||session.islandPacks.islands.get(e.site.island)?.cleared)&&guide.height>=e.spec.minHeight&&distance(guide,e.site)>=e.spec.radius)
      .sort((a,b)=>distance(guide,a.site)-distance(guide,b.site));
    const next=ready[0];
    if(next){
      next.hinted=true;
      const dx=next.site.x-guide.x,dz=next.site.z-guide.z;
      const bearing=[ 'north','northeast','east','southeast','south','southwest','west','northwest' ][(Math.round(Math.atan2(dx,-dz)/(Math.PI/4))+8)%8];
      alert(emit,'hint',next,'A rumor of '+next.spec.name+' drifts from the '+bearing+'. Explore the islands.');
    }
  }
  for(const e of session.undying){
    if(e.state==='alive'){
      if(!e.actor.dead)continue;
      e.state='fallen';e.defeatedOnce=true;e.timer=CORPSE_SECONDS;
      alert(emit,'defeated',e,e.spec.name+(session.islandPacks?' has fallen. This island is secured.':' has fallen. The island quiets, but its rival is not gone forever.'));
      continue;
    }
    if(e.state==='fallen'){
      e.timer-=dt;
      if(e.timer>0)continue;
      // Keep the fallen actor long enough for its fall animation and impact.
      e.actor=null;e.state=session.islandPacks?'cleared':'cooldown';e.timer=RETURN_SECONDS;e.departed=false;
      continue;
    }
    if(e.state==='cooldown'){
      e.timer=Math.max(0,e.timer-dt);
      if(players.every(p=>!living(p)||distance(p,e.site)>e.spec.radius*1.5))e.departed=true;
      if(e.timer>0||!e.departed)continue;
      e.state='hidden';
    }
    if(e.state==='hidden'){
      if(!players.some(p=>eligible(p,e,session)))continue;
      e.state='omen';e.timer=OMEN_SECONDS;
      alert(emit,'omen',e,(e.visits?'The silence breaks again. ':'An old presence stirs. ')+e.spec.omen);
      continue;
    }
    if(e.state==='omen'){
      if(!players.some(p=>eligible(p,e,session))){
        e.state='cooldown';e.timer=5;e.departed=false;
        continue;
      }
      e.timer-=dt;
      if(e.timer>0)continue;
      const spawn=encounterSpawn(world,e.site,players,e.spec);
      if(!spawn){e.timer=1;continue;}
      e.actor=createRival(e.index,spawn,e.spec.height,false,e.spec);
      e.visits++;e.state='alive';
      alert(emit,'arrived',e,e.spec.name+' rises from the island.');
    }
  }
  session.rivals=session.undying.filter(e=>e.actor).map(e=>e.actor);
}

export function resetUndying(session){
  for(const e of session.undying){Object.assign(e,{state:'hidden',timer:0,departed:false,visits:0,actor:null,hinted:false,defeatedOnce:false});}
  session.rivals=[];
}
