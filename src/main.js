import {syncReaction} from './reactions.js';
import {cameraRelativeInput} from './movement.js';
import './style.css';
import './combat.css';
import './target-lock.css';
import './expedition.css';
import {mapPixels,SIZE,HALF,clamp,materialAt} from './terrain.js';
import {Engine} from './engine.js';
import {bodyMass,phaseOf} from './dynamics.js';
import {resolveMode} from './mode.js';
import {installAnatomy} from './character.js';
import {resizeActor} from './body.js';
import {controller} from './controller.js';
import {advanceSession,applyPlayerCommand,createSession,seatPlayer,snapshot} from './session.js';
import {EXPEDITION_SAVE,checkpointData,objectiveFor} from './expedition.js';
import {attachExpeditionHUD} from './expedition-hud.js';
import {addOfflineControl} from './offline.js';
import {TECHNIQUE_HEIGHT,THROW_HEIGHT} from './techniques.js';
import {nearbyRock,rockState} from './rocks.js';
import {defenseAvailable} from './defense.js';
import {ironjawAttack} from './combat.js';
import {lockEligible} from './group-combat.js';
import './titan-ui.css';
import sigilLogo from './assets/titan-sigil.png?inline';
import './landmarks.css';
import './island-journey.css';
import './mobile-controls.css';
import {radialStick,releaseOwnedPointers} from './mobile-input.js';
import {attachIslandJourneyHUD} from './island-journey-hud.js';
import {landmarkPrompt} from './landmarks.js';
import {TIDEWALK_SECONDS} from './tide-sigil.js';
import {ESSENCE_COST,essenceBalance} from './titan-essence.js';
import {SOLO_JOURNEY_SAVE,soloJourneyData,journeyBonuses,rewardName,islandLabel} from './solo-journey.js';
import './solo-progression.css';
import './world-polish.css';

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const mode=resolveMode(query),expedition=mode==='expedition',solo=true;
if(solo&&!expedition)$('app').classList.add('solo-sandbox');
let engine,world,actor,myId,joined=false,playing=false,paused=false,photo=false,connected=false,growthRate=1,growthMode='grow',lastHUD=0,lastFrame=0,playerStates=[],enemyStates=[];
let localSession,localPlayer,expeditionHUD,islandJourneyHUD;
let milestoneTimer,lastPhase='HUMAN';
const keys=new Set(),touch={forward:0,right:0},oneShot={jump:0,stomp:0,punch:0,block:0,dodge:0,run:0};
const cameraPointers=new Map(),combatPointers=new Map(),releaseTimers=new Map(),pointerOwners=new Map();let joyId=null;
function ownPointer(element,id){pointerOwners.set(id,element);try{element.setPointerCapture(id);}catch{}}
function releasePointer(id){pointerOwners.delete(id);}
let rockInRange=false;
const fightCue=$('fight-cue');
const sigilButton=$('sigil-action');$('sigil-icon').src=sigilLogo;
function useTideSigil(){if(solo&&localSession&&playing&&!paused&&!actor?.dead&&localPlayer?.sigilCharge===1&&!(actor.tidewalkTime>0))send({type:'sigil'});}
sigilButton.addEventListener('click',useTideSigil);
const landmarkButton=document.createElement('button');landmarkButton.id='landmark-action';landmarkButton.hidden=true;landmarkButton.type='button';$('hud').append(landmarkButton);
function useLandmark(){if(solo&&playing&&!paused&&!photo&&!actor?.dead&&landmarkPrompt(localSession,localPlayer)?.enabled)send({type:'landmark'});}
landmarkButton.addEventListener('click',useLandmark);
const lookoutButton=document.createElement('button');lookoutButton.hidden=true;lookoutButton.textContent='Return to Windward Observatory';document.querySelector('.pause-links').append(lookoutButton);lookoutButton.addEventListener('click',()=>{send({type:'return-lookout'});togglePause(false);});
const FIGHT_CUES={
  heavy:'Ironjaw winds up · Dodge sideways',
  stomp:'Ironjaw raises a foot · Jump or dodge',
  grab:'Ironjaw reaches · Back away',
  recovering:'Ironjaw recovering · Strike now',
  counter:'Counter ready · Press Punch'
};
const playerName=sessionStorage.getItem('colossus:name')||`Wanderer ${Math.floor(100+Math.random()*900)}`;
const forestButton=document.createElement('button');forestButton.id='visit-forest';forestButton.textContent='Visit a forest ↗';document.querySelector('.pause-links').prepend(forestButton);
const defenseButton=document.createElement('button');defenseButton.id='watchpost-defense';defenseButton.hidden=true;
document.querySelector('.pause-links').prepend(defenseButton);
defenseButton.addEventListener('click',()=>{
  if(!expedition||!localSession||!defenseAvailable(localSession)||actor?.height<4)return;
  send({type:'defend'});
  togglePause(false);
});
const options=document.createElement('div');options.className='join-options';
const nameInput=document.createElement('input');nameInput.value=playerName;nameInput.maxLength=18;nameInput.setAttribute('aria-label','Your explorer name');nameInput.placeholder='Your explorer name';
options.append(nameInput);
document.querySelector('.intro-main').append(options);
const progressNote=document.createElement('div');progressNote.className='progress-note';progressNote.textContent=expedition?'Progress is saved on this device.':'Explore, defeat island guardians and earn lasting upgrades. Progress saves on this device.';document.querySelector('.intro-main').append(progressNote);
document.querySelector('.edition').textContent='SINGLE PLAYER';
const modeLinks=document.createElement('div');modeLinks.className='mode-links';
const secondaryModes=document.createElement('details');secondaryModes.className='secondary-modes';
const modeSummary=document.createElement('summary');modeSummary.textContent='Other modes';secondaryModes.append(modeSummary);
for(const [value,label] of [['expedition','Solo Expedition'],['solo','Solo Journey']]){
  if(mode===value)continue;
  const button=document.createElement('button');button.type='button';button.textContent=label;
  button.addEventListener('click',()=>{
    sessionStorage.setItem('colossus:name',nameInput.value);
    const next=new URL(location.href);next.searchParams.set('mode',value);location.href=next.href;
  });
  secondaryModes.append(button);
}
if(solo)modeLinks.append(secondaryModes);
if(solo)addOfflineControl(modeLinks);
document.querySelector('.intro-main').append(modeLinks);
const deviceStatus=document.createElement('div');deviceStatus.className='device-status';deviceStatus.innerHTML='<span class="dot"></span><span>SOLO · ON DEVICE</span>';
document.querySelector('.header-actions').prepend(deviceStatus);
let journeySaveOK=true,journeyPanel,journeySummary,journeyRoutes,journeyTravel,journeyReset,essencePanel,essenceCount,essenceSpend,journeyPanelSignature='';
if(solo&&!expedition){
  $('restart').textContent='Return home ↗';
  journeyPanel=document.createElement('details');journeyPanel.id='guardian-rewards';journeyPanel.innerHTML='<summary>Guardian rewards &amp; waystones</summary><p id="guardian-reward-summary"></p><label for="guardian-waystones">Secured island waystones</label><div class="waystone-row"><select id="guardian-waystones" aria-label="Secured island waystones"></select><button id="guardian-travel" type="button">Travel ↗</button></div><p class="guardian-save-note">Unlock a waystone by defeating its guardian. Travel does not restore health or shield.</p><button type="button" id="guardian-reset">Reset saved solo journey…</button>';
  document.querySelector('.pause-inner').insertBefore(journeyPanel,document.querySelector('.pause-links'));
  essencePanel=document.createElement('section');essencePanel.id='essence-rewards';essencePanel.innerHTML='<h3>TITAN ESSENCE</h3><p id="essence-balance"></p><p>Each unique regular Titan defeated earns one Essence. Spend 3 for up to 20% vitality and 30% shield recovery.</p><button id="essence-spend" type="button">Restore · 3 Essence</button>';
  document.querySelector('.pause-inner').insertBefore(essencePanel,journeyPanel);
  essenceCount=$('essence-balance');essenceSpend=$('essence-spend');essenceSpend.addEventListener('click',()=>{if(!essenceSpend.disabled){send({type:'essence-spend'});refreshJourneyPanel();}});
  journeySummary=$('guardian-reward-summary');journeyRoutes=$('guardian-waystones');journeyTravel=$('guardian-travel');journeyReset=$('guardian-reset');
  journeyTravel.addEventListener('click',()=>{if(!localSession?.journey.earned.has(Number(journeyRoutes.value)))return;send({type:'waystone',island:Number(journeyRoutes.value)});togglePause(false);});
  journeyReset.addEventListener('click',()=>{if(!confirm('Reset this saved solo journey? All defeated Titans, Essence, guardian upgrades and unlocked waystones will be lost. Audio and controller preferences will stay unchanged.'))return;send({type:'reset-journey',confirmed:true});togglePause(false);});
}
function refreshJourneyPanel(){
  if(!journeyPanel||!localSession?.journey)return;
  const j=localSession.journey,n=j.earned.size;
  const balance=essenceBalance(j),a=localPlayer?.actor;
  essenceCount.textContent=balance+' available · '+j.essenceClaimed.size+' earned';
  essenceSpend.disabled=balance<ESSENCE_COST||!a?.active||a.dead||(a.health>=a.maxHealth-.01&&a.shield>=a.maxShield-.01);
  essenceSpend.textContent=balance<ESSENCE_COST?'Need 3 Essence':essenceSpend.disabled?'Vitality & shield full':'Restore · 3 Essence';
  const key=JSON.stringify([n,[...j.earned],journeySaveOK]);
  if(key===journeyPanelSignature)return;journeyPanelSignature=key;
  const b=journeyBonuses(n);journeySummary.textContent=n?('Titan Aegis +'+Math.round(b.shield*100)+'% shield'+(b.stamina?' · Windstride +25% stamina recovery':'')+(b.tide?' · Tideheart +6 s Tidewalk':'')+(journeySaveOK?' · Saved locally':' · Save unavailable')):'No guardians defeated yet. First victory earns Titan Aegis: +25% maximum shield.';
  if(n<localSession.islandPacks.islands.size)journeySummary.textContent+=' Next: '+rewardName(n+1)+'.';
  const selected=journeyRoutes.value;journeyRoutes.replaceChildren();
  if(!n){const o=document.createElement('option');o.textContent='Defeat your first guardian';o.value='';journeyRoutes.append(o);}
  for(const id of j.earned){const o=document.createElement('option');o.value=id;o.textContent=islandLabel(localSession,id);journeyRoutes.append(o);}
  if([...journeyRoutes.options].some(o=>o.value===selected))journeyRoutes.value=selected;
  journeyRoutes.disabled=journeyTravel.disabled=!n;
}

