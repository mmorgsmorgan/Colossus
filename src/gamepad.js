export const DEFAULT_SETTINGS={lookSensitivity:1,moveSensitivity:1,leftDeadzone:.16,rightDeadzone:.12,invertY:false,vibration:true};
export const DEFAULT_BINDINGS={jump:0,dodge:1,stomp:2,rival:3,zoomOut:4,zoomIn:5,block:6,punch:7,run:10,cameraReset:11,grow:12,shrink:13,hold:14,photo:15};
export const DEFAULT_AXES={moveX:0,moveY:1,lookX:2,lookY:3};
export const ACTION_NAMES={jump:'Jump',dodge:'Dodge',stomp:'Stomp',rival:'Cycle target',zoomOut:'Zoom out',zoomIn:'Zoom in',block:'Block (hold)',punch:'Punch',run:'Sprint (toggle)',cameraReset:'Center camera',grow:'Grow',shrink:'Shrink',hold:'Hold size',photo:'Hide / show HUD'};
const RESERVED=new Set([8,9,16]),STORAGE_KEY='colossus:controller:v1';
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const finite=(v,fallback)=>Number.isFinite(v)?v:fallback;

export function controllerFamily(id=''){
  if(/playstation|dualshock|dualsense|sony|054c/i.test(id))return 'playstation';
  if(/nintendo|057e|switch pro/i.test(id))return 'nintendo';
  if(/xbox|xinput|045e|microsoft/i.test(id))return 'xbox';
  return 'generic';
}
export function controllerName(pad){
  const family=controllerFamily(pad?.id);
  return family==='playstation'?'PlayStation controller':family==='xbox'?'Xbox controller':family==='nintendo'?'Nintendo controller':'Gamepad';
}
export function buttonLabel(index,family='generic'){
  const shared=['A','B','X','Y','LB','RB','LT','RT','View','Menu','LS','RS','↑','↓','←','→','Guide','Touchpad'];
  const ps=['×','○','□','△','L1','R1','L2','R2','Create','Options','L3','R3','↑','↓','←','→','PS','Touchpad'];
  const nintendo=['B','A','Y','X','L','R','ZL','ZR','−','+','LS','RS','↑','↓','←','→','Home'];
  if(index<0)return 'Unassigned';
  return (family==='playstation'?ps:family==='nintendo'?nintendo:shared)[index]||'Button '+(index+1);
}
export function processStick(x,y,deadzone=.16,response=1){
  x=clamp(finite(x,0),-1,1);y=clamp(finite(y,0),-1,1);
  const length=Math.hypot(x,y),zone=clamp(finite(deadzone,.16),0,.45);
  if(length<=zone)return {x:0,y:0};
  const magnitude=Math.pow(clamp((length-zone)/(1-zone),0,1),clamp(finite(response,1),.5,2));
  return {x:x/length*magnitude,y:y/length*magnitude};
}
function sanitizeSettings(value={}){
  return {
    lookSensitivity:clamp(finite(value.lookSensitivity,1),.25,3),
    moveSensitivity:clamp(finite(value.moveSensitivity,1),.5,2),
    leftDeadzone:clamp(finite(value.leftDeadzone,.16),0,.45),
    rightDeadzone:clamp(finite(value.rightDeadzone,.12),0,.45),
    invertY:typeof value.invertY==='boolean'?value.invertY:false,
    vibration:typeof value.vibration==='boolean'?value.vibration:true
  };
}
function sanitizeProfile(value={}){
  const bindings={...DEFAULT_BINDINGS},axes={...DEFAULT_AXES};
  for(const action in bindings){const v=value.bindings?.[action];if(Number.isInteger(v)&&v>=-1&&v<64&&!RESERVED.has(v))bindings[action]=v;}
  for(const axis in axes){const v=value.axes?.[axis];if(Number.isInteger(v)&&v>=-1&&v<16)axes[axis]=v;}
  return {bindings,axes};
}
const emptySnapshot=()=>({pad:null,buttons:[],pressed:[],released:[],left:{x:0,y:0},right:{x:0,y:0}});

