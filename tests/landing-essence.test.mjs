import test from 'node:test';
import assert from 'node:assert/strict';
import {createActor} from '../src/dynamics.js';
import {bodyMass,resizeActor} from '../src/body.js';
import {landingProfile,landingStrike} from '../src/landing-combat.js';
import {resolveLanding,resolveStomp,resolveRockHit} from '../src/combat.js';
import {generateTerrain,heightAt,materialAt} from '../src/terrain.js';
import {createSession,seatPlayer,advanceSession,applyPlayerCommand} from '../src/session.js';
import {essenceBalance,awardTitanEssence,restoreEssence} from '../src/titan-essence.js';
import {soloJourneyData} from '../src/solo-journey.js';
const actor=(id,h,x=0,z=0,npc=false)=>{const a=createActor(id,id,{x,z,y:2});if(npc)a.vitalityScale=.62;resizeActor(a,h);return Object.assign(a,{npc,active:true,invulnerable:0,sandboxRegular:npc,ultimatePhase:'ready',aiClock:0});};
const landing=(a,mult=1)=>({kind:'landing',actor:a.id,x:a.x,z:a.z,height:a.height,force:bodyMass(a.height)*Math.sqrt(2*9.81*Math.max(1.15,a.height*.55))*mult});
test('real impact mass/velocity/radius scales, medium damage meaningful but weak fall or human excluded',()=>{
 const hits=[];
 for(const h of [4,18,60,90]){
  const a=actor('p',h),b=actor('regular',4.5,.5,0,true),event=landing(a);
  const p=landingProfile(event),old=b.health;
  resolveLanding(event,[a,b],e=>hits.push(e));
  const dealt=old-b.health;console.log(h,'m radius',p.radius.toFixed(2),'core',p.core.toFixed(2),'damage',dealt.toFixed(1),'dead',b.dead);
  if(h<60)assert.ok(dealt>10&&dealt<old&&!b.dead);
  else assert.equal(b.dead,true);
 }
 const a=actor('p',90),near=actor('near',4.5,0,0,true),p=landingProfile(landing(a));
 assert.equal(landingProfile(landing(actor('human',1.8))),null);
 assert.equal(landingProfile({...landing(a),force:bodyMass(90)*2.9}),null);
 assert.ok(landingStrike(p,near,p.radius*.75).damage<landingStrike(p,near,p.core*.5).damage*.2);
 assert.equal(landingStrike(p,near,p.radius+.01),null);
});
test('crush limited to direct unguarded ordinary, outer radius, same-size and boss resist; dodge, airborne, immunity, sanctuary and non-NPC ignored',()=>{
 const a=actor('p',90),event=landing(a),p=landingProfile(event);
 const b=actor('direct',4.5,p.core*.6,0,true),g=actor('guard',4.5,-p.core*.6,0,true),
 d=actor('dodging',4.5,0,p.core*.5,true),air=actor('air',4.5,0,-p.core*.5,true),
 inv=actor('inv',4.5,0,1,true),san=actor('san',4.5,1,1,true),far=actor('far',4.5,p.radius+1,0,true),
 outer=actor('outer',4.5,p.radius*.85,0,true),boss=actor('boss',12,0,1.8,true),peer=actor('peer',90,2,0,true),other=actor('friend',4.5,1,0,false);
 Object.assign(g,{blocking:true,yaw:Math.PI/2});d.dodgeTime=.3;air.grounded=false;inv.invulnerable=1;san.sanctuaryProtected=true;
 Object.assign(boss,{undying:true,sandboxRegular:false,vitalityScale:1});resizeActor(boss,12);
 const events=[],before=a.health;
 resolveLanding(event,[a,b,g,d,air,inv,san,far,outer,boss,peer,other],e=>events.push(e));
 assert.equal(b.dead,true);assert.equal(g.dead,false);assert.ok(events.find(e=>e.target==='guard').blocked);
 for(const target of [d,air,inv,san,far,other])assert.equal(target.health,target.maxHealth,target.id);
 for(const target of [outer,boss,peer])assert.ok(!target.dead&&target.health>target.maxHealth*.5,target.id);
 assert.equal(a.health,before);assert.equal(d.evadeSuccessSeq,1);
 assert.equal(events.filter(e=>e.target==='direct').length,1);
 a.sanctuaryProtected=true;assert.equal(resolveLanding(event,[a,g],e=>events.push(e)),0);
});
const terrain=generateTerrain(7);
const setup=(save=null)=>createSession(terrain,{undying:true,islandPacks:true,landmarks:true,journey:true,journeySave:save});
test('authoritative actual jump and descent generates one combat landing and one earned essence; ledger persists partial kills without duplicate reward',()=>{
 const s=setup(),player=seatPlayer(s,'player','Player'),a=player.actor;Object.assign(a,{active:true,invulnerable:100});resizeActor(a,90);
 const events=[],emit=e=>events.push(e);advanceSession(s,.05,emit);
 const g=s.islandPacks.islands.get(s.islandPacks.current),target=g.actors[0];
 // Controlled test setup puts a regular in the actual landing zone, with
 // its existing movement and contact simulation still run on each tick.
 Object.assign(target,{x:a.x+3,z:a.z,y:heightAt(s.terrain,a.x+3,a.z),home:{x:a.x+3,z:a.z,y:heightAt(s.terrain,a.x+3,a.z)},invulnerable:0});
 for(const b of g.actors.slice(1))Object.assign(b,{invulnerable:100});
 let now=performance.now();applyPlayerCommand(s,player,{type:'input',jump:true},emit,now);
 for(let i=0;i<180&&!events.some(e=>e.type==='impact'&&e.event.kind==='landing'&&e.event.actor===a.id);i++){
   now+=50;applyPlayerCommand(s,player,{type:'input',jump:false},emit,now);advanceSession(s,.05,emit,now);
 }
 const impacts=events.filter(e=>e.type==='impact'&&e.event.kind==='landing'&&e.event.actor===a.id);
 assert.equal(impacts.length,1);assert.ok(impacts[0].event.combatRadius>15);
 const landed=events.filter(e=>e.type==='combat'&&e.attack==='landing'&&e.target===target.id);
 console.log('actual jump',JSON.stringify({impact:impacts[0].event,hit:landed[0],targetDistance:Math.hypot(a.x-target.x,a.z-target.z)}).slice(0,1500));
 assert.equal(landed.length,1);assert.equal(target.dead,true);assert.equal(essenceBalance(s.journey),1);assert.equal(events.filter(e=>e.type==='essence'&&e.action==='earned').length,1);
 assert.equal(awardTitanEssence(s,landed[0],emit),false);
 const data=soloJourneyData(s.journey);assert.equal(data.version,2);
 const fresh=setup(data),p2=seatPlayer(fresh,'player','Player');p2.actor.active=true;advanceSession(fresh,.05,()=>{});
 assert.equal(essenceBalance(fresh.journey),1);assert.ok(fresh.islandPacks.islands.get(g.id).actors.find(b=>b.id===target.id)?.dead);
});
test('ordinary kill credit only player and unique; v1 migrate, v2 sanitizes, deliberate spend once, no full-health spend or reset leakage',()=>{
 const s=setup({version:1,seed:7,packs:[],earned:[]}),p=seatPlayer(s,'p','Player'),a=p.actor;a.active=true;advanceSession(s,.05,()=>{});
 assert.equal(essenceBalance(s.journey),0);
 const g=s.islandPacks.islands.get(s.islandPacks.current);const events=[],emit=e=>events.push(e);
 for(const b of g.actors.slice(0,3)){
  b.invulnerable=0;b.health=1;b.shield=0;b.ultimatePhase='spent';
  resolveRockHit({thrower:a,size:10,vx:5,vz:0},b,b,e=>{assert.ok(e.defeated);assert.ok(awardTitanEssence(s,e,emit));assert.equal(awardTitanEssence(s,e,emit),false);});
 }
 assert.equal(essenceBalance(s.journey),3);
 const fourth=g.actors[3];fourth.dead=true;assert.equal(awardTitanEssence(s,{attacker:g.actors[0].id,target:fourth.id,defeated:true},emit),false);
 a.health=a.maxHealth;a.shield=a.maxShield;applyPlayerCommand(s,p,{type:'essence-spend'},emit);assert.equal(essenceBalance(s.journey),3);
 a.health=a.maxHealth*.4;a.shield=a.maxShield*.2;
 applyPlayerCommand(s,p,{type:'essence-spend'},emit);
 assert.ok(Math.abs(a.health-a.maxHealth*.6)<1e-8);assert.ok(Math.abs(a.shield-a.maxShield*.5)<1e-8);assert.equal(essenceBalance(s.journey),0);
 applyPlayerCommand(s,p,{type:'essence-spend'},emit);assert.equal(events.filter(e=>e.type==='essence'&&e.action==='spent').length,1);
 const data=soloJourneyData(s.journey);const restored=setup(data);assert.equal(essenceBalance(restored.journey),0);assert.equal(restored.journey.essenceClaimed.size,3);
 const invalid=restoreEssence({claimed:[...data.essence.claimed,'island-9999-regular-0',data.essence.claimed[0]],spent:999},s.islandPacks.islands);
 assert.equal(invalid.essenceClaimed.size,3);assert.equal(invalid.essenceSpent,3);
 applyPlayerCommand(s,p,{type:'reset-journey',confirmed:true},emit);assert.equal(s.journey.essenceClaimed.size,0);assert.equal(s.journey.essenceSpent,0);
});
