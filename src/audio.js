// Original procedural soundscape. No external recordings or melodies.
import {recordedLayers,recordedStepSurface,chooseRecordedTake,loadRecordedAssets,RECORDED_LOOP_KEYS} from './recorded-audio.js';
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const EPS=.0001, MAX_FX=48, MAX_MUSIC=16;
const pitch=m=>440*Math.pow(2,(m-69)/12);
const tone=(frequency,end,duration,level,type='sine',delay=0,attack=.005)=>({type:'tone',frequency,end,duration,level,wave:type,delay,attack});
const noise=(frequency,duration,level,filter='bandpass',q=.8,delay=0,attack=.003,end=frequency)=>({type:'noise',frequency,end,duration,level,filter,q,delay,attack});
export const surfaceFor=(material,water=false)=>water||material<4?'water':material<6?'sand':material<9?'grass':material<15?'stone':'snow';
export function stereoPan(source,listener,cameraYaw=0){
 const x=(source?.x??0)-(listener?.x??0),z=(source?.z??0)-(listener?.z??0),d=Math.hypot(x,z);
 return d>.01?clamp((x*Math.cos(cameraYaw)-z*Math.sin(cameraYaw))/d,-.9,.9):0;
}
// Transient, weight/body, and debris/air tail are deliberately distinct.
export function impactRecipe(kind,height,material=6,water=false){
 const size=Math.max(1.8,Number(height)||1.8),mass=clamp(Math.log2(size/1.8)/5.6,0,1);
 const base=1-.60*mass,scale=.56+.44*mass, surface=surfaceFor(material,water);
 const step=[tone(112*base+26,35,.10+mass*.19,.16*scale),noise(650*base,.075+mass*.11,.12,'lowpass',.9)];
 if(surface==='water')step.push(noise(1800,.19+mass*.22,.19,'bandpass',.65,0,.014,400),noise(330,.30,.09,'lowpass',.7,.045,.025));
 else if(surface==='sand')step.push(noise(2300,.095+mass*.08,.115,'bandpass',1,0,.01,1100));
 else if(surface==='grass')step.push(noise(3100,.09,.09,'highpass',.6,.014,.025,1500));
 else if(surface==='snow')step.push(noise(3100,.13,.15,'bandpass',1.9,0,.007,1000));
 else step.push(noise(2400,.05,.16,'bandpass',1.7),tone(370*base,185,.085,.047,'triangle',.018));
 if(kind==='step')return step;
 const slam=[tone(106*base+28,25,.26+mass*.36,.35,'sine'),tone(69,31,.25+mass*.42,.16,'triangle',.02),noise(2100,.07,.22,'bandpass',1.4),noise(410,.34+mass*.23,.25,'lowpass',1,.018,.013,110),noise(1400,.27+mass*.3,.13,'bandpass',.7,.065,.028,440)];
 if(surface==='water')slam.push(noise(2200,.56,.19,'bandpass',.64,.05,.045,320));
 if(kind==='stomp'||kind==='fall'||kind==='landing'||kind==='rock'||kind==='collision')return slam;
 if(kind==='guard'||kind==='shield')return [tone(700,380,.18,.15,'triangle'),tone(kind==='shield'?1180:940,530,.22,.09,'sine',.015),noise(2300,.11,.16,'bandpass',1.5),tone(110,46,.15,.16)];
 if(kind==='heavy')return [tone(145*base+32,31,.28+mass*.14,.3),tone(230*base,78,.12,.13,'triangle'),noise(1250,.15,.25,'bandpass',1.1),noise(470,.25,.14,'lowpass',.7,.03)];
 if(kind==='punch')return [tone(184*base+20,60,.11+mass*.06,.21,'triangle'),noise(1350,.08,.22,'bandpass',1),noise(550,.14,.10,'lowpass',.7,.018)];
 if(kind==='whiff'||kind==='heavyWhiff'||kind==='dodge'||kind==='throw')return [noise(kind==='dodge'?2400:610,kind==='heavyWhiff'?.31:.21,.15,'bandpass',.8,0,.045,kind==='dodge'?350:1900),tone(135*base,52,.17,.045,'sine',.02,.03)];
 if(kind==='lift'||kind==='grab')return [noise(kind==='lift'?1300:380,.28,.18,'bandpass',.8,0,.015,260),tone(92,65,.24,.14,'triangle',.035,.03),noise(1800,.07,.10,'bandpass',1,.11)];
 if(kind==='jump')return [noise(1100,.18,.12,'bandpass',.8,0,.012,400),tone(105,62,.12,.09)];
 if(kind.startsWith('ultimate-warning-')){
  const form=kind.split('-').at(-1),root={crest:120,stone:72,ember:180,mist:145}[form]||105;
  return [tone(root,root*.7,.65,.22,'triangle',0,.09),tone(root*1.49,root*.91,.72,.10,'sine',.12,.1),noise(form==='mist'?1650:440,.75,.14,'bandpass',.8,.04,.18,root)];
 }
 if(kind.startsWith('ultimate-release-')){
  const form=kind.split('-').at(-1),color={crest:1500,stone:600,ember:2800,mist:1900}[form]||1400;
  return [...slam,noise(color,.64,.19,'bandpass',1,.045,.028,color*.35)];
 }
 if(kind==='omen')return [tone(105,55,.9,.18,'triangle',0,.09),tone(74,69,1.2,.10,'sine',.1,.2),noise(540,1.1,.12,'bandpass',1.4,.08,.22,120)];
 if(kind==='collect'||kind==='reward')return [tone(392,392,.20,.085,'sine'),tone(523.25,523.25,.28,.11,'sine',.09),tone(739.99,739.99,.4,.08,'triangle',.18)];
 return slam;
}
export class WorldAudio {
 constructor(){this.enabled=true;this.musicEnabled=true;this.effectsEnabled=true;this.ctx=null;this.master=null;this.fxVoices=[];this.musicVoices=[];this.observed=new Map();this.listener=null;this.lastTick=-1;this.nextPhrase=0;this.phrase=0;this.threat=0;this.paused=false;this.lastStep=new Map();this.activeWorld=false;this.takeBags=new Map();this.recordings=new Map();this.loopSources=new Map();this.decodeFailures=[];this.unlockFailures=0;this.resumePending=false;this.duckUntil=0;}
 start(){
  if(this.ctx){this.resume();return}
  const AudioContext=globalThis.AudioContext||globalThis.webkitAudioContext;if(!AudioContext)return;
  this.ctx=new AudioContext();const c=this.ctx;
  this.master=c.createGain();this.master.gain.value=0;this.fx=c.createGain();this.fx.gain.value=this.effectsEnabled?.86:0;
  this.music=c.createGain();this.music.gain.value=this.musicEnabled?.44:0;
  this.amb=c.createGain();this.amb.gain.value=this.effectsEnabled?.60:0;
  this.musicDuck=c.createGain();this.musicDuck.gain.value=1;this.ambDuck=c.createGain();this.ambDuck.gain.value=1;
  this.contact=c.createGain();this.contact.gain.value=this.effectsEnabled?.90:0;
  const contactLimit=c.createDynamicsCompressor();contactLimit.threshold.value=-8;contactLimit.knee.value=4;contactLimit.ratio.value=16;contactLimit.attack.value=.002;contactLimit.release.value=.09;this.contactLimit=contactLimit;
  const limiter=c.createDynamicsCompressor();limiter.threshold.value=-14;limiter.knee.value=8;limiter.ratio.value=12;limiter.attack.value=.003;limiter.release.value=.15;
  this.fx.connect(limiter);this.contact.connect(contactLimit);contactLimit.connect(limiter);this.music.connect(this.musicDuck);this.musicDuck.connect(limiter);this.amb.connect(this.ambDuck);this.ambDuck.connect(limiter);limiter.connect(this.master);
  const ceiling=c.createWaveShaper?.();if(ceiling){const curve=new Float32Array(1025);for(let i=0;i<curve.length;i++){const x=i/(curve.length-1)*2-1;curve[i]=.79*Math.tanh(x/.79)}ceiling.curve=curve;ceiling.oversample='2x';this.master.connect(ceiling);ceiling.connect(c.destination)}else this.master.connect(c.destination);this.limiter=limiter;
  this.makeAmbience();this.resume();this.activeWorld=true;this.setVolume();this.nextPhrase=c.currentTime+.20;
  // Real recordings only. If a local file cannot be decoded, keep quiet for
  // that cue rather than recreating the rejected synthetic effects.
  this.bankReady=loadRecordedAssets(c,{onKey:(key,i,data)=>{const bank=this.recordings.get(key)||[];bank[i]=data;this.recordings.set(key,bank);if(RECORDED_LOOP_KEYS.includes(key)&&i===0)this.startRecordedLoop(key,data)},onError:(key,error)=>{this.decodeFailures.push({key,error:String(error)})}});
 }
 resume(){if(!this.ctx||this.resumePending||this.ctx.state==='running')return;try{this.resumePending=true;const result=this.ctx.resume();if(result?.then)result.then(()=>{this.resumePending=false;if(this.ctx.state!=='running')this.unlockFailures++},()=>{this.resumePending=false;this.unlockFailures++});else this.resumePending=false;}catch{this.resumePending=false;this.unlockFailures++}}
 setVolume(){if(this.master)this.master.gain.setTargetAtTime(this.enabled&&this.activeWorld&&!this.paused?.3:0,this.ctx.currentTime,.10)}
 setEnabled(on){this.enabled=!!on;this.setVolume();if(this.enabled&&this.ctx)this.resume();}
 setMusicEnabled(on){this.musicEnabled=!!on;if(this.music)this.music.gain.setTargetAtTime(this.musicEnabled?.44:0,this.ctx.currentTime,.05)}
 setEffectsEnabled(on){this.effectsEnabled=!!on;if(!this.ctx)return;const t=this.ctx.currentTime;for(const [bus,value] of [[this.fx,.86],[this.contact,.90],[this.amb,.60]]){bus.gain.cancelScheduledValues?.(t);bus.gain.setValueAtTime(this.effectsEnabled?value:0,t);}}
 makeAmbience(){
  const c=this.ctx;this.wind=c.createGain();this.wind.gain.value=.10;this.wind.connect(this.amb);
  this.surf=c.createGain();this.surf.gain.value=.035;this.surf.connect(this.amb);
  // High elevation uses the real wind recording, not an invented noise bed.
  this.highWind=c.createGain();this.highWind.gain.value=0;
 }
 startRecordedLoop(key,buffer){
  if(this.loopSources.has(key))return;const c=this.ctx,src=c.createBufferSource();src.buffer=buffer;src.loop=true;
  src.connect(key==='music'?this.music:key==='surf'?this.surf:this.wind);src.start(c.currentTime);
  this.loopSources.set(key,src);
 }
 pickRecording(key){
  const bank=(this.recordings.get(key)||[]).filter(Boolean);if(!bank.length)return null;
  return bank[chooseRecordedTake(this.takeBags,key,bank.length)];
 }
 playSample(buffer,level,pan,time,bus,voices,max,rate=1,cutoff=0){
  const c=this.ctx;for(let i=voices.length-1;i>=0;i--)if(voices[i]<=c.currentTime)voices.splice(i,1);
  if(voices.length>=max||level<.001)return false;
  const src=c.createBufferSource(),g=c.createGain();src.buffer=buffer;g.gain.value=level;if(src.playbackRate)src.playbackRate.value=rate;
  let filter;if(cutoff){filter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.value=cutoff;filter.Q.value=.65;src.connect(filter);filter.connect(g)}else src.connect(g);
  const p=c.createStereoPanner?.();if(p){p.pan.value=pan;g.connect(p);p.connect(bus)}else g.connect(bus);
  src.onended=()=>{src.disconnect();filter?.disconnect();g.disconnect();p?.disconnect()};src.start(time);voices.push(time+buffer.duration/rate);return true;
 }
 duckContact(t){
  if(t<this.duckUntil)return;this.duckUntil=t+.17;
  for(const [node,level] of [[this.musicDuck,.50],[this.ambDuck,.75]]){
   const g=node.gain;g.cancelScheduledValues?.(t);g.setValueAtTime(Math.max(.001,g.value),t);g.setTargetAtTime(level,t+.03,.018);g.setTargetAtTime(1,t+.19,.15);
  }
 }
 impact(event,distance,water=false,material=6){
  if(!this.ctx||!this.enabled||!this.effectsEnabled||this.paused||!this.activeWorld||this.ctx.state==='suspended')return;
  const kind=event.kind||'landing',height=Math.max(1.8,Number(event.height)||1.8),d=Number.isFinite(distance)?Math.max(0,distance):Math.hypot((event.x??0)-(this.listener?.x??0),(event.z??0)-(this.listener?.z??0));
  if(d>height*10+55)return;
  const t=this.ctx.currentTime,actor=event.actor||event.attacker||'world';
  if(kind==='step'&&t-(this.lastStep.get(actor)??-10)<.07)return;
  if(kind==='step')this.lastStep.set(actor,t);
  const own=!this.listener||actor===this.listener.id||(actor==='world'&&d<2),hero=['stomp','fall','landing','rock','heavy','punch','shield','guard'].includes(kind)||kind.startsWith('ultimate-release-');
  const base=kind==='step'?.60:kind==='collision'?.46:kind==='whiff'||kind==='dodge'?.60:1;
  const level=base*(own?1:.60)/(1+d/(height*2.7+6)),pan=stereoPan(event,this.listener||event,this.cameraYaw);
  const surface=recordedStepSurface(material,water),layers=recordedLayers(kind,surface,height,event);
  let played=false;
  for(const {key,level:relative,rate} of layers){const buf=this.pickRecording(key);if(!buf)continue;
   const cutoff=clamp(5400*Math.exp(-d/90),620,5400);
   played=this.playSample(buf,relative*level*.94,pan,t,hero&&own?this.contact:this.fx,this.fxVoices,hero?MAX_FX:MAX_FX-8,rate*(.98+Math.random()*.04),cutoff)||played;
  }
  if(played&&hero&&own)this.duckContact(t);
 }
 cue(kind,actor){if(!actor)return;this.impact({...actor,actor:actor.id,kind},undefined,false,6)}
 observeActors(actors){
  const alive=new Set();
  for(const a of actors){if(!a?.id)continue;alive.add(a.id);
   const prev=this.observed.get(a.id);
   if(prev&&!a.dead&&a.active!==false){
    if(a.punching&&(a.punchSeq!==prev.punchSeq||!prev.punching))this.cue(a.punchKind==='heavy'?'heavyWhiff':'whiff',a);
    if(a.dodgeTime>0&&!prev.dodge)this.cue('dodge',a);
    if(!a.grounded&&prev.grounded&&a.vy>0)this.cue('jump',a);
   }
   this.observed.set(a.id,{punchSeq:a.punchSeq,punching:a.punching,dodge:a.dodgeTime>0,grounded:a.grounded});
  }
  for(const id of this.observed.keys())if(!alive.has(id)){this.observed.delete(id);this.lastStep.delete(id)}
 }
 update(listener,{cameraYaw=0,material=6,actors=[],paused=false,active=true}={}){
  if(!this.ctx)return;
  this.listener=listener;this.cameraYaw=cameraYaw;
  if(this.paused!==paused||this.activeWorld!==active){this.paused=paused;this.activeWorld=active;this.setVolume()}
  const t=this.ctx.currentTime;
  if(!active||paused||!this.enabled||!listener||this.ctx.state==='suspended'){this.nextPhrase=t+.12;this.observed.clear();return}
  this.observeActors(actors);if(t-this.lastTick<.10)return;this.lastTick=t;
  const surf=material<4?.24:material<6?.17:.035, high=material>=9?.09:.022;
  this.surf.gain.setTargetAtTime(surf,t,1.1);this.highWind.gain.setTargetAtTime(high,t,1.4);this.wind.gain.setTargetAtTime(material>=9?.19:.11,t,1.2);
  const enemy=actors.reduce((nearest,a)=>a.id!==listener.id&&!a.dead&&(a.npc||a.punching)?Math.min(nearest,Math.hypot(a.x-listener.x,a.z-listener.z)/Math.max(8,a.height,listener.height)):nearest,Infinity);
  const danger=clamp(1-enemy/5,0,1);
  if(danger>.57&&!this.threatWarned){this.threatWarned=true;this.cue('omen',listener)}
  else if(danger<.32)this.threatWarned=false;
  this.threat+= (danger-this.threat)*.32;
  // Music is the verified public-domain recorded loop; the separate music\n  // toggle controls its gain. Leave it silent if the file is unavailable.
 }
}
