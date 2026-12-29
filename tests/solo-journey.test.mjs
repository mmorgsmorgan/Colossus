import test from 'node:test';
import assert from 'node:assert/strict';
import {generateTerrain,heightAt,materialAt} from '../src/terrain.js';
import {createSession,seatPlayer,advanceSession,applyPlayerCommand} from '../src/session.js';
import {resizeActor} from '../src/body.js';
import {resolveRockHit} from '../src/combat.js';
import {shieldCapacity,absorbDamage} from '../src/vitality.js';
import {updateSprint} from '../src/movement.js';
import {activateTidewalk,TIDEWALK_SECONDS} from '../src/tide-sigil.js';
import {encounterSpawn} from '../src/undying.js';
import {spawnPack} from '../src/island-packs.js';
import {islandJourneyStatus} from '../src/island-journey.js';
import {journeyBonuses,soloJourneyData,SOLO_JOURNEY_SAVE,updateSoloJourney,waystoneFor} from '../src/solo-journey.js';
import {EXPEDITION_SAVE} from '../src/expedition.js';
import {resolveMode} from '../src/mode.js';
const base=generateTerrain(7);
const make=(save=null)=>createSession(base,{undying:true,islandPacks:true,sigils:true,journey:true,journeySave:save});
const hit=(attacker,target,emit)=>resolveRockHit({thrower:attacker,size:10,vx:5,vz:0},target,target,emit);
test('published entry supports Solo Journey and Expedition exclusively',()=>{
 for(const [q,mode] of [['','solo'],['?mode=solo','solo'],['?mode=expedition','expedition'],['?mode=multiplayer','solo'],['?room=frank-42','solo']])assert.equal(resolveMode(new URLSearchParams(q)),mode);
 assert.notEqual(SOLO_JOURNEY_SAVE,EXPEDITION_SAVE);
 const mp=createSession(base);assert.equal(mp.journey,undefined);
 const exp=createSession(base,{expedition:true,journey:true,islandPacks:true});assert.equal(exp.journey,undefined);
});
test('actual guardian defeat earns shield immediately at giant size; reload, next island, travel and reset preserve rules',()=>{
 let s=make(),p=seatPlayer(s,'p','Player'),a=p.actor,events=[],emit=e=>events.push(e);
 a.active=true;resizeActor(a,60);advanceSession(s,.05,emit);
 const g=s.islandPacks.islands.get(s.islandPacks.current);assert.equal(g.actors.length,5);
 // Set up finishing hits after regulars' final moves; production strike routine handles death.
 for(const r of g.actors){r.health=1;r.shield=0;r.ultimatePhase='spent';r.invulnerable=0;hit(a,r,emit);assert.equal(r.dead,true);}
 Object.assign(a,{x:g.boss.site.x,z:g.boss.site.z,y:heightAt(s.terrain,g.boss.site.x,g.boss.site.z)});
 for(let i=0;i<65;i++)advanceSession(s,.05,emit);
 assert.equal(g.cleared,true);assert.equal(g.boss.state,'alive');assert.equal(s.journey.earned.size,0);assert.ok(s.journey.packs.has(g.id));
 const boss=g.boss.actor;boss.health=1;boss.shield=0;boss.invulnerable=0;a.shieldDelay=10;a.shield=25;const oldMax=a.maxShield;
 hit(a,boss,emit);assert.equal(boss.dead,true);
 updateSoloJourney(s,emit);
 assert.equal(s.journey.earned.size,1);assert.equal(a.maxShield,Math.round(shieldCapacity(60)*1.25));assert.equal(a.shield,25+a.maxShield-oldMax);assert.equal(a.journeyShieldBonus,.25);
 let data=soloJourneyData(s.journey);assert.equal(events.filter(e=>e.type==='journeyReward').length,1);
 updateSoloJourney(s,emit);assert.equal(events.filter(e=>e.type==='journeyReward').length,1);
 // Fresh session hydrates the secured island and earned bonuses, not an extra reward.
 s=make(JSON.parse(JSON.stringify(data)));p=seatPlayer(s,'p','Player');a=p.actor;a.active=true;resizeActor(a,60);events=[];
 assert.equal(a.maxShield,Math.round(shieldCapacity(60)*1.25));assert.equal(s.islandPacks.islands.get(g.id).boss.state,'cleared');assert.equal(s.islandPacks.islands.get(g.id).actors.length,0);
 advanceSession(s,.05,emit);assert.equal(events.filter(e=>e.type==='journeyReward').length,0);assert.equal(islandJourneyStatus(s,a).kills,5);assert.match(islandJourneyStatus(s,a).detail,/Next: Island/);
 // A later encounter on another island uses the earned actual shield capacity.
 const next=[...s.islandPacks.islands.values()].find(x=>x.id!==g.id&&x.sites.length>80);
 const site=next.sites.find(x=>x.village)||next.sites[Math.floor(next.sites.length/2)];
 Object.assign(a,{x:site.x,z:site.z,y:heightAt(s.terrain,site.x,site.z)});advanceSession(s,.05,emit);
 assert.equal(s.islandPacks.current,next.id);assert.equal(next.actors.length,5);assert.ok(next.actors.every(x=>x.journeyShieldBonus===undefined));
 const prev=a.maxShield;a.shield=prev;a.health=a.maxHealth;
 const plain=seatPlayer(createSession(base),'plain','Plain').actor;resizeActor(plain,60);
 const normal=plain.maxShield;assert.ok(prev>normal);
 const damage=35;absorbDamage(a,damage,'light',false);absorbDamage(plain,damage,'light',false);
 assert.equal(a.shield-plain.shield,prev-normal);
 // Locked waystones cannot teleport; unlocked waystones maintain real health/shield.
 let before={x:a.x,z:a.z};applyPlayerCommand(s,p,{type:'waystone',island:next.id},emit);assert.equal(p.actor.x,before.x);
 a.shield=20;a.stamina=32;const fraction=a.shield/a.maxShield;
 applyPlayerCommand(s,p,{type:'waystone',island:g.id},emit);a=p.actor;assert.equal(a.x,waystoneFor(s,g.id).x);assert.equal(a.height,60);assert.ok(Math.abs(a.shield/a.maxShield-fraction)<1e-8);assert.equal(a.stamina,32);
 applyPlayerCommand(s,p,{type:'travel',place:'restart'},emit);assert.equal(s.journey.earned.size,1);assert.equal(p.actor.height,60);
 p.actor.dead=true;p.actor.deadTime=3;p.actor.fallImpact=true;applyPlayerCommand(s,p,{type:'respawn'},emit);assert.equal(s.journey.earned.size,1);assert.equal(p.actor.journeyShieldBonus,.25);
 applyPlayerCommand(s,p,{type:'reset-journey'},emit);assert.equal(s.journey.earned.size,1);
 applyPlayerCommand(s,p,{type:'reset-journey',confirmed:true},emit);assert.equal(s.journey.earned.size,0);assert.equal(s.journey.packs.size,0);assert.equal(p.actor.maxShield,shieldCapacity(1.8));
});
test('validated version, seed and island IDs cannot create arbitrary or duplicate upgrades; later rewards affect stamina and tide time',()=>{
 const s=make(),ids=[...s.islandPacks.islands.keys()].slice(0,3);
 const invalid=make({version:99,seed:7,packs:ids,earned:ids});assert.equal(invalid.journey.earned.size,0);
 const mismatch=make({version:1,seed:999,packs:ids,earned:ids});assert.equal(mismatch.journey.earned.size,0);
 const restored=make({version:1,seed:7,packs:[...ids,99999],earned:[...ids,ids[0],99999,'1']});
 assert.equal(restored.journey.earned.size,3);assert.equal(restored.journey.packs.size,3);
 const p=seatPlayer(restored,'p','Player'),a=p.actor;a.active=true;a.stamina=25;
 updateSprint(a,false,false,1);assert.equal(a.stamina,43.75);
 p.sigilCharge=1;assert.ok(activateTidewalk(restored,p,()=>{}));assert.equal(a.tidewalkTime,TIDEWALK_SECONDS+6);
 assert.equal(journeyBonuses(99).shield,.45);
});

