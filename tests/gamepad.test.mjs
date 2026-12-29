import test from 'node:test';
import assert from 'node:assert/strict';
import {GamepadInput,processStick,controllerFamily,buttonLabel,DEFAULT_BINDINGS} from '../src/gamepad.js';

const pad=(id='Xbox Wireless Controller',index=0,mapping='standard')=>({id,index,mapping,connected:true,axes:[0,0,0,0,0,0],buttons:Array.from({length:18},()=>({value:0,pressed:false}))});
function harness(storage=new Map()){
  const pads=[],events=[],target=new EventTarget();
  const core=new GamepadInput({getGamepads:()=>pads,eventTarget:target,storage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},onConnect:p=>events.push(['connect',p.index]),onDisconnect:(p,active)=>events.push(['disconnect',p.index,active]),onActivity:p=>events.push(['activity',p.index])});
  const press=(p,index,value=1)=>{p.buttons[index].value=value;p.buttons[index].pressed=value>=.5;return core.poll();};
  return {core,pads,events,target,press,storage};
}

test('controller recognition uses polling and connection events, including press-to-reveal and null slots',()=>{
  const h=harness();assert.equal(h.core.poll().pad,null);
  const p=pad();p.buttons[0]={value:1,pressed:true};h.pads[0]=null;h.pads[1]=p;
  const event=new Event('gamepadconnected');Object.defineProperty(event,'gamepad',{value:p});h.target.dispatchEvent(event);
  assert.equal(h.core.poll().pad,p);assert.deepEqual(h.core.snapshot.pressed,[0]);assert.equal(h.core.down('jump'),true);
  assert.equal(h.events.filter(e=>e[0]==='connect').length,1);
  assert.deepEqual(h.core.poll().pressed,[],'A held button has only one rising edge');
  h.press(p,0,0);assert.deepEqual(h.core.snapshot.released,[0]);
  h.pads[1]=null;assert.equal(h.core.poll().pad,null);assert.equal(h.core.down('jump'),false);
  assert.ok(h.events.some(e=>e[0]==='disconnect'&&e[2]===true));h.core.destroy();
});

test('radial dead zones eliminate drift, preserve analog speed and limit diagonal movement',()=>{
  assert.deepEqual(processStick(.08,-.09,.16),{x:0,y:0});
  const partial=processStick(.5,0,.16),full=processStick(1,0,.16),diagonal=processStick(1,1,.16);
  assert.ok(partial.x>0&&partial.x<full.x);assert.equal(full.x,1);
  assert.ok(Math.abs(Math.hypot(diagonal.x,diagonal.y)-1)<1e-10);
  assert.deepEqual(processStick(NaN,Infinity),{x:0,y:0});
  assert.ok(processStick(.161,0,.16).x<.002);
});

test('slow stick movement accumulates enough activity to switch input without drift taking over',()=>{
  const h=harness(),p=pad();h.pads[0]=p;h.core.poll();
  for(const value of [.04,.06,.08,.10]){p.axes[0]=value;h.core.poll();}
  assert.equal(h.events.some(event=>event[0]==='activity'),false);
  for(const value of [.17,.18,.19,.20]){p.axes[0]=value;h.core.poll();}
  assert.equal(h.events.some(event=>event[0]==='activity'),true,'Gradual movement must not be lost between frames');
  p.axes[0]=0;const count=h.events.length;h.core.poll();assert.equal(h.events.length,count,'Centering does not switch devices');h.core.destroy();
});

test('triggers use hysteresis and held inputs are suppressed through pause or focus changes',()=>{
  const h=harness(),p=pad();h.pads[0]=p;h.core.poll();
  h.press(p,7,.56);assert.equal(h.core.down('punch'),true);
  h.press(p,7,.45);assert.equal(h.core.down('punch'),true);
  h.press(p,7,.35);assert.equal(h.core.down('punch'),false);
  h.press(p,7,.52);assert.equal(h.core.down('punch'),false);
  p.axes[0]=1;h.press(p,6,1);assert.ok(h.core.snapshot.left.x>0);
  h.core.suppressHeld();h.core.poll();assert.equal(h.core.down('block'),false);assert.equal(h.core.snapshot.left.x,0);
  p.axes[0]=0;h.press(p,6,0);p.axes[0]=1;h.press(p,6,1);
  assert.equal(h.core.down('block'),true);assert.equal(h.core.snapshot.left.x,1);h.core.destroy();
});