export class GamepadInput{
  constructor({getGamepads,eventTarget,storage,onConnect=()=>{},onDisconnect=()=>{},onActivity=()=>{},onDeviceChange=()=>{}}={}){
    const nav=globalThis.navigator;
    this.getGamepads=getGamepads||(nav?.getGamepads?()=>nav.getGamepads():nav?.webkitGetGamepads?()=>nav.webkitGetGamepads():null);
    this.supported=!!this.getGamepads;this.accessError=null;this.storage=storage;this.records=new Map();this.activeIndex=null;
    this.settings={...DEFAULT_SETTINGS};this.profiles={};this.snapshot=emptySnapshot();this.suppressed=new Set();this.axesSuppressed=false;
    this.onConnect=onConnect;this.onDisconnect=onDisconnect;this.onActivity=onActivity;this.onDeviceChange=onDeviceChange;this.lastRumble=-Infinity;
    try{const saved=JSON.parse(storage?.getItem(STORAGE_KEY)||'null');if(saved?.version===1){this.settings=sanitizeSettings(saved.settings);if(saved.profiles&&typeof saved.profiles==='object')for(const [key,value] of Object.entries(saved.profiles))this.profiles[key]=sanitizeProfile(value);}}catch{}
    this.eventTarget=eventTarget;
    this.connectedEvent=event=>{if(event.gamepad)this.add(event.gamepad);};
    this.disconnectedEvent=event=>{if(event.gamepad)this.remove(event.gamepad.index);};
    eventTarget?.addEventListener('gamepadconnected',this.connectedEvent);
    eventTarget?.addEventListener('gamepaddisconnected',this.disconnectedEvent);
  }
  get pad(){return this.records.get(this.activeIndex)?.pad||null;}
  get family(){return controllerFamily(this.pad?.id);}
  get profileKey(){return this.pad?.mapping==='standard'?'standard':'pad:'+(this.pad?.id||'default');}
  get profile(){return this.profiles[this.profileKey]||sanitizeProfile();}
  get bindings(){return this.profile.bindings;}
  get axes(){return this.profile.axes;}
  add(pad){
    const existing=this.records.get(pad.index);
    if(existing?.pad.id===pad.id){existing.pad=pad;return existing;}
    if(existing)this.remove(pad.index);
    const record={pad,buttons:[],left:{x:0,y:0},right:{x:0,y:0},activityLeft:{x:0,y:0},activityRight:{x:0,y:0}};this.records.set(pad.index,record);
    if(this.activeIndex===null)this.activeIndex=pad.index;
    this.onConnect(pad);return record;
  }
  remove(index){
    const record=this.records.get(index);if(!record)return;
    const active=this.activeIndex===index;
    if(active){this.stopVibration();this.activeIndex=null;this.snapshot=emptySnapshot();this.suppressed.clear();this.axesSuppressed=true;}
    this.records.delete(index);
    if(active&&this.records.size)this.activeIndex=this.records.keys().next().value;
    this.onDisconnect(record.pad,active);
    if(active)this.onDeviceChange(this.pad);
  }
  poll(){
    if(!this.supported)return this.snapshot;
    let pads;
    try{pads=Array.from(this.getGamepads()||[]);this.accessError=null;}catch(error){this.accessError=error;this.suppressHeld();return this.neutral();}
    const present=new Set(),samples=new Map();let used=null;
    for(const pad of pads){
      if(!pad||pad.connected===false)continue;
      present.add(pad.index);const record=this.add(pad),profile=this.profiles[pad.mapping==='standard'?'standard':'pad:'+pad.id]||sanitizeProfile();
      const buttons=Array.from(pad.buttons||[],(button,index)=>{
        const value=typeof button==='number'?button:finite(button?.value,button?.pressed?1:0);
        if(index===6||index===7)return value >= (record.buttons[index] ? .4 : .55);
        return typeof button==='number'?button>=.5:!!button?.pressed||value>=.55;
      });
      const pressed=[],released=[];
      for(let i=0;i<Math.max(buttons.length,record.buttons.length);i++){
        if(buttons[i]&&!record.buttons[i])pressed.push(i);
        if(!buttons[i]&&record.buttons[i])released.push(i);
      }
      const left=processStick(pad.axes?.[profile.axes.moveX],pad.axes?.[profile.axes.moveY],this.settings.leftDeadzone,1/this.settings.moveSensitivity);
      const right=processStick(pad.axes?.[profile.axes.lookX],pad.axes?.[profile.axes.lookY],this.settings.rightDeadzone,1.35);
      const moved=[left.x-record.activityLeft.x,left.y-record.activityLeft.y,right.x-record.activityRight.x,right.y-record.activityRight.y].some(v=>Math.abs(v)>.035);
      const activity=pressed.length>0||(moved&&(Math.hypot(left.x,left.y)>.01||Math.hypot(right.x,right.y)>.01));
      if(moved||Math.hypot(left.x,left.y,right.x,right.y)<.01){record.activityLeft=left;record.activityRight=right;}
      if(activity&&!this.axesSuppressed)used=pad.index;
      else if(pressed.length)used=pad.index;
      samples.set(pad.index,{pad,buttons,pressed,released,left,right,activity});
      record.buttons=buttons.slice();record.left=left;record.right=right;
    }
    for(const index of [...this.records.keys()])if(!present.has(index))this.remove(index);
    if(used!==null&&this.records.has(used)&&used!==this.activeIndex){this.stopVibration();this.activeIndex=used;this.suppressed.clear();this.axesSuppressed=false;this.onDeviceChange(this.pad);}
    if(this.activeIndex===null&&this.records.size)this.activeIndex=this.records.keys().next().value;
    const sample=samples.get(this.activeIndex);
    if(!sample)return this.neutral();
    for(const index of this.suppressed)if(!sample.buttons[index])this.suppressed.delete(index);
    if(this.axesSuppressed&&Math.hypot(sample.left.x,sample.left.y)<.01&&Math.hypot(sample.right.x,sample.right.y)<.01)this.axesSuppressed=false;
    this.snapshot={...sample,buttons:sample.buttons.map((down,index)=>down&&!this.suppressed.has(index)),pressed:sample.pressed.filter(index=>!this.suppressed.has(index)),left:this.axesSuppressed?{x:0,y:0}:sample.left,right:this.axesSuppressed?{x:0,y:0}:sample.right};
    if(sample.activity&&(this.snapshot.pressed.length||!this.axesSuppressed))this.onActivity(this.pad);
    return this.snapshot;
  }
  neutral(){this.snapshot=emptySnapshot();return this.snapshot;}
  down(action){const index=this.bindings[action];return index>=0&&!!this.snapshot.buttons[index];}
  pressed(action){return this.snapshot.pressed.includes(this.bindings[action]);}
  suppressHeld(){
    this.snapshot.buttons.forEach((down,index)=>{if(down)this.suppressed.add(index);});
    this.axesSuppressed=true;this.snapshot={...this.snapshot,buttons:[],pressed:[],left:{x:0,y:0},right:{x:0,y:0}};
  }
  save(){try{this.storage?.setItem(STORAGE_KEY,JSON.stringify({version:1,settings:this.settings,profiles:this.profiles}));return true;}catch{return false;}}
  configure(values){this.settings=sanitizeSettings({...this.settings,...values});if(!this.settings.vibration)this.stopVibration();this.save();}
  bind(action,index){
    if(!(action in DEFAULT_BINDINGS)||!Number.isInteger(index)||index<0||index>=64||RESERVED.has(index))return false;
    const profile=sanitizeProfile(this.profile),old=profile.bindings[action],other=Object.keys(profile.bindings).find(key=>key!==action&&profile.bindings[key]===index);
    if(other)profile.bindings[other]=old;profile.bindings[action]=index;this.profiles[this.profileKey]=profile;this.suppressHeld();this.save();return true;
  }
  bindAxis(axis,index){if(!(axis in DEFAULT_AXES)||!Number.isInteger(index)||index< -1||index>=16)return false;const profile=sanitizeProfile(this.profile);profile.axes[axis]=index;this.profiles[this.profileKey]=profile;this.suppressHeld();this.save();return true;}
  restoreDefaults(){this.settings={...DEFAULT_SETTINGS};this.profiles[this.profileKey]=sanitizeProfile();this.suppressHeld();this.save();}
  get canVibrate(){const pad=this.pad;return !!(pad?.vibrationActuator?.playEffect||pad?.hapticActuators?.some(actuator=>actuator.pulse));}
  async vibrate(strength=.35,duration=100,now=performance.now()){
    if(!this.settings.vibration||!this.canVibrate||now-this.lastRumble<80)return false;
    this.lastRumble=now;strength=clamp(finite(strength,.35),0,1);duration=clamp(finite(duration,100),1,500);
    try{
      if(this.pad.vibrationActuator?.playEffect)await this.pad.vibrationActuator.playEffect('dual-rumble',{startDelay:0,duration,strongMagnitude:strength,weakMagnitude:strength*.65});
      else await this.pad.hapticActuators.find(actuator=>actuator.pulse).pulse(strength,duration);
      return true;
    }catch{return false;}
  }
  stopVibration(){
    const pad=this.pad;
    try{const result=pad?.vibrationActuator?.reset?.();result?.catch?.(()=>{});}catch{}
    for(const actuator of pad?.hapticActuators||[])try{actuator.pulse?.(0,1)?.catch?.(()=>{});}catch{}
  }
  destroy(){this.stopVibration();this.eventTarget?.removeEventListener('gamepadconnected',this.connectedEvent);this.eventTarget?.removeEventListener('gamepaddisconnected',this.disconnectedEvent);this.records.clear();this.activeIndex=null;this.neutral();}
}
