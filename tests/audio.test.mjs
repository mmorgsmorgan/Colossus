import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldAudio, impactRecipe, stereoPan, surfaceFor } from '../src/audio.js';
import {recordedLayers,recordedStepSurface,chooseRecordedTake} from '../src/recorded-audio.js';
class Param {
 constructor(){this.value=0;this.events=[]}
 setValueAtTime(v,t){this.events.push(['set',v,t]);this.value=v}
 exponentialRampToValueAtTime(v,t){assert.ok(v>0);this.events.push(['exp',v,t])}
 setTargetAtTime(v,t,tau){this.events.push(['target',v,t,tau]);this.value=v}
}
class Node {
 constructor(c){this.context=c;for(const name of ['gain','frequency','Q','pan','threshold','knee','ratio','attack','release'])this[name]=new Param();this.links=[];}
 connect(n){this.links.push(n);return n}
 disconnect(){this.links=[]}
 start(...a){this.context.started.push([this,a])}
 stop(t){this.stopAt=t}
}
class Context {
 constructor(){this.currentTime=0;this.sampleRate=8000;this.state='running';this.destination=new Node(this);this.started=[];this.resumeCount=0}
 createGain(){return new Node(this)} createDynamicsCompressor(){return new Node(this)} createBiquadFilter(){return new Node(this)} createStereoPanner(){return new Node(this)} createOscillator(){return new Node(this)} createBufferSource(){return new Node(this)}
 createBuffer(ch,n,sr){const samples=new Float32Array(n);return {duration:n/sr,getChannelData:()=>samples}}
 resume(){this.resumeCount++;return Promise.resolve()}
}
function installMockRecordings(audio){
 const b={duration:.5,length:12000};for(const key of ['grass','sand','gravel','stone','water','snow','landing','rumble','debris','punch','fabric','whoosh','cloth','stone-lift','jump'])audio.recordings.set(key,[b,b,b,b]);
 audio.startRecordedLoop('music',b);
}
const withAudio=fn=>{const old=globalThis.AudioContext;globalThis.AudioContext=Context;try{return fn()}finally{globalThis.AudioContext=old}};
test('terrain footfalls and height produce distinct layered signatures',()=>{
 assert.deepEqual([0,4,6,10,15].map(n=>surfaceFor(n)),['water','sand','grass','stone','snow']);
 const signatures=[0,4,6,10,15].map(n=>JSON.stringify(impactRecipe('step',8,n)));
 assert.equal(new Set(signatures).size,5);
 assert.ok(impactRecipe('step',60)[0].frequency<impactRecipe('step',1.8)[0].frequency);
 assert.ok(impactRecipe('stomp',40).length>impactRecipe('step',40).length);
});
test('combat, rock and ultimate cues are distinguishable and bounded',()=>{
 const names=['guard','shield','punch','heavy','whiff','heavyWhiff','lift','grab','omen','collect','ultimate-warning-crest','ultimate-warning-ember','ultimate-release-crest','ultimate-release-mist'];
 const signatures=names.map(k=>JSON.stringify(impactRecipe(k,20)));assert.equal(new Set(signatures).size,names.length);
 for(const kind of names)for(const layer of impactRecipe(kind,20)){assert.ok(layer.duration>0&&layer.duration<=2);assert.ok(layer.level>0&&layer.level<1)}
});
test('stereo coordinates follow listener orientation, with center and safe bounds',()=>{
 assert.equal(stereoPan({x:10,z:0},{x:0,z:0},0),.9);
 assert.equal(stereoPan({x:10,z:0},{x:0,z:0},Math.PI),-.9);
 assert.equal(stereoPan({x:1,z:2},{x:1,z:2},0),0);
});
test('no audio context before interaction, limiter and mute respected, voices bounded',()=>withAudio(()=>{
 const a=new WorldAudio();
 a.impact({kind:'step',height:2,x:0,z:0},0);assert.equal(a.ctx,null);
 a.setEnabled(false);a.start();installMockRecordings(a);assert.equal(a.master.gain.value,0);
 const count=a.ctx.started.length;a.impact({kind:'stomp',height:60,x:0,z:0},0);assert.equal(a.ctx.started.length,count);
 a.setEnabled(true);assert.equal(a.master.gain.value,.3);assert.equal(a.limiter.ratio.value,12);
 for(let i=0;i<50;i++)a.impact({kind:'stomp',height:60,x:0,z:0},0);
 assert.equal(a.fxVoices.length,48);
 a.ctx.currentTime=2;a.impact({kind:'punch',height:2,x:0,z:0},0);
 assert.ok(a.fxVoices.length<48);
}));
test('adaptive score honors separate music mute, pauses and no distant impacts',()=>withAudio(()=>{
 const a=new WorldAudio();a.start();installMockRecordings(a);
 const player={id:'p',x:0,z:0,height:5,grounded:true},enemy={id:'e',npc:true,x:9,z:0,height:12};
 a.ctx.currentTime=.2;a.update(player,{actors:[player,enemy]});assert.ok(a.loopSources.has("music"));assert.ok(a.threat>0);
 a.setMusicEnabled(false);assert.equal(a.music.gain.value,0);assert.equal(a.master.gain.value,.3);
 const count=a.ctx.started.length;a.impact({kind:'heavy',height:2,x:999,z:999},1000);assert.equal(a.ctx.started.length,count);
 a.ctx.currentTime=1;a.update(player,{paused:true});assert.equal(a.master.gain.value,0);
 a.update(player,{active:false});assert.equal(a.master.gain.value,0);
}));
test('actor action observation plays a whiff only once per punch sequence and dodge once',()=>withAudio(()=>{
 const a=new WorldAudio();a.start();installMockRecordings(a);
 const player={id:'p',x:0,z:0,height:5,active:true,grounded:true,punchSeq:0};
 a.update(player,{actors:[player]});
 const before=a.ctx.started.length;
 a.ctx.currentTime=.03;const punch={...player,punching:true,punchSeq:1,punchKind:'heavy'};a.update(punch,{actors:[punch]});
 const after=a.ctx.started.length;assert.ok(after>before);
 a.ctx.currentTime=.04;a.update(punch,{actors:[punch]});assert.equal(a.ctx.started.length,after);
}));

test('music and effects are independent controls, including ambient wave bus',()=>withAudio(()=>{
 const a=new WorldAudio();a.start();installMockRecordings(a);const b={duration:.5,length:12000};a.startRecordedLoop('wind',b);a.startRecordedLoop('surf',b);
 a.setMusicEnabled(false);assert.equal(a.music.gain.value,0);assert.equal(a.fx.gain.value,.86);assert.equal(a.contact.gain.value,.90);assert.equal(a.amb.gain.value,.60);assert.equal(a.master.gain.value,.3);
 const before=a.ctx.started.length;a.impact({kind:'step',height:3,x:0,z:0},0,false,6);a.impact({kind:'punch',height:3,x:0,z:0},0);assert.ok(a.ctx.started.length>=before+2);
 assert.ok(a.loopSources.has('wind')&&a.loopSources.has('surf'));
 a.setMusicEnabled(true);a.setEffectsEnabled(false);assert.equal(a.music.gain.value,.44);assert.equal(a.fx.gain.value,0);assert.equal(a.contact.gain.value,0);assert.equal(a.amb.gain.value,0);assert.equal(a.master.gain.value,.3);
 const silent=a.ctx.started.length;a.impact({kind:'punch',height:3,x:0,z:0},0);assert.equal(a.ctx.started.length,silent);
 a.setEffectsEnabled(true);assert.equal(a.amb.gain.value,.60);assert.equal(a.music.gain.value,.44);
}));
