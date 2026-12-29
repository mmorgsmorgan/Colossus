import {materialAt} from './terrain.js';

const DIRECTIONS=['north','northeast','east','southeast','south','southwest','west','northwest'];
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export function islandBearing(from,to){
  const dx=to.x-from.x,dz=to.z-from.z;
  if(Math.hypot(dx,dz)<4)return 'nearby';
  return DIRECTIONS[(Math.round(Math.atan2(dx,-dz)/(Math.PI/4))+8)%8];
}
function accomplished(boss){return !!boss&&(boss.defeatedOnce||boss.state==='fallen'||boss.state==='cleared');}
function nextIsland(session,actor,exclude){
  const groups=[...session.islandPacks.islands.values()];let best=null;
  for(const g of groups){
    if(g.id===exclude||accomplished(g.boss)||!g.sites?.length)continue;
    const site=g.sites.find(p=>p.village)||g.sites[Math.floor(g.sites.length/2)];
    if(!best||dist(actor,site)<best.distance)best={site,distance:dist(actor,site),n:groups.indexOf(g)+1};
  }
  return best?'Island '+best.n+' · '+guidance(actor,best.site):'Explore another island.';
}
function guidance(actor,point){const metres=Math.round(dist(actor,point)/5)*5,dir=islandBearing(actor,point);return dir==='nearby'?'nearby':dir+' · ~'+metres+' m';}
/** Read-only view of this sandbox session. No boss name, direction, or height
 *  is exposed until the local pack is actually cleared. The simulation owns
 *  all kills and encounter state; leaving, respawning and returning are safe. */
export function islandJourneyStatus(session,actor){
  const packs=session?.islandPacks;if(!packs||!actor)return null;
  const islands=[...packs.islands.values()],guardians=islands.filter(g=>g.boss),secured=guardians.filter(g=>accomplished(g.boss)).length;
  const summary={secured,total:guardians.length,kills:0,required:5,island:null,title:'Open water',phase:'sailing',hint:'Reach an island to discover its Titans.',detail:''};
  const land=materialAt(session.terrain,actor.x,actor.z)>=4;
  const id=land?packs.labelAt(actor.x,actor.z):null;
  const group=packs.islands.get(id??packs.current);
  if(!group){if(secured===guardians.length&&guardians.length)summary.hint='All island guardians defeated this journey.';else if(session.journey)summary.detail='Next: '+nextIsland(session,actor,null);return summary;}
  const n=islands.indexOf(group)+1,kills=group.cleared?5:group.actors.filter(a=>a.dead).length;
  const base={...summary,kills,island:group.id,title:'Island '+n};
  if(!land||id!==group.id){if(session.journey&&accomplished(group.boss))return {...base,phase:'sailing',title:'Open water',hint:'Journey continues · '+n+' secured',detail:'Next: '+nextIsland(session,actor,group.id)};return {...base,phase:'sailing',title:'At sea · Island '+n,hint:'Return to shore to resume this island.',detail:group.cleared?'Pack defeated':kills+' / 5 Titans defeated'};}
  if(!group.initialized)return {...base,phase:'searching',hint:'Discovering the island pack…',detail:'Explore the shore to begin.'};
  if(!group.cleared){
    const next=group.actors.filter(a=>!a.dead).reduce((best,a)=>!best||dist(actor,a)<dist(actor,best)?a:best,null);
    return {...base,phase:'pack',hint:'Defeat the five roaming Titans.',detail:next?'Nearest Titan: '+guidance(actor,next):'Confirming pack victory…'};
  }
  const boss=group.boss;
  if(!boss)return {...base,phase:'secured',hint:'Island pack defeated.',detail:'Explore another island.'};
  if(boss.state==='cleared'||boss.state==='fallen')return {...base,phase:'secured',hint:'Guardian defeated · Island secured',detail:secured===guardians.length?'All island guardians defeated!':session.journey?'Next: '+nextIsland(session,actor,group.id):'Explore another island to continue.'};
  if(boss.state==='alive'&&boss.actor&&!boss.actor.dead)return {...base,phase:'guardian',hint:'Guardian active · '+boss.spec.name,detail:'Guardian: '+guidance(actor,boss.actor)};
  if(boss.state==='omen')return {...base,phase:'omen',hint:'Guardian awakening · '+boss.spec.name,detail:'Stay alert and prepare to fight.'};
  if(boss.state==='cooldown'&&accomplished(boss))return {...base,phase:'returning',hint:'Guardian defeated before · Dormant',detail:'May return when you leave and revisit.'};
  if(boss.state==='cooldown')return {...base,phase:'returning',hint:'Guardian unlocked · Dormant',detail:'Move away, then revisit its area.'};
  const min=boss.spec.minHeight,where=guidance(actor,boss.site);
  return {...base,phase:actor.height<min?'growth':'unlocked',hint:'Guardian unlocked · '+min+' m required',detail:actor.height<min?'Grow to '+min+' m · Site '+where:'Guardian site: '+where};
}
