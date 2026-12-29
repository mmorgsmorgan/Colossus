import test from 'node:test';
import assert from 'node:assert/strict';
import {islandJourneyStatus,islandBearing} from '../src/island-journey.js';
import {advanceUndying,resetUndying} from '../src/undying.js';
import {SIZE,HALF} from '../src/terrain.js';

const materials=new Uint8Array(SIZE*SIZE).fill(6);
function setup(){
 const actor={x:0,z:0,y:0,height:2,active:true,dead:false};
 const a={id:0,initialized:true,cleared:false,actors:Array.from({length:5},(_,i)=>({x:10+i*10,z:0,dead:i<2})),boss:{state:'hidden',spec:{name:'SECRET_1',minHeight:12,radius:20},site:{x:0,z:-110,island:0},hinted:false,actor:null}};
 const b={id:1,initialized:false,actors:[],cleared:false,boss:{state:'hidden',spec:{name:'SECRET_2',minHeight:6,radius:20},site:{x:110,z:0,island:1},hinted:false,actor:null}};
 const terrain={materials:materials.slice(),spawn:{x:0,z:0},buildings:[]},s={terrain,islandPacks:{islands:new Map([[0,a],[1,b]]),labelAt:(x)=>x<100?0:1,current:0},undying:[a.boss,b.boss]};
 return {s,actor,a,b};
}
test('five-pack progress never leaks guardian identity, site or size before clear',()=>{
 const {s,actor,a}=setup();const v=islandJourneyStatus(s,actor);
 assert.equal(v.kills,2);assert.equal(v.required,5);assert.equal(v.phase,'pack');assert.match(v.detail,/east/);
 const text=JSON.stringify(v);assert.doesNotMatch(text,/SECRET|110|12 m|guardian unlocked/i);
 a.actors.forEach(x=>x.dead=true);assert.equal(islandJourneyStatus(s,actor).phase,'pack');
 a.cleared=true;const w=islandJourneyStatus(s,actor);assert.equal(w.phase,'growth');assert.match(w.hint,/12 m required/);assert.match(w.detail,/north/);
 actor.height=12;assert.equal(islandJourneyStatus(s,actor).phase,'unlocked');
});
test('real guardian states distinguish unlocked, awakening, fighting, secured and dormant accomplishment',()=>{
 const {s,actor,a,b}=setup();a.cleared=true;a.actors.forEach(x=>x.dead=true);
 a.boss.state='omen';assert.equal(islandJourneyStatus(s,actor).phase,'omen');
 a.boss.state='alive';a.boss.actor={x:-18,z:0,dead:false};assert.match(islandJourneyStatus(s,actor).detail,/west/);
 a.boss.state='fallen';assert.equal(islandJourneyStatus(s,actor).phase,'secured');assert.equal(islandJourneyStatus(s,actor).secured,1);
 a.boss.state='cleared';assert.equal(islandJourneyStatus(s,actor).secured,1);
 a.boss.state='cooldown';a.boss.defeatedOnce=true;const returning=islandJourneyStatus(s,actor);assert.equal(returning.phase,'returning');assert.equal(returning.secured,1);
 actor.x=200;s.islandPacks.current=1;const next=islandJourneyStatus(s,actor);assert.equal(next.phase,'searching');assert.equal(next.secured,1);assert.equal(next.kills,0);
 actor.x=0;assert.equal(islandJourneyStatus(s,actor).kills,5);
 b.boss.state='cleared';a.boss.state='cleared';assert.equal(islandJourneyStatus(s,actor).secured,2);
});
test('at sea retains progress and does not claim the map location on water',()=>{
 const {s,actor,a}=setup();
 s.terrain.materials[(HALF)*SIZE+HALF]=2;const view=islandJourneyStatus(s,actor);assert.equal(view.phase,'sailing');assert.equal(view.kills,2);assert.match(view.hint,/shore/);
 s.islandPacks.current=null;assert.equal(islandJourneyStatus(s,actor).island,null);assert.equal(islandJourneyStatus({},actor),null);
 assert.equal(islandBearing({x:0,z:0},{x:-5,z:-5}),'northwest');
});
test('guardian rumors are gated by actual island pack wipe; reset clears the accomplishment',()=>{
 const {s,actor,a,b}=setup();actor.height=90;const events=[];
 advanceUndying(s,[actor],.01,e=>events.push(e),()=>{throw Error('unexpected spawn');});
 assert.equal(events.length,0);assert.equal(a.boss.hinted,false);assert.equal(b.boss.hinted,false);
 a.cleared=true;advanceUndying(s,[actor],.01,e=>events.push(e),()=>{throw Error('unexpected spawn');});
 assert.equal(events.length,1);assert.equal(events[0].action,'hint');assert.match(events[0].message,/SECRET_1/);assert.equal(b.boss.hinted,false);
 a.boss.defeatedOnce=true;resetUndying(s);assert.equal(a.boss.defeatedOnce,false);
});