if(expedition){
  $('app').classList.add('expedition-mode');
  $('height-slider').closest('.setting').hidden=true;
  $('restart').textContent='Return to checkpoint';
  $('respawn').textContent='Rise again · return to checkpoint';
  document.querySelector('.pause-note').textContent='Complete objectives to increase your growth limit. You can hold your size or shrink at any time.';
}

function notice(message,kind='WORLD'){const item=document.createElement('div'),tag=document.createElement('span');tag.textContent=kind;item.dataset.kind=kind.toLowerCase().replaceAll(' ','-');item.append(tag,document.createTextNode(message));const feed=$('impact-feed');feed.append(item);if(solo&&!expedition)while(feed.children.length>3)feed.firstElementChild.remove();setTimeout(()=>item.remove(),5200);}
function massText(h){const m=bodyMass(h);return m<1000?`${Math.round(m)} kg`:m<1e6?`${(m/1000).toFixed(m<10000?1:0)} t`:`${(m/1e6).toFixed(2)} kt`;}
function showMilestone(h){const phase=phaseOf(h);if(phase===lastPhase)return;lastPhase=phase;const content={AWAKENING:['THE FIRST CHANGE','The forest no longer feels quite so tall.'],TITAN:['THE GROUND KNOWS YOUR NAME','Your footsteps are becoming part of the landscape.'],TOWERING:['ABOVE THE TREELINE','What once surrounded you now lies beneath you.'],COLOSSAL:['A FORCE OF NATURE','The same world. An entirely different perspective.'],HUMAN:['BACK TO THE BEGINNING','Every giant starts with a single small step.']};const [title,copy]=content[phase];$('milestone-title').textContent=title;$('milestone-copy').textContent=copy;$('milestone').classList.add('visible');clearTimeout(milestoneTimer);milestoneTimer=setTimeout(()=>$('milestone').classList.remove('visible'),3100);}
function setStats(stats){if(!stats)return;$('footprints').textContent=stats.footprints;$('fallen').textContent=stats.fallen;$('broken').textContent=stats.broken;}
function send(message){if(localSession)applyPlayerCommand(localSession,localPlayer,message,receive);}
function sizeRate(){return paused||!playing?0:growthMode==='shrink'?-1:growthMode==='hold'?0:growthRate;}
function sendSize(){send({type:'settings',active:playing,mode:paused||!playing?'hold':growthMode,rate:Math.max(0,sizeRate())});}
function setSizeMode(mode){growthMode=mode;for(const [id,value] of [['size-grow','grow'],['size-hold','hold'],['size-shrink','shrink']])$(id).setAttribute('aria-pressed',String(mode===value));sendSize();}
for(const [id,mode] of [['size-grow','grow'],['size-hold','hold'],['size-shrink','shrink']])$(id).addEventListener('click',()=>setSizeMode(mode));
function clearNativeInput(){keys.clear();touch.forward=touch.right=0;for(const key in oneShot)oneShot[key]=0;cameraPointers.clear();combatPointers.clear();for(const timer of releaseTimers.values())clearTimeout(timer);releaseTimers.clear();joyId=null;releaseOwnedPointers(pointerOwners);if($('stick'))$('stick').style.transform='';document.querySelectorAll('.touch-pressed').forEach(el=>el.classList.remove('touch-pressed'));}
function clearInput(){clearNativeInput();controller.releaseGameplay();}
function receive(msg){
    if(msg.type==='welcome'){
      myId=msg.id;joined=true;connected=true;
      engine.loadRockViews(msg.rocks||[]);
      enemyStates=msg.enemies||[];engine.setActors([...msg.players,...enemyStates],myId);playerStates=msg.players;actor={...msg.players.find(p=>p.id===myId)};setStats(msg.stats);$('begin').disabled=false;
      const saved=expedition&&(localSession.expedition.stage>0||localSession.expedition.heartstone);const journeySaved=!!(localSession?.journey?.packs.size||localSession?.journey?.essenceClaimed.size);
      $('begin').querySelector('span').textContent=expedition?(saved?'Resume Expedition':'Begin Expedition'):(journeySaved?'Resume Journey':'Begin Journey');
      if(playing)engine.enter(actor);sendSize();return;
    }
    if(msg.type==='snapshot'){
      playerStates=msg.players;enemyStates=msg.enemies||[];engine.setActors([...msg.players,...enemyStates],myId);setStats(msg.stats);
    }
    if(msg.type==='impact'){engine.impact(msg.event);setStats(msg.stats);if(msg.event.broken?.some(id=>id[0]==='b'))notice(`${msg.event.broken.filter(id=>id[0]==='b').length} structures gave way.`,'IMPACT');}
    if(msg.type==='rock'){
      engine.applyRockView(msg);
      if(msg.action==='hold'||msg.action==='throw'){const owner=[...playerStates,...enemyStates].find(a=>a.id===msg.owner)||(msg.owner===myId?actor:null);if(owner)engine.audio.cue(msg.action==='hold'?'lift':'throw',owner);}
      if(msg.owner===myId&&msg.action==='hold'){notice('Turn or walk to aim, then throw.','ROCK LIFTED');controller.vibrate(.20,100);}
      if(msg.owner===myId&&msg.action==='throw'){controller.vibrate(.48,170);}
    }
    if(msg.type==='defense'){
      if(msg.status==='active')notice('Protect the ward. Lift the basalt at your feet or intercept the raider.','WATCHPOST');
      if(msg.status==='reinforcements')notice('A second raider is closing in.','WATCHPOST');
      if(msg.status==='failed')notice(`${msg.reason} Retry in the pause menu.`,'WATCHPOST');
    }
    if(msg.type==='combat'){
      engine.combatImpact(msg);
      if(msg.target===myId&&actor){actor.health=msg.health;actor.maxHealth=msg.maxHealth;actor.shield=msg.shield;actor.maxShield=msg.maxShield;actor.shieldDelay=msg.shieldDelay;actor.lastHit=2;syncReaction(actor,{hitReaction:msg.hitReaction,hitReactionTime:msg.hitReactionTime});hud();}
      if(msg.attacker===myId&&actor&&msg.strikeReaction)actor.strikeReaction={...msg.strikeReaction};
      if(msg.attacker===myId||msg.target===myId){
        const hit=msg.blocked?'Guard absorbed the impact':msg.attack==='counter'?'Counter landed':msg.attack==='landing'?'Landing impact':msg.attacker===myId?'Hit':'Struck';
        notice(`${hit} · ${Math.round(msg.healthDamage??msg.damage)} vitality${msg.shieldDamage>0?' · '+Math.round(msg.shieldDamage)+' shield':''}`,msg.blocked?'BLOCK':msg.attack==='landing'?'GROUND SLAM':msg.attack==='counter'?'COUNTER':'COMBAT');
      }
      if(msg.defeated){const target=[...playerStates,...enemyStates].find(a=>a.id===msg.target);notice(`${target?.name||'A giant'} has fallen.`,'DEFEATED');}
    }
    if(msg.type==='impact'&&msg.event.actor===myId&&['stomp','landing','fall'].includes(msg.event.kind))controller.vibrate(msg.event.kind==='fall' ? .75 : .35,msg.event.kind==='fall'?350:110);
    if(msg.type==='combat'&&(msg.attacker===myId||msg.target===myId))controller.vibrate(msg.defeated ? .8 : msg.target===myId ? .55 : .25,msg.defeated?350:msg.target===myId?150:85);
    if(msg.type==='grapple'&&msg.action==='hold'){const holder=[...playerStates,...enemyStates].find(a=>a.id===msg.attacker)||(msg.attacker===myId?actor:null);if(holder)engine.audio.cue('grab',holder);}
    if(msg.type==='titanUltimate'&&(msg.action==='warning'||msg.action==='release'))engine.audio.impact({...msg,kind:'ultimate-'+msg.action+'-'+msg.form},undefined);
    if(msg.type==='grapple'&&(msg.attacker===myId||msg.target===myId)){
      if(msg.action==='escape')notice('The grip broke.','GRAPPLE');
      else if(msg.attacker===myId)notice(actor.height>=THROW_HEIGHT?'Press Punch to throw.':'Press Punch to shove.','GRAPPLE');
      else notice('Dodge to break free if it is ready.','GRABBED');
    }
    if(msg.type==='islandEncounter'){notice(msg.message,'ISLAND TITANS');if(msg.action==='cleared'&&actor)engine.audio.cue('reward',actor);}
    if(msg.type==='titanUltimate'){
      if(msg.action==='warning')notice(msg.name+' · Get clear!','TITAN ULTIMATE');
      engine.titanUltimate?.(msg);
    }
    if(msg.type==='undying'){
      notice(msg.message,msg.action==='hint'?'ISLAND RUMOR':msg.action==='omen'?'UNDYING OMEN':msg.action==='defeated'?'UNDYING FALLEN':'UNDYING TITAN');
      if(msg.action==='omen'&&actor){engine.undyingOmen?.(actor,msg.name);engine.audio.cue('omen',actor);}
    }
    if(msg.type==='essence'){if(msg.action==='spent'&&actor&&msg.actor===myId){actor.health=msg.health;actor.shield=msg.shield;}notice(msg.message,msg.action==='earned'?'ESSENCE EARNED':'ESSENCE RESTORE');engine.audio.cue('reward',actor);refreshJourneyPanel();}
    if(msg.type==='journeyReward'){notice(msg.message,'GUARDIAN REWARD');engine.audio.cue('reward',actor);refreshJourneyPanel();}
    if(msg.type==='journeySave'&&solo&&!expedition){try{localStorage.setItem(SOLO_JOURNEY_SAVE,JSON.stringify(msg.data));journeySaveOK=true;}catch{journeySaveOK=false;notice('Journey progress could not be saved on this device.','SAVE UNAVAILABLE');}refreshJourneyPanel();}
    if(msg.type==='landmark'){notice(msg.message,'LANDMARK');if(msg.action==='signal'||msg.action==='healed')engine.audio.cue('reward',actor);}
    if(msg.type==='notice')notice(msg.message,'EXPLORER');
    if(solo&&msg.type==='sigil'){if(msg.action==='collected'||msg.action==='activated')engine.audio.cue('collect',actor);if(msg.action==='collected')notice('Tide Sigil found · Press V or tap Tidewalk.','TIDE SIGIL');else if(msg.action==='activated')notice(`Ride the water for ${msg.duration||TIDEWALK_SECONDS} seconds!`,'TIDEWALK');}
    if(msg.type==='travelled'){actor={...msg.actor};engine.cameraReady=false;engine.cameraYaw=actor.yaw-Math.PI;clearInput();$('defeat').hidden=true;setSizeMode(actor.growthMode||growthMode);}
    if(solo&&expedition&&(msg.type==='checkpoint'||msg.type==='discovery')){
      let saved=true;
      try{localStorage.setItem(EXPEDITION_SAVE,JSON.stringify(checkpointData(localSession.expedition)));}catch{saved=false;}
      const reward=msg.type==='checkpoint'?`${msg.height.toFixed(1)} m unlocked`:msg.item==='watchpost'?'Watchpost defended · Carry 30% larger rocks':'Heartstone found · +15% maximum vitality';
      notice(`${reward}${saved?' · Checkpoint saved':''}`,saved?'REWARD':'REWARD · SAVE UNAVAILABLE');
      if(msg.type==='checkpoint'&&msg.stage===2&&defenseAvailable(localSession))notice('Defend the watchpost from the pause menu.','NEW CHALLENGE');
    }
}
function localSnapshot(){
  const state=snapshot(localSession);
  state.enemies=state.enemies.filter(rival=>!expedition||rival.unlockStage<=localSession.expedition.stage).map(rival=>({...rival}));
  return state;
}
function startSolo(){
  let checkpoint,journeySave;
  if(!expedition)try{journeySave=JSON.parse(localStorage.getItem(SOLO_JOURNEY_SAVE));}catch{journeySaveOK=false;}
  if(expedition){
    try{checkpoint=JSON.parse(localStorage.getItem(EXPEDITION_SAVE));}catch{}
    expeditionHUD=attachExpeditionHUD(engine);
  }
  localSession=createSession(world,{expedition,checkpoint,sigils:true,undying:!expedition,islandPacks:!expedition,landmarks:!expedition,journey:!expedition,journeySave});
  if(localSession.islandPacks)islandJourneyHUD=attachIslandJourneyHUD();
  if(localSession.landmarks)engine.setLandmarks(localSession.landmarks);
  engine.setTideSigils(localSession.sigils,sigilLogo);
  localPlayer=seatPlayer(localSession,'local',nameInput.value);refreshJourneyPanel();
  receive({...localSnapshot(),type:'welcome',id:'local',rocks:rockState(localSession)});
}
function begin(){if(!joined||!actor)return;playing=true;paused=false;sessionStorage.setItem('colossus:name',nameInput.value);send({type:'rename',name:nameInput.value});$('intro').hidden=true;$('hud').hidden=false;engine.enter(actor);engine.audio.start();sendSize();clearInput();if(!expedition)notice('Land heavy jumps near Titans to damage them. Each regular defeat earns Essence; spend 3 in Pause. Defeat the island guardian for Titan Aegis.','EXPLORE');if(localSession?.landmarks?.length)notice('Gold squares mark the Lantern Refuge and remote Observatory. Approach and press J or tap to interact.','LANDMARKS');}
$('begin').disabled=true;$('begin').querySelector('span').textContent='Connecting to the world…';$('begin').addEventListener('click',begin);
function togglePause(force){if(!playing||actor?.dead)return;refreshJourneyPanel();paused=force??!paused;$('pause').hidden=!paused;engine.paused=paused;clearInput();$('stick').style.transform='';send({type:'input'});sendSize();if(actor){$('height-slider').value=actor.height;$('slider-height').textContent=`${actor.height.toFixed(1)} m`;}}
$('pause-toggle').addEventListener('click',()=>togglePause());$('resume').addEventListener('click',()=>togglePause(false));
$('growth-rate').addEventListener('change',e=>{growthRate=Number(e.target.value);setSizeMode(growthRate===0?'hold':'grow');});
$('height-slider').addEventListener('input',e=>{const height=Number(e.target.value);$('slider-height').textContent=`${height.toFixed(1)} m`;setSizeMode('hold');send({type:'settings',height,rate:0});if(actor)resizeActor(actor,height);});
$('respawn').addEventListener('click',()=>{clearInput();growthRate=1;setSizeMode('grow');send({type:'respawn'});});
$('quality').addEventListener('change',e=>engine.setQuality(e.target.value));$('shake').addEventListener('change',e=>engine.shakeEnabled=e.target.checked);
for(const [id,place] of [['visit-village','village'],['visit-coast','coast'],['visit-forest','forest'],['restart',solo&&!expedition?'home':'restart']])$(id).addEventListener('click',()=>{send({type:'travel',place});togglePause(false);});
$('back-title').addEventListener('click',()=>{playing=false;paused=false;photo=false;$('pause').hidden=true;$('hud').hidden=true;$('intro').hidden=false;engine.intro=true;engine.demoModel.root.visible=true;engine.cameraReady=false;engine.paused=false;clearInput();sendSize();send({type:'input',forward:0,right:0});});
function audioPrefs(){try{return JSON.parse(localStorage.getItem('colossus:audioPrefs')||'{}')||{};}catch{return {};}}
function saveAudioPrefs(){try{localStorage.setItem('colossus:audioPrefs',JSON.stringify({music:engine.audio.musicEnabled,effects:engine.audio.effectsEnabled}));}catch{}}
function syncAudioControls(){
 const music=engine.audio.musicEnabled,effects=engine.audio.effectsEnabled;
 const hud=$('sound-toggle');hud.textContent=music?'♫':'♫×';hud.setAttribute('aria-label',music?'Mute music':'Enable music');hud.setAttribute('aria-pressed',String(music));hud.title=music?'Music on · mute music only':'Music off · enable music';
 $('intro-sound').textContent=music?'MUSIC ON  ♫':'MUSIC OFF  ♫×';
 const m=$('pause-music'), f=$('pause-sound');
 if(m){m.textContent=music?'Music on · mute':'Music off · enable';m.setAttribute('aria-pressed',String(music));}
 if(f){f.textContent=effects?'Sound effects on · mute':'Sound effects off · enable';f.setAttribute('aria-pressed',String(effects));}
}
function loadAudioPrefs(){const pref=audioPrefs();engine.audio.setMusicEnabled(pref.music!==false);engine.audio.setEffectsEnabled(pref.effects!==false);syncAudioControls();}
function toggleMusic(){if(!engine)return;engine.audio.setMusicEnabled(!engine.audio.musicEnabled);syncAudioControls();saveAudioPrefs();}
function toggleEffects(){if(!engine)return;engine.audio.setEffectsEnabled(!engine.audio.effectsEnabled);syncAudioControls();saveAudioPrefs();}
$('sound-toggle').addEventListener('click',toggleMusic);$('intro-sound').addEventListener('click',toggleMusic);
function togglePhoto(){if(!playing)return;photo=!photo;if(photo&&controller.mode==='touch'){clearInput();send({type:'input'});}$('hud').hidden=photo;$('vignette').hidden=photo;$('photo-note').hidden=!photo;if(matchMedia('(pointer:coarse)').matches){$('photo-note').textContent='Tap here to restore the controls.';$('photo-note').style.animation='none';$('photo-note').style.pointerEvents='auto';}controller.renderHints(true);}
$('photo-note').addEventListener('click',togglePhoto);
$('photo-toggle').addEventListener('click',togglePhoto);
function targetCommand(action,id){
  if(!playing||paused||photo||actor?.dead||expedition)return;
  send({type:'target-lock',action,id});
}
for(const [id,action] of [['target-lock','toggle'],['target-next','next']]){
  const button=$(id);let lastTouch=-Infinity;
  // Touch pointerdown works even with another thumb captured on the joystick.
  button.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'&&!button.disabled){e.preventDefault();lastTouch=performance.now();targetCommand(action);}});
  button.addEventListener('click',e=>{if(performance.now()-lastTouch<500&&(e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents||e.detail>0))return;targetCommand(action);});
}
const typing=e=>/INPUT|SELECT|TEXTAREA/.test(e.target.tagName);
window.addEventListener('keydown',e=>{if(e.code==='Escape'){e.preventDefault();if(!e.repeat)togglePause();return;}if(typing(e))return;if(e.code==='KeyH'&&!e.repeat){togglePhoto();return;}if(!playing||paused||actor?.dead)return;if(['KeyL','KeyK'].includes(e.code)&&solo&&!expedition){e.preventDefault();if(!e.repeat)targetCommand(e.code==='KeyL'?'toggle':'next');return;}if(e.code==='KeyX'){e.preventDefault();if(!e.repeat){engine.cameraYaw=actor.yaw-Math.PI;engine.pitch=.28;engine.zoom=1;}return;}if(e.code==='KeyJ'&&solo){e.preventDefault();if(!e.repeat)useLandmark();return;}if(e.code==='KeyV'&&solo){e.preventDefault();if(!e.repeat)useTideSigil();return;}if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(!e.repeat&&['KeyG','KeyR','KeyT'].includes(e.code))setSizeMode(e.code==='KeyG'?'grow':e.code==='KeyR'?'hold':'shrink');keys.add(e.code);if(!e.repeat)send({type:'input',...getInput()});});
window.addEventListener('keyup',e=>{keys.delete(e.code);if(playing)send({type:'input',...getInput()});});window.addEventListener('blur',()=>{clearInput();send({type:'input',forward:0,right:0});});document.addEventListener('visibilitychange',()=>{if(document.hidden){clearInput();send({type:'input',forward:0,right:0});}else if(engine?.audio?.enabled)engine.audio.resume()});
const orientation=matchMedia('(orientation: portrait)');const rotateInput=()=>{if(controller.mode==='touch'&&(pointerOwners.size||releaseTimers.size)){clearInput();send({type:'input'});}};orientation.addEventListener?.('change',rotateInput);
for(const event of ['pointerdown','keydown'])window.addEventListener(event,()=>{if(engine?.audio?.enabled&&engine.audio.ctx)engine.audio.resume()},{passive:true});
// Separate camera, joystick, and action pointers so two thumbs never steal each other's input.
const worldCanvas=$('world'),distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
worldCanvas.addEventListener('pointerdown',e=>{if(!playing||paused||actor?.dead||cameraPointers.size>=2)return;cameraPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});ownPointer(worldCanvas,e.pointerId);});
worldCanvas.addEventListener('pointermove',e=>{
  const previous=cameraPointers.get(e.pointerId);if(!previous||!playing||paused)return;
  const next={x:e.clientX,y:e.clientY};
  if(cameraPointers.size===2){
    const other=[...cameraPointers.entries()].find(([id])=>id!==e.pointerId)?.[1];
    if(other){const before=distance(previous,other),after=distance(next,other);if(before>8&&after>8)engine.zoom=clamp(engine.zoom*before/after,.65,3.5);}
  }else{engine.cameraYaw-=(next.x-previous.x)*.004;engine.pitch=clamp(engine.pitch+(next.y-previous.y)*.004,-.12,1.2);}
  cameraPointers.set(e.pointerId,next);
});
for(const name of ['pointerup','pointercancel','lostpointercapture'])worldCanvas.addEventListener(name,e=>{cameraPointers.delete(e.pointerId);releasePointer(e.pointerId);});
worldCanvas.addEventListener('contextmenu',e=>e.preventDefault());
worldCanvas.addEventListener('wheel',e=>{if(!playing||paused)return;e.preventDefault();engine.zoom=clamp(engine.zoom*Math.exp(e.deltaY*.001),.65,3.5);},{passive:false});
function moveJoystick(e){
  const rect=$('joystick').getBoundingClientRect(),x=e.clientX-rect.left-rect.width/2,y=e.clientY-rect.top-rect.height/2;
  const v=radialStick(x,y,rect.width*.35);touch.right=v.right;touch.forward=v.forward;$('stick').style.transform=`translate(${v.thumbX}px,${v.thumbY}px)`;
}
$('joystick').addEventListener('pointerdown',e=>{if(!playing||paused||actor?.dead||joyId!==null)return;e.preventDefault();joyId=e.pointerId;ownPointer($('joystick'),e.pointerId);$('joystick').classList.add('touch-pressed');moveJoystick(e);});
$('joystick').addEventListener('pointermove',e=>{if(e.pointerId===joyId)moveJoystick(e);});
for(const name of ['pointerup','pointercancel','lostpointercapture'])$('joystick').addEventListener(name,e=>{if(e.pointerId!==joyId)return;joyId=null;releasePointer(e.pointerId);touch.forward=touch.right=0;$('stick').style.transform='';$('joystick').classList.remove('touch-pressed');send({type:'input',...getInput()});});
for(const [id,key] of [['touch-jump','jump'],['touch-stomp','stomp'],['touch-punch','punch'],['touch-block','block'],['touch-dodge','dodge'],['touch-run','run'],['combat-punch','punch'],['combat-block','block'],['combat-dodge','dodge']]){
 const el=$(id);
 el.addEventListener('pointerdown',e=>{if(!playing||actor?.dead||paused||combatPointers.has(key))return;e.preventDefault();combatPointers.set(key,e.pointerId);if(releaseTimers.has(key)){clearTimeout(releaseTimers.get(key));releaseTimers.delete(key);oneShot[key]=0;send({type:'input',...getInput()});}ownPointer(el,e.pointerId);el.classList.add('touch-pressed');oneShot[key]=1;send({type:'input',...getInput()});});
 const release=e=>{if(combatPointers.get(key)!==e.pointerId)return;combatPointers.delete(key);releasePointer(e.pointerId);el.classList.remove('touch-pressed');const finish=()=>{releaseTimers.delete(key);if(combatPointers.has(key))return;oneShot[key]=0;send({type:'input',...getInput()});};if(key==='block'||key==='run'||e.type!=='pointerup')finish();else releaseTimers.set(key,setTimeout(finish,130));};
 for(const name of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(name,release);el.addEventListener('contextmenu',e=>e.preventDefault());
}
$('rock-action').addEventListener('click',()=>{
  if(!playing||paused||actor?.dead)return;
  const input=getInput();
  send({type:'input',...input,rock:true});
  send({type:'input',...input,rock:false});
});
function getInput(){
  if(paused||!playing||!connected||actor?.dead)return {};
  // Orbit control is the steering heading. Position/target easing belongs
  // to the camera only; never use their lagging translation as movement input.
  const yaw=engine.cameraYaw;
  const pad=controller.getInput();if(pad)return cameraRelativeInput(pad,yaw);
  return cameraRelativeInput({forward:(keys.has('KeyW')||keys.has('ArrowUp')?1:0)-(keys.has('KeyS')||keys.has('ArrowDown')?1:0)+touch.forward,right:(keys.has('KeyD')||keys.has('ArrowRight')?1:0)-(keys.has('KeyA')||keys.has('ArrowLeft')?1:0)+touch.right,run:keys.has('ShiftLeft')||keys.has('ShiftRight')||!!oneShot.run,jump:keys.has('Space')||!!oneShot.jump,stomp:keys.has('KeyE')||!!oneShot.stomp,grow:keys.has('KeyG'),shrink:keys.has('KeyT'),punch:keys.has('KeyF')||!!oneShot.punch,block:keys.has('KeyB')||!!oneShot.block,dodge:keys.has('KeyQ')||!!oneShot.dodge,rock:keys.has('KeyC')},yaw);
}
const pauseActions=document.createElement('div');pauseActions.className='pause-links controller-pause-actions';
for(const [id,text,action] of [['pause-sound','Sound effects on · mute',toggleEffects],['pause-music','Music on · mute',toggleMusic]]){
  const button=document.createElement('button');button.id=id;button.textContent=text;button.addEventListener('click',action);pauseActions.append(button);
}
$('pause').querySelector('.pause-inner').insertBefore(pauseActions,$('controller-settings'));
$('height-slider').dataset.controllerStep='1';
let gameplayInputMode=controller.mode;
controller.attachGame({
  isPlaying:()=>playing,isPaused:()=>paused,isDead:()=>!!actor?.dead,isPhoto:()=>photo,
  canRock:()=>!!actor?.rockId||rockInRange,
  targetLock:solo&&!expedition?targetCommand:null,
  pause:togglePause,size:setSizeMode,photo:togglePhoto,
  centerCamera:()=>{engine.cameraYaw=actor.yaw-Math.PI;engine.pitch=.28;engine.zoom=1;},
  look:(x,y,dt,sensitivity)=>{engine.cameraYaw-=x*dt*2.8*sensitivity;engine.pitch=clamp(engine.pitch+y*dt*2.2*sensitivity,-.12,1.2);},
  zoom:(direction,dt)=>{engine.zoom=clamp(engine.zoom*Math.exp(-direction*dt),.65,3.5);},
  inputChanged:()=>send({type:'input',...getInput()}),
  inputModeChanged:mode=>{
    // Keyboard and mouse/touch can cooperate. Only release held inputs on
    // entering/leaving a gamepad; a camera gesture must not drop a held W.
    if(mode==='gamepad'||gameplayInputMode==='gamepad')clearNativeInput();
    gameplayInputMode=mode;if(engine&&joined)send({type:'input',...getInput()});
  },
  release:()=>{clearNativeInput();if(engine&&joined)send({type:'input'});}
});
function updateFightCue(){
  let phase;
  if(playing&&!paused&&connected&&!actor.dead&&!actor.grabbedBy&&!actor.grabTarget){
    if(actor?.counterTime>0&&!actor.rockId)phase='counter';
    else{
      const rival=enemyStates.find(enemy=>enemy.role==='juggernaut');
      if(rival&&Math.hypot(rival.x-actor.x,rival.z-actor.z)<rival.height*.9+actor.height*.16&&
        Math.abs(rival.y-actor.y)<rival.height*.75)phase=ironjawAttack(rival);
    }
  }
  const manual=actor?.manualLockTarget&&enemyStates.find(enemy=>enemy.id===actor.manualLockTarget&&!enemy.dead);
  $('target-lock-controls').hidden=!(solo&&!expedition&&playing&&!paused&&!photo&&!actor?.dead);
  const lockButton=$('target-lock'),nextButton=$('target-next');
  lockButton.setAttribute('aria-pressed',String(!!manual));
  lockButton.firstChild.textContent=manual?'UNLOCK ':'LOCK ';
  lockButton.title=manual?'Unlock Titan · L':'Lock nearest Titan · L';
  nextButton.disabled=!manual;
  const status=manual?actor.lockStatus:'';
  const announce=manual?'Locked on '+manual.name+(status==='approach'?'. Move closer.':status==='protected'?'. Target protected.':''):'No Titan locked';
  if($('target-lock-a11y').textContent!==announce)$('target-lock-a11y').textContent=announce;
  const info=manual?manual.name+' · '+Math.round(Math.hypot(manual.x-actor.x,manual.z-actor.z))+' m'+(status==='turning'?' · TURNING':status==='approach'?' · MOVE CLOSER':status==='protected'?' · PROTECTED':''):actor?.sanctuaryProtected?'Sanctuary · lock unavailable':actor&&enemyStates.some(enemy=>lockEligible(actor,enemy))?'Lock nearest Titan':'No Titan in lock range';
  // Distance updates visually; a separate accessible live region announces meaningful changes.
  const lockInfo=$('target-lock-info');if(lockInfo.textContent!==info){lockInfo.textContent=info;}
  const lock=actor?.lockTarget&&enemyStates.find(enemy=>enemy.id===actor.lockTarget&&!enemy.dead);
  const reaction=actor?.evadeSuccessTime>0?'Evaded · no damage':actor?.hitReactionTime>0&&actor.hitReaction?.blocked?'Guard held':null;
  const message=FIGHT_CUES[phase]||reaction||(!manual&&lock?(actor.lockPreparing?'Turning toward ':'Target · ')+lock.name:'');
  if(fightCue.textContent!==message){
    fightCue.dataset.phase=phase||'';
    fightCue.textContent=message;
    fightCue.hidden=!message;
  }
}
let mapCanvas;
function drawMap(){if(!actor||!mapCanvas)return;const ctx=$('minimap').getContext('2d'),n=180,span=clamp(actor.height*15,300,SIZE),ratio=n/span,sx=(actor.x+HALF-span/2)/SIZE*256,sy=(actor.z+HALF-span/2)/SIZE*256;ctx.clearRect(0,0,n,n);ctx.save();ctx.beginPath();ctx.arc(n/2,n/2,n/2,0,Math.PI*2);ctx.clip();ctx.fillStyle='#294d59';ctx.fillRect(0,0,n,n);ctx.globalAlpha=.6;ctx.drawImage(mapCanvas,sx,sy,span/SIZE*256,span/SIZE*256,0,0,n,n);ctx.globalAlpha=1;for(const v of world.villages){const x=n/2+(v.x-actor.x)*ratio,z=n/2+(v.z-actor.z)*ratio;ctx.fillStyle='#ede3c5';ctx.fillRect(x-1,z-1,3,3);}for(const p of playerStates){const x=n/2+(p.x-actor.x)*ratio,z=n/2+(p.z-actor.z)*ratio;ctx.fillStyle=p.id===myId?'#df9867':'#cfeddf';ctx.beginPath();ctx.arc(x,z,p.id===myId?3.5:2.5,0,Math.PI*2);ctx.fill();}if(solo&&localSession?.islandPacks){for(const bot of enemyStates){if((!bot.sandboxRegular&&bot.id!==actor.manualLockTarget)||bot.dead)continue;let dx=(bot.x-actor.x)*ratio,dz=(bot.z-actor.z)*ratio;const len=Math.hypot(dx,dz);if(len>78){dx*=78/len;dz*=78/len;}ctx.fillStyle=bot.id===actor.lockTarget?'#f9eeab':'#ef8269';ctx.strokeStyle='#492b26';ctx.lineWidth=1;ctx.beginPath();ctx.arc(n/2+dx,n/2+dz,bot.id===actor.lockTarget?4:2.8,0,Math.PI*2);ctx.fill();ctx.stroke();if(bot.id===actor.manualLockTarget){ctx.strokeStyle='#fff4b0';ctx.lineWidth=2;ctx.beginPath();ctx.arc(n/2+dx,n/2+dz,7,0,Math.PI*2);ctx.stroke();}}}if(solo&&localSession?.sigils){for(const i of localSession.sigils){if(i.found)continue;let dx=(i.x-actor.x)*ratio,dz=(i.z-actor.z)*ratio;const len=Math.hypot(dx,dz);if(len>78){dx*=78/len;dz*=78/len;}ctx.fillStyle='#6eeaff';ctx.strokeStyle='#14374d';ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(n/2+dx,n/2+dz-4);ctx.lineTo(n/2+dx+4,n/2+dz);ctx.lineTo(n/2+dx,n/2+dz+4);ctx.lineTo(n/2+dx-4,n/2+dz);ctx.closePath();ctx.fill();ctx.stroke();}}if(localSession?.landmarks)for(const site of localSession.landmarks){let dx=(site.x-actor.x)*ratio,dz=(site.z-actor.z)*ratio;const nudge=Math.hypot(dx,dz);if(nudge>78){if(site.visited)continue;dx*=78/nudge;dz*=78/nudge;}ctx.fillStyle='#ffd494';ctx.strokeStyle='#513d29';ctx.lineWidth=1;ctx.fillRect(n/2+dx-3,n/2+dz-3,6,6);ctx.strokeRect(n/2+dx-3,n/2+dz-3,6,6);}ctx.translate(n/2,n/2);ctx.rotate(Math.PI-actor.yaw);ctx.strokeStyle='#df9867';ctx.beginPath();ctx.moveTo(-8,-13);ctx.lineTo(0,-26);ctx.lineTo(8,-13);ctx.stroke();ctx.restore();ctx.fillStyle='#eee9d3';ctx.font='10px IBM Plex Mono';ctx.textAlign='center';ctx.fillText('N',90,16);}
function hud(){if(!actor)return;islandJourneyHUD?.(localSession,actor,playing&&!paused&&!photo);const h=actor.height;$('height').textContent=h.toFixed(1);$('mass').textContent=massText(h);$('phase').textContent=phaseOf(h);$('growth-fill').style.width=`${Math.log(h/1.8)/Math.log(50)*100}%`;$('growth-label').textContent=actor.dead?'FALLEN':growthMode==='shrink'?'SHRINKING':growthMode==='hold'?'HOLDING':h>=89.9?'FULLY GROWN':'GROWING';$('power').textContent=h<4?'LIGHT FOOTPRINT':h<12?'HEAVY FOOTPRINT':h<30?'GROUND SHAKER':h<60?'LAND SHAPER':'WORLD BREAKER';
  const landmark=solo&&playing&&!paused&&!photo&&landmarkPrompt(localSession,localPlayer);
  landmarkButton.hidden=!landmark;
  if(landmark){const label=landmark.site.name+' · '+landmark.text+(landmark.enabled&&controller.mode==='keyboard'?' · J':'');if(landmarkButton.textContent!==label)landmarkButton.textContent=label;landmarkButton.disabled=!landmark.enabled;}
  lookoutButton.hidden=!localSession?.landmarks?.some(s=>s.id==='lookout'&&s.visited);
  sigilButton.hidden=!playing||paused||actor.dead;
  if(!sigilButton.hidden&&localSession){
    const live=actor.tidewalkTime>0,ready=localPlayer.sigilCharge===1;
    const nearest=localSession.sigils.reduce((d,i)=>i.found?d:Math.min(d,Math.hypot(actor.x-i.x,actor.z-i.z)),Infinity);
    const control=controller.mode==='touch'?'':' · V';
    const label=live?`Tidewalk: ${Math.ceil(actor.tidewalkTime)} s`:ready?'Tidewalk ready'+control:Number.isFinite(nearest)?`Find sigil · ${Math.ceil(nearest)} m`:'All sigils used';
    if($('sigil-status').textContent!==label){$('sigil-status').textContent=label;sigilButton.setAttribute('aria-label','Tide Sigil · '+label);}
    sigilButton.disabled=live||!ready;
    sigilButton.dataset.active=live?'true':'false';
    sigilButton.dataset.ready=ready?'true':'false';
  }
  rockInRange=!actor.dead&&actor.grounded&&!!nearbyRock(world,actor,engine.rockViews);
  const rockButton=$('rock-action');
  rockButton.hidden=actor.dead||paused||!actor.grounded||actor.rockRelease>0||(!actor.rockId&&!rockInRange);
  if(!rockButton.hidden){
    const control=controller.mode==='gamepad'?' · Block + Jump':controller.mode==='touch'?'':' · C';
    const label=(actor.rockWindup>0?'Throwing…':actor.rockId?'Throw rock · aim with movement':'Lift nearby rock')+control;
    if(rockButton.textContent!==label)rockButton.textContent=label;
    rockButton.disabled=actor.rockWindup>0;
    rockButton.setAttribute('aria-label',label);
  }
  defenseButton.hidden=!(expedition&&defenseAvailable(localSession));
  if(!defenseButton.hidden){
    defenseButton.disabled=h<4;
    defenseButton.textContent=h<4?'Watchpost defence · 4 m required':localSession.defense.status==='failed'?'Retry watchpost defence':'Defend the watchpost';
  }
  const fraction=clamp(actor.health/actor.maxHealth,0,1);$('health-fill').style.width=`${fraction*100}%`;$('health-numbers').textContent=`${Math.min(Math.ceil(actor.maxHealth),Math.max(0,Math.ceil(actor.health)))} / ${Math.ceil(actor.maxHealth)}`;$('health-bar').setAttribute('aria-valuenow',String(Math.min(Math.ceil(actor.maxHealth),Math.max(0,Math.ceil(actor.health)))));$('health-bar').setAttribute('aria-valuemax',String(Math.ceil(actor.maxHealth)));
  const shieldMax=Math.max(1,actor.maxShield||0),shield=Math.max(0,actor.shield||0);
  $('shield-fill').style.width=`${clamp(shield/shieldMax,0,1)*100}%`;
  $('shield-numbers').textContent=`${Math.ceil(shield)} / ${Math.ceil(shieldMax)}`;
  $('shield-bar').setAttribute('aria-valuenow',String(Math.ceil(shield)));
  $('shield-bar').setAttribute('aria-valuemax',String(Math.ceil(shieldMax)));
  $('shield-state').textContent=actor.dead?'BROKEN':actor.shieldDelay>0?`RECHARGE IN ${Math.ceil(actor.shieldDelay)}s`:shield<shieldMax-.5?'RECHARGING':'READY';
  const stamina=clamp(actor.stamina??100,0,100);
  $('stamina-fill').style.width=stamina+'%';$('stamina-value').textContent=Math.floor(stamina)+'%';
  $('stamina-bar').setAttribute('aria-valuenow',String(Math.floor(stamina)));
  $('touch-run').classList.toggle('active',!!actor.sprinting);
  $('stamina-bar').classList.toggle('exhausted',!!actor.sprintExhausted);
  let combatHint=h>=TECHNIQUE_HEIGHT?'Guard + Punch to strike heavy. Guard + Stomp to grab.':'Smaller body: stronger shield and defense.';
  if(actor.dead)combatHint='Defeated. Your world continues.';
  else if(actor.grabTarget)combatHint=h>=THROW_HEIGHT?'Press Punch to throw.':'Press Punch to shove.';
  else if(actor.grabbedBy)combatHint=actor.dodgeCooldown>0?'Dodge recharging.':'Dodge to break free.';
  else if(actor.blocking&&h<TECHNIQUE_HEIGHT)combatHint='GUARD RAISED';
  $('health-note').textContent=combatHint;
  updateFightCue();
  $('health-bar').classList.toggle('critical',fraction<.25);$('damage-vignette').style.opacity=String(Math.min(.6,(actor.lastHit||0)*.2));
  $('combat-block').classList.toggle('active',!!actor.blocking);$('touch-block').classList.toggle('active',!!actor.blocking);
  $('defeat').hidden=!playing||!actor.dead||actor.deadTime<1.4;$('respawn').disabled=!actor.fallImpact||actor.deadTime<2;$('defeat-copy').textContent=actor.killedBy?`${actor.killedBy} brought you down. The world keeps moving.`:'Take a breath. Rise again.';if(actor.dead){clearInput();paused=false;$('pause').hidden=true;}
  const angle=((engine.cameraYaw*180/Math.PI)%360+360)%360;$('heading').textContent=['N','NW','W','SW','S','SE','E','NE'][Math.round(angle/45)%8];const nearest=world.villages.reduce((best,v)=>Math.hypot(v.x-actor.x,v.z-actor.z)<Math.hypot(best.x-actor.x,best.z-actor.z)?v:best,world.villages[0]||{x:0,z:0,name:'THE ARCHIPELAGO'});$('region').textContent=Math.hypot(nearest.x-actor.x,nearest.z-actor.z)<100?nearest.name.toUpperCase():materialAt(world,actor.x,actor.z)<4?'THE OPEN WATER':'THE ARCHIPELAGO';if(playing)showMilestone(h);drawMap();}
function frame(now){
  const elapsed=clamp((now-lastFrame)/1000,0,.2),dt=Math.min(elapsed,.05);lastFrame=now;controller.update(now,dt);
  if(actor&&playing&&!paused&&connected){
    const input=getInput();
    if(localSession){
      applyPlayerCommand(localSession,localPlayer,{type:'input',...input},receive,now);
      // Catch up across short render stalls while retaining the movement step limit.
      for(let remaining=elapsed;remaining>1e-6;remaining-=.05)advanceSession(localSession,Math.min(remaining,.05),receive,now);
      actor={...localPlayer.actor};
      if(now-lastHUD>100)receive(localSnapshot());
    }
  }
  engine.update(dt,actor,solo&&paused?0:elapsed);
  if(expeditionHUD)expeditionHUD(objectiveFor(localSession),actor,playing&&!photo);
  if(now-lastHUD>100){hud();lastHUD=now;}
  requestAnimationFrame(frame);
}
function loadStage(message){window.__colossusLoading?.stage(message);}
function loadTerrain(){return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./terrain-worker.js',import.meta.url),{type:'module'});
  // Terrain/anatomy work has several real progress stages. A total 45s
  // deadline aborted healthy generation on loaded PCs. Timeout stalled stages,
  // not a world which is visibly still progressing; retain a hard safety cap.
  let stallTimer,done=false;
  const hardTimer=setTimeout(()=>finish(new Error('Terrain generation exceeded its total startup budget')),180000);
  function finish(error,data){if(done)return;done=true;clearTimeout(stallTimer);clearTimeout(hardTimer);worker.terminate();if(error)reject(error);else resolve(data);}
  function armStall(){clearTimeout(stallTimer);stallTimer=setTimeout(()=>finish(new Error('Terrain generation stalled')),45000);}
  armStall();
  worker.onmessage=({data})=>{if(data.type==='progress'){armStall();loadStage(data.message);}else if(data.type==='ready')finish(null,data);else if(data.type==='error')finish(new Error(data.message));};
  worker.onerror=()=>finish(new Error('The island generator could not download.'));worker.postMessage({seed:7});
});}
async function start(){try{
  loadStage('Shaping the archipelago…');const generated=await loadTerrain();world=generated.world;installAnatomy(generated.anatomy,generated.lowAnatomy);world.destroyed=new Set();loadStage('Painting the landscape…');await new Promise(r=>setTimeout(r,30));engine=new Engine($('world'),world);loadStage('Downloading and preparing physics…');await engine.initPhysics();
  mapCanvas=document.createElement('canvas');mapCanvas.width=mapCanvas.height=256;mapCanvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(mapPixels(world,256)),256,256),0,0);const requestedQuality=query.get('quality');if(['low','balanced','high'].includes(requestedQuality)){engine.setQuality(requestedQuality);$('quality').value=requestedQuality;}else if(matchMedia('(max-width:600px)').matches){engine.setQuality('low');$('quality').value='low';}
  loadAudioPrefs();loadStage('Preparing your solo world…');startSolo();lastFrame=performance.now();requestAnimationFrame(frame);window.__colossusLoading?.ready();$('loading').style.opacity='0';setTimeout(()=>$('loading').hidden=true,850);
  controller.claimLoop();
  // Opt-in local-only diagnostic state for repeatable release verification.
  if(query.get('debug')==='1'||import.meta.env.DEV)window.__colossus={get actor(){return actor;},get engine(){return engine;},get world(){return world;},get players(){return playerStates;},get enemies(){return enemyStates;},get connected(){return connected;},get objective(){return expedition&&objectiveFor(localSession);},get journey(){return localSession?.journey?soloJourneyData(localSession.journey):null;},send};
}catch(error){console.error(error);window.__colossusLoading?.fail(/WebGL|context/i.test(error.message)?'Your browser could not start the graphics. Enable hardware acceleration and retry.':'The world could not finish loading. Please retry.',error);}}
start();
