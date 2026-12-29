import './controller.css';
import {GamepadInput,ACTION_NAMES,buttonLabel,controllerName} from './gamepad.js';

const $=id=>document.getElementById(id);
const make=(tag,className='',text='')=>{const node=document.createElement(tag);node.className=className;node.textContent=text;if(tag==='button')node.type='button';return node;};
const visible=node=>{
  if(!node||node.closest('[hidden],[inert]')||!node.getClientRects().length||getComputedStyle(node).visibility==='hidden')return false;
  // Some browsers retain layout boxes inside closed details. Those controls
  // cannot receive focus; only the details' own summary is navigable.
  for(let parent=node.parentElement;parent;parent=parent.parentElement){
    if(parent.tagName==='DETAILS'&&!parent.open&&!parent.querySelector(':scope > summary')?.contains(node))return false;
  }
  return true;
};
const controls='button:not([disabled]),a[href],input:not([disabled]):not([type="hidden"]),select:not([disabled]),summary,[tabindex="0"]';

export class ControllerSupport{
  constructor(){
    let storage;try{storage=localStorage;}catch{}
    this.core=new GamepadInput({eventTarget:window,storage});
    this.mode=matchMedia('(pointer:coarse)').matches?'touch':'keyboard';this.nativeMode=this.mode;this.game=null;this.sprint=false;this.jumpDown=false;this.rockJump=false;
    this.suspended=document.hidden;this.claimed=false;this.remapping=null;this.focused=null;this.contextKey='';this.direction='';this.nextMove=0;this.revision=0;
    this.controls={};this.mappingButtons={};this.axisSelects={};this.hintsKey='';this.statusKey='';
    this.buildUI();this.installHints();document.documentElement.dataset.inputMode=this.mode;
    this.core.onConnect=pad=>{this.renderSettings();this.notify(controllerName(pad)+' connected.');};
    this.core.onDisconnect=(pad,active)=>{if(active){this.cancelRemap();this.useNative(this.nativeMode);this.releaseGameplay();this.game?.release();}this.renderSettings();this.notify(controllerName(pad)+' disconnected. Keyboard, mouse and touch remain available.');};
    this.core.onDeviceChange=()=>{this.cancelRemap();this.renderSettings();this.renderHints(true);};
    this.core.onActivity=()=>{if(!this.suspended)this.useGamepad();};
    window.addEventListener('keydown',event=>{
      this.useNative('keyboard');
      if(event.code==='Tab'&&(this.keyboard||!this.dialog.hidden)){
        const items=this.items(this.context().root),index=items.indexOf(document.activeElement);
        if(items.length){event.preventDefault();this.focus(items[(index+(event.shiftKey?-1:1)+items.length)%items.length]);}
      }
      if(this.keyboard&&(event.key.length===1||['Backspace','Enter'].includes(event.key))){
        event.preventDefault();event.stopImmediatePropagation();this.editName(event.key==='Backspace'?'delete':event.key==='Enter'?'done':event.key);return;
      }
      if(event.code==='Escape'&&(this.remapping||this.keyboard||!this.dialog.hidden)){
        event.preventDefault();event.stopImmediatePropagation();
        if(this.remapping)this.cancelRemap();else if(this.keyboard)this.closeKeyboard(false);else this.closeSettings();
      }
    });
    window.addEventListener('pointerdown',event=>this.useNative(event.pointerType==='touch'?'touch':'keyboard'),{capture:true});
    window.addEventListener('pointermove',event=>{
      const next=[event.clientX,event.clientY];
      if(event.pointerType==='mouse'&&(!this.pointer||next[0]!==this.pointer[0]||next[1]!==this.pointer[1]))this.useNative('keyboard');
      this.pointer=next;
    },{capture:true});
    document.addEventListener('focusin',event=>{if(this.mode==='gamepad')this.markFocus(event.target);});
    const suspend=()=>{this.suspended=true;this.releaseGameplay();this.core.stopVibration();this.game?.release();};
    const resume=()=>{if(document.hidden)return;this.suspended=true;this.core.poll();this.core.suppressHeld();this.suspended=false;};
    window.addEventListener('blur',suspend);window.addEventListener('focus',resume);
    document.addEventListener('visibilitychange',()=>document.hidden?suspend():resume());
    this.renderSettings();this.renderHints(true);
    const bootFrame=now=>{if(this.claimed)return;this.update(now,1/60);this.bootFrame=requestAnimationFrame(bootFrame);};
    this.bootFrame=requestAnimationFrame(bootFrame);
  }
  attachGame(game){this.game=game;this.renderHints(true);}
  claimLoop(){this.claimed=true;cancelAnimationFrame(this.bootFrame);}
  buildUI(){
    this.toast=make('div','controller-toast');this.toast.id='controller-toast';this.toast.hidden=true;this.toast.setAttribute('role','status');this.toast.setAttribute('aria-live','polite');document.body.append(this.toast);
    this.badge=make('button','controller-badge');this.badge.id='controller-badge';this.badge.hidden=true;this.badge.setAttribute('aria-label','Open controller settings');this.badge.addEventListener('click',()=>this.openSettings());document.body.append(this.badge);
    this.section=make('section','controller-settings');this.section.id='controller-settings';this.section.setAttribute('aria-label','Controller settings');
    this.status=make('p','controller-status');this.status.id='controller-status';
    this.device=make('p','controller-device');this.device.id='controller-device';
    this.section.append(make('h3','','CONTROLLER'),this.status,this.device);
    this.section.append(make('p','controller-explanation','Connect by USB or Bluetooth, then press any controller button. Input switches automatically as you play.'));
    this.preference('lookSensitivity','Look sensitivity',.25,3,.05,value=>value.toFixed(2)+'×');
    this.preference('moveSensitivity','Movement response',.5,2,.05,value=>value.toFixed(2)+'×');
    this.preference('leftDeadzone','Movement dead zone',0,.45,.01,value=>Math.round(value*100)+'%');
    this.preference('rightDeadzone','Look dead zone',0,.45,.01,value=>Math.round(value*100)+'%');
    this.toggle('invertY','Invert vertical look');
    this.toggle('vibration','Controller vibration');
    this.vibrationStatus=make('p','controller-explanation');this.vibrationStatus.id='controller-vibration-status';this.section.append(this.vibrationStatus);
    this.testVibration=make('button','controller-small-button','Test vibration');this.testVibration.id='controller-test-vibration';this.testVibration.addEventListener('click',()=>this.core.vibrate(.5,160));this.section.append(this.testVibration);
    this.maps=make('details','controller-mappings');this.maps.id='controller-mappings';
    const summary=make('summary','','Button mappings');summary.id='controller-mapping-summary';this.maps.append(summary);
    this.maps.append(make('p','controller-explanation','Choose an action and press its new button. Assigning a used button swaps the two actions. Menu buttons stay fixed so you can always navigate.'));
    for(const [action,name] of Object.entries(ACTION_NAMES)){
      const row=make('div','controller-mapping-row'),label=make('span','',name),button=make('button','controller-map-button');
      button.id='controller-map-'+action;button.addEventListener('click',()=>this.startRemap(action));this.mappingButtons[action]=button;row.append(label,button);this.maps.append(row);
    }
    this.fixedMappings=make('p','controller-fixed-mappings');this.maps.append(this.fixedMappings);this.section.append(this.maps);
    const advanced=make('details','controller-mappings');advanced.id='controller-axis-options';const axisSummary=make('summary','','Stick assignments');axisSummary.id='controller-axis-summary';advanced.append(axisSummary);
    advanced.append(make('p','controller-explanation','Standard controllers map their sticks automatically. These assignments support gamepads with a different layout.'));
    for(const [axis,label] of [['moveX','Left stick horizontal'],['moveY','Left stick vertical'],['lookX','Right stick horizontal'],['lookY','Right stick vertical']]){
      const row=make('div','setting'),text=make('label','',label),select=make('select');select.id='controller-axis-'+axis;text.htmlFor=select.id;
      select.addEventListener('change',()=>{this.core.bindAxis(axis,Number(select.value));this.revision++;this.renderHints(true);});this.axisSelects[axis]=select;row.append(text,select);advanced.append(row);
    }
    this.section.append(advanced);
    const reset=make('button','controller-small-button','Restore defaults');reset.id='controller-restore-defaults';reset.addEventListener('click',()=>{this.core.restoreDefaults();this.revision++;this.renderSettings();this.renderHints(true);this.notify('Controller defaults restored.');});this.section.append(reset);
    this.remapNote=make('p','controller-remap-note');this.remapNote.id='controller-remap-note';this.remapNote.hidden=true;this.remapNote.setAttribute('role','status');this.section.append(this.remapNote);
    const pause=$('pause').querySelector('.pause-inner');pause.insertBefore(this.section,pause.querySelector('.pause-links'));
    this.home=pause;this.homeAnchor=pause.querySelector('.pause-links');
    this.dialog=make('section','controller-dialog');this.dialog.id='controller-dialog';this.dialog.hidden=true;this.dialog.setAttribute('role','dialog');this.dialog.setAttribute('aria-modal','true');this.dialog.setAttribute('aria-label','Controller settings');
    const panel=make('div','controller-dialog-inner'),close=make('button','controller-small-button','Back to the game');close.id='controller-settings-close';close.addEventListener('click',()=>this.closeSettings());
    this.dialogBody=make('div');panel.append(close,this.dialogBody);this.dialog.append(panel);document.body.append(this.dialog);
    const introOpen=make('button','quiet-button controller-intro-open','CONTROLLER SETTINGS');introOpen.id='controller-intro-open';introOpen.addEventListener('click',()=>this.openSettings());$('intro').querySelector('.intro-main').append(introOpen);
    this.menuHint=make('div','controller-menu-hint');this.menuHint.id='controller-menu-hint';this.menuHint.hidden=true;document.body.append(this.menuHint);
  }
  preference(key,label,min,max,step,format){
    const row=make('div','setting'),text=make('label','',label),value=make('span'),input=make('input');input.type='range';input.id='controller-'+key;input.min=min;input.max=max;input.step=step;text.htmlFor=input.id;text.append(value);
    input.addEventListener('input',()=>{this.core.configure({[key]:Number(input.value)});value.textContent=format(this.core.settings[key]);});
    this.controls[key]={input,value,format};row.append(text,input);this.section.append(row);
  }
  toggle(key,label){
    const row=make('div','setting toggle-setting'),text=make('label','',label),input=make('input');input.type='checkbox';input.id='controller-'+key;text.htmlFor=input.id;
    input.addEventListener('change',()=>{this.core.configure({[key]:input.checked});this.renderStatus(true);});this.controls[key]={input};row.append(text,input);this.section.append(row);
  }
  installHints(){
    const decorate=(node,control,native)=>{if(!node)return;node.dataset.gamepadControl=control;node.dataset.nativeHint=native??node.textContent;};
    const intro=$('intro').querySelectorAll('.intro-controls kbd');['move','look','jump'].forEach((key,i)=>decorate(intro[i],key));
    const footer=$('control-hint').querySelectorAll('kbd');['move','run','jump','stomp','look','grow'].forEach((key,i)=>decorate(footer[i],key));
    for(const [id,action] of [['size-grow','grow'],['size-hold','hold'],['size-shrink','shrink'],['combat-punch','punch'],['combat-block','block'],['combat-dodge','dodge'],['photo-toggle','photo']])decorate($(id)?.querySelector('kbd'),action);
    for(const [id,control] of [['begin','confirm'],['resume','confirm'],['respawn','confirm']]){
      const hint=make('kbd','controller-button-hint');decorate(hint,control,'');$(id).append(hint);
    }
    const pauseHint=make('span');pauseHint.id='controller-pause-hint';const key=make('kbd');decorate(key,'pause','');pauseHint.append(key,document.createTextNode('Pause'));$('control-hint').append(pauseHint);
    this.pauseNote=$('pause').querySelector('.pause-note');this.nativePauseNote=this.pauseNote.innerHTML;
  }
  notify(message){
    this.toast.textContent=message;this.toast.hidden=false;clearTimeout(this.toastTimer);this.toastTimer=setTimeout(()=>this.toast.hidden=true,5000);
  }
  useGamepad(){
    if(this.mode==='gamepad')return;
    this.mode='gamepad';document.documentElement.dataset.inputMode='gamepad';this.direction='';this.contextKey='';this.game?.inputModeChanged('gamepad');this.renderHints(true);
  }
  useNative(mode){
    this.nativeMode=mode;
    if(this.mode===mode)return;
    if(this.mode==='gamepad'){this.core.suppressHeld();this.sprint=false;this.jumpDown=false;this.rockJump=false;}
    this.mode=mode;document.documentElement.dataset.inputMode=mode;this.unmarkFocus();this.direction='';this.game?.inputModeChanged(mode);this.renderHints(true);
  }
  releaseGameplay(){this.sprint=false;this.jumpDown=false;this.rockJump=false;this.core.suppressHeld();this.core.stopVibration();}
  renderSettings(){
    for(const [key,control] of Object.entries(this.controls)){const value=this.core.settings[key];if(control.input.type==='checkbox')control.input.checked=value;else{control.input.value=value;control.value.textContent=control.format(value);}}
    for(const [axis,select] of Object.entries(this.axisSelects)){
      const value=this.core.axes[axis],count=Math.max(4,this.core.pad?.axes?.length||0);select.replaceChildren();
      for(let i=-1;i<Math.min(16,count);i++){const option=make('option','',i<0?'Not used':'Axis '+(i+1));option.value=i;select.append(option);}select.value=value;select.disabled=!this.core.pad;
    }
    this.renderMappings();this.renderStatus(true);
  }
  renderMappings(){
    for(const [action,button] of Object.entries(this.mappingButtons)){const label=buttonLabel(this.core.bindings[action],this.core.family);button.textContent=label;button.disabled=!this.core.pad;button.setAttribute('aria-label','Change '+ACTION_NAMES[action]+' binding, currently '+label);}
    this.fixedMappings.textContent='Left stick: move · Right stick: look · '+buttonLabel(9,this.core.family)+': pause · '+buttonLabel(8,this.core.family)+': controller settings. Menus: '+buttonLabel(0,this.core.family)+' select, '+buttonLabel(1,this.core.family)+' back.';
  }
  renderStatus(force=false){
    const pad=this.core.pad,key=[pad?.id,pad?.mapping,this.core.supported,!!this.core.accessError,this.core.canVibrate,this.core.settings.vibration,!!this.game?.isPhoto()].join('|');
    this.badge.dataset.playing=String(!!this.game?.isPlaying());
    if(!force&&key===this.statusKey)return;this.statusKey=key;
    this.status.textContent=!this.core.supported?'This browser does not provide controller access.':this.core.accessError?'Controller access is unavailable here. Try the public HTTPS game link.':pad?controllerName(pad)+' connected':'No controller detected. Press a button on your controller.';
    this.device.textContent=pad?.id||'Chrome, Edge, Firefox and Safari expose compatible controllers through their gamepad support.';
    this.vibrationStatus.textContent=this.core.canVibrate?'Vibration available.':'Vibration is not available from this controller or browser.';
    this.testVibration.disabled=!this.core.canVibrate||!this.core.settings.vibration;
    this.badge.hidden=!pad||!!this.game?.isPhoto();this.badge.textContent='◉ '+controllerName(pad);this.badge.dataset.family=this.core.family;
  }
  renderHints(force=false){
    const key=[this.mode,this.core.family,this.revision,!!this.game?.isPhoto()].join('|');if(!force&&key===this.hintsKey)return;this.hintsKey=key;
    const pad=this.mode==='gamepad',family=this.core.family;
    for(const node of document.querySelectorAll('[data-gamepad-control]')){
      const control=node.dataset.gamepadControl,native=node.dataset.nativeHint;
      let label;
      if(control==='move')label='L stick';else if(control==='look')label='R stick';else if(control==='pause')label=buttonLabel(9,family);else if(control==='confirm')label=buttonLabel(0,family);else label=buttonLabel(this.core.bindings[control],family);
      node.textContent=pad?label:native;node.hidden=!pad&&!native;node.dataset.family=pad?family:'';node.dataset.padButton=String(this.core.bindings[control]??(control==='confirm'?0:-1));
    }
    if(this.game?.targetLock){
      const lock=$('target-lock'),next=$('target-next');
      const chord=buttonLabel(this.core.bindings.block,family)+'+';
      lock.querySelector('kbd').textContent=pad?chord+buttonLabel(this.core.bindings.cameraReset,family):'L';
      next.querySelector('kbd').textContent=pad?chord+buttonLabel(this.core.bindings.rival,family):'K';
    }
    $('controller-pause-hint').hidden=!pad;
    $('pause-toggle').title=pad?'Pause · '+buttonLabel(9,family):'Pause · Esc';
    if(pad){this.pauseNote.textContent='Left stick moves. Right stick looks. '+buttonLabel(this.core.bindings.grow,family)+' grows; '+buttonLabel(this.core.bindings.hold,family)+' holds your size; '+buttonLabel(this.core.bindings.shrink,family)+' shrinks.';$('photo-note').textContent='Press '+buttonLabel(this.core.bindings.photo,family)+' to restore the controls.';}
    else{this.pauseNote.innerHTML=this.nativePauseNote;$('photo-note').textContent=this.mode==='touch'?'Tap here to restore the controls.':'Press H to bring the world’s story back.';}
  }
  openSettings(){
    if(this.game?.isPlaying()){
      this.game.pause(true);this.contextKey='pause';this.focus(this.controls.lookSensitivity.input);
    }else{
      this.returnFocus=document.activeElement;this.dialogBody.append(this.section);this.dialog.hidden=false;this.contextKey='settings';this.focus(this.controls.lookSensitivity.input);
    }
    this.releaseGameplay();
  }
  closeSettings(){this.cancelRemap();this.dialog.hidden=true;this.home.insertBefore(this.section,this.homeAnchor);this.contextKey='';if(visible(this.returnFocus)&&this.returnFocus.matches(controls))this.focus(this.returnFocus);}
  startRemap(action){
    if(!this.core.pad)return;this.remapping=action;this.core.suppressHeld();this.remapNote.hidden=false;
    this.remapNote.textContent='Press a new button for '+ACTION_NAMES[action]+'. '+buttonLabel(9,this.core.family)+' or Escape cancels.';this.notify(this.remapNote.textContent);
  }
  cancelRemap(){if(!this.remapping)return;const button=this.mappingButtons[this.remapping];this.remapping=null;this.remapNote.hidden=true;this.core.suppressHeld();if(visible(button))this.focus(button);}
  openKeyboard(input){
    if(this.keyboard)return;
    const overlay=make('section','controller-dialog controller-keyboard');overlay.id='controller-keyboard';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Edit explorer name');
    const panel=make('div','controller-dialog-inner'),title=make('h3','','YOUR EXPLORER NAME'),preview=make('output','controller-name-preview',input.value),grid=make('div','controller-key-grid');
    this.keyboard={overlay,input,value:input.value,preview,original:input.value};panel.append(title,preview,grid);
    for(const key of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'){
      const button=make('button','controller-key',key);button.dataset.key=key;button.addEventListener('click',()=>this.editName(key));grid.append(button);
    }
    for(const [text,key] of [['Space',' '],['Backspace','delete'],['Clear','clear'],['Done','done'],['Cancel','cancel']]){
      const button=make('button','controller-key controller-key-wide',text);button.dataset.key=key;button.addEventListener('click',()=>this.editName(key));grid.append(button);
    }
    overlay.append(panel);document.body.append(overlay);this.core.suppressHeld();this.contextKey='keyboard';this.focus(grid.firstElementChild);
  }
  editName(key){
    const keyboard=this.keyboard;if(!keyboard)return;
    if(key==='done')return this.closeKeyboard(true);if(key==='cancel')return this.closeKeyboard(false);
    keyboard.value=key==='clear'?'':key==='delete'?keyboard.value.slice(0,-1):(keyboard.value+key).slice(0,keyboard.input.maxLength||18);keyboard.preview.textContent=keyboard.value||'Choose a name';
  }
  closeKeyboard(save){
    const keyboard=this.keyboard;if(!keyboard)return;if(save){keyboard.input.value=keyboard.value;keyboard.input.dispatchEvent(new Event('input',{bubbles:true}));}
    this.keyboard=null;keyboard.overlay.remove();this.core.suppressHeld();this.contextKey='';this.focus(keyboard.input);
  }
  context(){
    if(this.keyboard)return {key:'keyboard',root:this.keyboard.overlay};
    if(!this.dialog.hidden)return {key:'settings',root:this.dialog};
    if(!$('error').hidden)return {key:'error',root:$('error')};
    if(!$('loading').hidden)return {key:'loading',root:$('loading')};
    if(this.game?.isDead())return {key:'defeat',root:$('defeat')};
    if(this.game?.isPaused())return {key:'pause',root:$('pause')};
    if(this.game?.isPlaying())return {key:'gameplay',root:null};
    return {key:'intro',root:$('intro')};
  }
  items(root){return root?[...root.querySelectorAll(controls)].filter(node=>visible(node)&&!node.matches('.wordmark')):[];}
  unmarkFocus(){this.focused?.classList.remove('controller-focus');this.focused=null;}
  markFocus(node){if(this.focused===node)return;this.unmarkFocus();if(node instanceof HTMLElement){this.focused=node;node.classList.add('controller-focus');}}
  focus(node){if(!node||!visible(node)||node.disabled)return;node.focus({preventScroll:true});node.scrollIntoView({block:'nearest',inline:'nearest',behavior:'auto'});if(this.mode==='gamepad')this.markFocus(node);}
  ensureFocus(scope){
    const items=this.items(scope.root);this.contextKey=scope.key;
    if(!items.includes(document.activeElement)){
      const preferred=scope.key==='intro'?$('begin'):scope.key==='pause'?$('resume'):scope.key==='defeat'?$('respawn'):null;
      this.focus(items.includes(preferred)?preferred:items[0]);
    }
    return items;
  }
  adjust(node,direction,multiplier=1){
    if(node?.matches('input[type="range"]')){
      const step=Number(node.dataset.controllerStep)||Number(node.step)||1,min=Number(node.min)||0,max=Number(node.max)||100;
      node.value=String(Math.max(min,Math.min(max,Number(node.value)+direction*step*multiplier)));node.dispatchEvent(new Event('input',{bubbles:true}));return true;
    }
    if(node?.tagName==='SELECT'){const next=Math.max(0,Math.min(node.options.length-1,node.selectedIndex+direction));if(next!==node.selectedIndex){node.selectedIndex=next;node.dispatchEvent(new Event('change',{bubbles:true}));}return true;}
    if(node?.matches('input[type="checkbox"]')){node.checked=direction>0;node.dispatchEvent(new Event('change',{bubbles:true}));return true;}
    return false;
  }
  moveFocus(direction,items){
    const node=document.activeElement;
    if((direction==='left'||direction==='right')&&this.adjust(node,direction==='right'?1:-1))return;
    const index=items.indexOf(node);if(!items.length)return;
    if(this.keyboard&&index>=0){
      const a=node.getBoundingClientRect(),x=a.x+a.width/2,y=a.y+a.height/2;
      const candidates=items.filter(item=>item!==node).map(item=>{const b=item.getBoundingClientRect(),dx=b.x+b.width/2-x,dy=b.y+b.height/2-y;return {item,dx,dy};}).filter(p=>direction==='left'?p.dx< -2&&Math.abs(p.dy)<a.height:direction==='right'?p.dx>2&&Math.abs(p.dy)<a.height:direction==='up'?p.dy< -2: p.dy>2);
      candidates.sort((a,b)=>direction==='left'||direction==='right'?Math.abs(a.dx)-Math.abs(b.dx):Math.abs(a.dy)+Math.abs(a.dx)*2-Math.abs(b.dy)-Math.abs(b.dx)*2);
      if(candidates.length){this.focus(candidates[0].item);return;}
    }
    const change=direction==='up'||direction==='left'?-1:1;this.focus(items[(index+change+items.length)%items.length]);
  }
  confirm(node){
    if(!node)return;
    if(node.matches('input[type="text"],input:not([type]),textarea'))return this.openKeyboard(node);
    if(node.tagName==='SELECT')return this.adjust(node,1);
    if(node.matches('input[type="range"]'))return;
    node.click();node.classList.add('controller-pressed');setTimeout(()=>node.classList.remove('controller-pressed'),130);
  }
  menu(scope,now,dt,snapshot){
    const items=this.ensureFocus(scope);
    if(snapshot.pressed.includes(1)){if(this.keyboard)this.closeKeyboard(false);else if(!this.dialog.hidden)this.closeSettings();else if(scope.key==='pause')this.game.pause(false);return;}
    if(snapshot.pressed.includes(0))this.confirm(document.activeElement);
    const x=snapshot.left.x,y=snapshot.left.y;
    const direction=snapshot.buttons[12]?'up':snapshot.buttons[13]?'down':snapshot.buttons[14]?'left':snapshot.buttons[15]?'right':Math.max(Math.abs(x),Math.abs(y))<.4?'':Math.abs(x)>Math.abs(y)?x>0?'right':'left':y>0?'down':'up';
    if(direction!==this.direction){this.direction=direction;this.nextMove=now+320;if(direction)this.moveFocus(direction,items);}
    else if(direction&&now>=this.nextMove){this.nextMove=now+110;this.moveFocus(direction,items);}
    if(snapshot.pressed.includes(4)||snapshot.pressed.includes(5)){
      const direction=snapshot.pressed.includes(5)?1:-1;
      if(!this.adjust(document.activeElement,direction,10)){const scroll=scope.root?.querySelector('.pause-inner,.controller-dialog-inner')||scope.root;scroll?.scrollBy({top:direction*240,behavior:'auto'});}
    }
    if(Math.abs(snapshot.right.y)>.2){const scroll=scope.root?.querySelector('.pause-inner,.controller-dialog-inner')||scope.root;if(scroll)scroll.scrollTop+=snapshot.right.y*dt*500;}
  }
  update(now,dt){
    if(this.suspended)return;
    const snapshot=this.core.poll();this.renderStatus();this.renderHints();
    if(this.mode!=='gamepad'){this.menuHint.hidden=true;return;}
    if(this.remapping){
      this.menuHint.hidden=true;
      if(snapshot.pressed.includes(9)){this.cancelRemap();return;}
      const index=snapshot.pressed.find(index=>![8,9,16].includes(index));
      if(index!==undefined){const action=this.remapping;if(this.core.bind(action,index)){this.remapping=null;this.remapNote.hidden=true;this.revision++;this.renderMappings();this.renderHints(true);this.notify(ACTION_NAMES[action]+' is now '+buttonLabel(index,this.core.family)+'.');this.focus(this.mappingButtons[action]);}}
      return;
    }
    const scope=this.context();this.menuHint.hidden=scope.key==='gameplay'||scope.key==='loading';
    this.menuHint.textContent='↑ ↓ Navigate · ← → Adjust · '+buttonLabel(0,this.core.family)+' Select · '+buttonLabel(1,this.core.family)+' Back';
    if(snapshot.pressed.includes(9)){
      if(this.keyboard)this.closeKeyboard(true);else if(!this.dialog.hidden)this.closeSettings();else if(this.game?.isPlaying())this.game.pause(!this.game.isPaused());else if(scope.key==='intro'&&!$('begin').disabled)$('begin').click();
      return;
    }
    if(snapshot.pressed.includes(8)&&!this.keyboard&&scope.key!=='error'){this.openSettings();return;}
    if(scope.key!=='gameplay'){this.menu(scope,now,dt,snapshot);return;}
    this.contextKey='gameplay';this.unmarkFocus();this.direction='';
    if(this.game?.isDead())return;
    for(const mode of ['grow','hold','shrink'])if(this.core.pressed(mode))this.game.size(mode);
    if(this.core.pressed('run'))this.sprint=!this.sprint;
    if(this.core.pressed('rival'))this.game.targetLock?.('next');
    if(this.core.pressed('photo'))this.game.photo();
    if(this.core.pressed('cameraReset')){if(this.core.down('block')&&this.game.targetLock)this.game.targetLock('toggle');else this.game.centerCamera();}
    this.game.look(snapshot.right.x,snapshot.right.y*(this.core.settings.invertY?-1:1),dt,this.core.settings.lookSensitivity);
    const zoom=Number(this.core.down('zoomIn'))-Number(this.core.down('zoomOut'));if(zoom)this.game.zoom(zoom,dt);
    // Continuous axes are sampled by the local game loop. Only button
    // edges need immediate delivery so short actions reach the server.
    if(snapshot.pressed.length||snapshot.released.length)this.game.inputChanged();
  }
  getInput(){
    if(this.mode!=='gamepad'||this.suspended||!this.game?.isPlaying()||this.game.isPaused()||this.game.isDead())return null;
    const snapshot=this.core.snapshot;
    const block=this.core.down('block'),jump=this.core.down('jump');
    if(jump&&!this.jumpDown)this.rockJump=block&&this.game.canRock();
    if(!jump)this.rockJump=false;
    this.jumpDown=jump;
    return {forward:-snapshot.left.y,right:snapshot.left.x,run:this.sprint,jump:jump&&!this.rockJump,stomp:this.core.down('stomp'),punch:this.core.down('punch'),block,dodge:this.core.down('dodge'),grow:this.core.down('grow'),shrink:this.core.down('shrink'),rock:this.rockJump};
  }
  vibrate(strength,duration){if(this.mode==='gamepad'&&!this.suspended)return this.core.vibrate(strength,duration);return Promise.resolve(false);}
}

export const controller=new ControllerSupport();
window.__colossusController=controller;