test('remapping swaps conflicting actions and persists comfort settings across standard controller families',()=>{
  const h=harness(),p=pad();h.pads[0]=p;h.core.poll();
  assert.equal(h.core.bind('punch',5),true);assert.equal(h.core.bindings.punch,5);assert.equal(h.core.bindings.zoomIn,7);
  assert.equal(h.core.bind('jump',9),false,'Pause remains accessible');assert.equal(h.core.bind('jump',8),false);
  h.core.configure({lookSensitivity:2.25,leftDeadzone:.25,invertY:true,vibration:false});
  const next=harness(h.storage);next.pads[0]=pad('DualSense Wireless Controller (054c)');next.core.poll();
  assert.equal(next.core.family,'playstation');assert.equal(next.core.bindings.punch,5);
  assert.equal(buttonLabel(next.core.bindings.punch,next.core.family),'R1');
  assert.equal(next.core.settings.lookSensitivity,2.25);assert.equal(next.core.settings.leftDeadzone,.25);assert.equal(next.core.settings.invertY,true);
  next.core.restoreDefaults();assert.deepEqual(next.core.bindings,DEFAULT_BINDINGS);assert.equal(next.core.settings.vibration,true);
  h.core.destroy();next.core.destroy();
});

test('nonstandard layouts retain independent axis assignments and the most recently used pad becomes active',()=>{
  const h=harness(),generic=pad('USB custom gamepad',0,''),xbox=pad('Xbox',1);
  h.pads[0]=generic;h.core.poll();h.core.bindAxis('lookX',4);h.core.bindAxis('lookY',5);h.core.poll();
  generic.axes[4]=.8;h.core.poll();assert.ok(h.core.snapshot.right.x>.5);
  h.pads[1]=xbox;h.press(xbox,0);assert.equal(h.core.activeIndex,1);assert.deepEqual(h.core.axes,{moveX:0,moveY:1,lookX:2,lookY:3});
  h.press(xbox,0,0);generic.axes[4]=0;h.core.poll();generic.axes[4]=1;h.core.poll();assert.equal(h.core.activeIndex,0);assert.equal(h.core.axes.lookX,4);
  assert.equal(controllerFamily('Nintendo Switch Pro (057e)'),'nintendo');assert.equal(buttonLabel(0,'nintendo'),'B');h.core.destroy();
});

test('vibration honors the preference, missing actuators, cooldown and rejected effects',async()=>{
  const h=harness(),p=pad();h.pads[0]=p;h.core.poll();assert.equal(await h.core.vibrate(.5,100,1000),false);
  const calls=[];p.vibrationActuator={playEffect:async(type,value)=>calls.push({type,...value}),reset:async()=>{}};
  assert.equal(await h.core.vibrate(.5,160,1000),true);assert.equal(calls[0].type,'dual-rumble');assert.equal(calls[0].strongMagnitude,.5);
  assert.equal(await h.core.vibrate(.5,160,1020),false);
  h.core.configure({vibration:false});assert.equal(await h.core.vibrate(.5,160,2000),false);assert.equal(calls.length,1);
  h.core.configure({vibration:true});p.vibrationActuator.playEffect=async()=>{throw new Error('Unavailable');};
  assert.equal(await h.core.vibrate(.5,160,3000),false);
  delete p.vibrationActuator;const pulses=[];p.hapticActuators=[{pulse:async(strength,duration)=>pulses.push([strength,duration])}];
  assert.equal(await h.core.vibrate(.4,120,4000),true);assert.deepEqual(pulses[0],[.4,120]);
  h.core.configure({vibration:false});assert.deepEqual(pulses[1],[0,1]);h.core.destroy();
});

test('malformed preferences and denied gamepad access cannot leave movement active',()=>{
  const h=harness(new Map([['colossus:controller:v1','bad json']])),p=pad();h.pads[0]=p;p.axes[0]=1;h.core.poll();
  h.core.getGamepads=()=>{throw new Error('Permissions policy');};assert.equal(h.core.poll().left.x,0);
  h.core.getGamepads=()=>h.pads;assert.equal(h.core.poll().left.x,0,'Held movement stays quarantined after access resumes');
  p.axes[0]=0;h.core.poll();p.axes[0]=1;assert.equal(h.core.poll().left.x,1);
  h.core.configure({lookSensitivity:Infinity,leftDeadzone:9});assert.equal(h.core.settings.lookSensitivity,1);assert.equal(h.core.settings.leftDeadzone,.45);h.core.destroy();
});