test('every advertised seed-7 journey island fits five regulars; scenic micro-islands are not impossible objectives and named guardians remain',()=>{
 const s=createSession(base,{undying:true,islandPacks:true,landmarks:true,journey:true}),groups=[...s.islandPacks.islands.values()];
 assert.equal(groups.length,10);assert.ok(groups.some(g=>g.id===s.islandPacks.startIsland));
 for(const g of groups){
  const site=g.id===s.islandPacks.startIsland?base.spawn:g.sites.find(x=>x.village)||g.sites[Math.floor(g.sites.length/2)];
  const probe={...site,y:heightAt(base,site.x,site.z),height:1.8,active:true,dead:false};
  assert.equal(spawnPack(base,g,probe,s.landmarks??[]).length,5);
  const shores=g.sites.filter(q=>[0,1,2,3].some(k=>materialAt(base,q.x+Math.sin(k*Math.PI/2)*35,q.z+Math.cos(k*Math.PI/2)*35)<4));
  assert.ok(shores.length>=3);
  for(const coast of [shores[0],shores[Math.floor(shores.length/2)],shores.at(-1)]){
    const player={...coast,y:heightAt(base,coast.x,coast.z),height:1.8,active:true,dead:false};
    assert.equal(spawnPack(base,g,player,s.landmarks).length,5,'Coastal pack: '+g.id);
  }
  const e=g.boss,a={...e.site,height:e.spec.minHeight,y:heightAt(base,e.site.x,e.site.z),active:true,dead:false};
  assert.ok(encounterSpawn(base,e.site,[a],e.spec),'Guardian can emerge on '+g.id);
 }
 for(const name of ['The Bonebound','The Relic Warden','The Hollow'])assert.ok(groups.some(g=>g.boss.spec.name===name),name);
});
