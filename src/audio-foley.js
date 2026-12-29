// Original authored sample models. Deterministic and offline-renderable.
// The game's audio skills' shuffled-take, transient/body/tail and small-speaker
// principles are applied here, with no third-party recordings or music.
export const SAMPLE_RATE=24000;
export const FOLEY_KINDS=new Set(['step','landing','stomp','fall','rock','collision','punch','heavy','guard','shield','whiff','heavyWhiff','dodge','throw','lift','grab','jump']);
const TAU=Math.PI*2,clamp=(a,b,c)=>Math.max(b,Math.min(c,a));
function rng(seed){let a=seed|0;return()=>{a^=a<<13;a^=a>>>17;a^=a<<5;return (a>>>0)/4294967296}}
function hash(s){let n=2166136261;for(const c of s)n=Math.imul(n^c.charCodeAt(0),16777619);return n}
export const sizeTier=h=>h<6?0:h<24?1:2;
export function nextTake(bags,key,random=Math.random){
 let b=bags.get(key);if(!b)b={remaining:[],last:-1};
 if(!b.remaining.length){b.remaining=[0,1,2,3];for(let i=3;i>0;i--){const j=Math.floor(random()*(i+1));[b.remaining[i],b.remaining[j]]=[b.remaining[j],b.remaining[i]]}
  if(b.remaining.at(-1)===b.last)[b.remaining[0],b.remaining[3]]=[b.remaining[3],b.remaining[0]];}
 b.last=b.remaining.pop();bags.set(key,b);return b.last;
}
function normalize(out,target=.64){
 let peak=0;for(const x of out)peak=Math.max(peak,Math.abs(x));const gain=target/Math.max(.001,peak);
 const n=out.length,fade=Math.min(240,n/4|0);for(let i=0;i<n;i++)out[i]=Math.tanh(out[i]*gain)*Math.min(1,i/8,(n-1-i)/fade);out[0]=0;out[n-1]=0;return out;
}
function noiseTrack(out,seed,{delay=0,decay=.10,amp=.2,low=110,high=1200,attack=.001,shape='decay'}={}){
 const rand=rng(seed),n=out.length,i0=Math.floor(delay*SAMPLE_RATE);
 const a=1-Math.exp(-TAU*low/SAMPLE_RATE),b=1-Math.exp(-TAU*high/SAMPLE_RATE);let slow=0,fast=0;
 for(let i=i0;i<n;i++){const t=(i-i0)/SAMPLE_RATE,x=rand()*2-1;slow+=(x-slow)*a;fast+=(x-fast)*b;
  const env=(1-Math.exp(-t/attack))*Math.exp(-t/decay)*(shape==='swell'?Math.min(1,t/.09):1);
  out[i]+=(fast-slow)*env*amp;}
}
function ring(out,{delay=0,freq=120,decay=.1,amp=.25,inharmonic=1.73,drop=.25}={}){
 const i0=Math.floor(delay*SAMPLE_RATE);let phase=0;
 for(let i=i0;i<out.length;i++){const t=(i-i0)/SAMPLE_RATE;phase+=TAU*freq*(1-drop*(1-Math.exp(-t/.085)))/SAMPLE_RATE;
  const env=Math.min(1,t/.002)*Math.exp(-t/decay);
  out[i]+=amp*env*(Math.sin(phase)+.26*Math.sin(phase*inharmonic)*Math.exp(-t/.055)+.14*Math.sin(phase*2.47)*Math.exp(-t/.035));}
}
function grains(out,rand,seed,{count=6,start=.01,span=.16,decay=.018,amp=.2,low=200,high=2200}={}){
 for(let j=0;j<count;j++){const delay=start+rand()*span;noiseTrack(out,seed+j*199,{delay,decay:decay*(.6+rand()*.8),amp:amp*(.38+rand()*.62),low,high,attack:.0015});}
}
export function renderFoley(kind,surface='grass',tier=0,take=0){
 const seed=hash(kind+'/'+surface+'/'+tier+'/'+take),rand=rng(seed),big=tier/2,dur=kind==='step'?.19+big*.23:kind==='stomp'||kind==='fall'||kind==='rock'||kind==='landing'||kind==='collision'?.58+big*.35:kind==='lift'||kind==='grab'?.38:kind==='throw'||kind==='whiff'||kind==='heavyWhiff'||kind==='dodge'?.32:kind==='shield'||kind==='guard'?.33:.23+big*.12;
 const out=new Float32Array(Math.ceil(dur*SAMPLE_RATE)),variation=.94+rand()*.12;
 if(kind==='step'){
  ring(out,{freq:(145-big*70)*variation,decay:.032+big*.075,amp:.25+big*.26,drop:.32});
  noiseTrack(out,seed,{low:150,high:650,decay:.033+big*.055,amp:.36});
  if(surface==='water'){noiseTrack(out,seed+3,{low:260,high:2000,decay:.10+big*.045,amp:.44,attack:.008});grains(out,rand,seed+80,{count:8,start:.014,span:.14,decay:.023,amp:.28,low:500,high:2100});}
  else if(surface==='sand'){grains(out,rand,seed+80,{count:10,start:.001,span:.08+big*.09,decay:.026,amp:.18,low:400,high:1800});}
  else if(surface==='grass'){noiseTrack(out,seed+3,{low:560,high:2050,decay:.044,amp:.32,attack:.009});grains(out,rand,seed+80,{count:4,start:.004,span:.075,amp:.11,low:650,high:1700});}
  else if(surface==='snow'){grains(out,rand,seed+80,{count:14,start:.001,span:.12,decay:.013,amp:.20,low:600,high:2500});noiseTrack(out,seed+3,{low:460,high:1270,decay:.075,amp:.24});}
  else{ring(out,{delay:.006,freq:(440-big*165)*variation,decay:.022,amp:.18});grains(out,rand,seed+80,{count:4,start:.003,span:.055,amp:.27,low:540,high:1900});}
  return normalize(out,.43+big*.13);
 }
 if(['landing','stomp','fall','rock','collision'].includes(kind)){
  const mass=kind==='stomp'||kind==='fall'?1:.8;
  ring(out,{freq:(93-big*30)*variation,decay:.14+big*.11,amp:.48*mass,drop:.42});ring(out,{freq:(196-big*66)*variation,decay:.075+big*.035,amp:.31,delay:.003,drop:.28});
  noiseTrack(out,seed,{low:65,high:720,decay:.15+big*.09,amp:.73});
  noiseTrack(out,seed+7,{low:430,high:2200,decay:.033,amp:.51});
  const wet=surface==='water';grains(out,rand,seed+65,{count:wet?11:8,start:.05,span:.38+big*.20,decay:wet?.04:.023,amp:wet?.18:.32,low:wet?330:240,high:wet?2300:1600});
  if(wet)noiseTrack(out,seed+23,{low:350,high:2350,decay:.23,amp:.36,delay:.028,attack:.027});
  return normalize(out,kind==='collision'?.50:.78);
 }
 if(kind==='guard'||kind==='shield'){
  ring(out,{freq:(335+take*17)*variation,decay:.07,amp:.30,drop:.12,inharmonic:2.13});ring(out,{freq:118,decay:.085,amp:.25,drop:.28});
  noiseTrack(out,seed,{low:510,high:2300,decay:.045,amp:.49});
  if(kind==='shield')ring(out,{delay:.025,freq:515,decay:.05,amp:.12,inharmonic:1.54,drop:.08});
  return normalize(out,.59);
 }
 if(kind==='punch'||kind==='heavy'){
  const heavy=kind==='heavy';ring(out,{freq:(heavy?113:174)*variation,decay:heavy?.11:.054,amp:.41,drop:.34});
  ring(out,{freq:(heavy?238:305)*variation,decay:.041,amp:.16,drop:.38,delay:.004});
  noiseTrack(out,seed,{low:160,high:980,decay:.08,amp:.57});noiseTrack(out,seed+3,{low:650,high:2100,decay:.028,amp:.45});
  if(heavy)grains(out,rand,seed+221,{count:3,start:.023,span:.075,amp:.13,low:230,high:1200});
  return normalize(out,heavy?.72:.61);
 }
 if(kind==='lift'||kind==='grab'){
  noiseTrack(out,seed,{low:100,high:1050,decay:.12,amp:.40,attack:.016});grains(out,rand,seed+80,{count:6,start:.025,span:.18,decay:.022,amp:.32,low:260,high:1670});
  ring(out,{delay:.025,freq:135*variation,decay:.07,amp:.17,drop:.18});return normalize(out,.45);
 }
 // Air and cloth acceleration, rather than pitched electronic sweeps.
 noiseTrack(out,seed,{low:200,high:1200+take*130,decay:.09,amp:.7,attack:.024,shape:'swell'});
 noiseTrack(out,seed+4,{low:600,high:2050,decay:.035,amp:.22,attack:.018,delay:.045});
 if(kind==='jump')ring(out,{freq:128*variation,decay:.036,amp:.15});
 return normalize(out,kind==='heavyWhiff'||kind==='throw'?.40:.32);
}
export function renderInstrument(name,note,duration){
 const out=new Float32Array(Math.ceil(duration*SAMPLE_RATE)),f=440*2**((note-69)/12),seed=hash(name+note),rand=rng(seed);let phase=0;
 for(let i=0;i<out.length;i++){
  const t=i/SAMPLE_RATE,tail=clamp((duration-t)/(name==='bow'?.50:.12),0,1);
  phase+=TAU*f*(1+.0025*Math.sin(t*TAU*4.6))/SAMPLE_RATE;let x;
  if(name==='bow'){
   const e=Math.min(1,t/.6)*tail; x=(Math.sin(phase)+.42*Math.sin(phase*2.001)+.15*Math.sin(phase*3.004)+.06*Math.sin(phase*4.006))*e*(.91+.09*Math.sin(t*3.2))*.23;
  }else if(name==='drum'){
   const e=Math.min(1,t/.003)*Math.exp(-t/.12)*tail;x=(Math.sin(phase*(1-.09*Math.min(1,t/.16)))+.22*Math.sin(phase*2.13))*e*.55;
   x+=(rand()*2-1)*Math.exp(-t/.028)*.045;
  }else{
   const e=Math.min(1,t/.006)*Math.exp(-t/.38)*tail;x=(Math.sin(phase)+.31*Math.sin(phase*2.004)*Math.exp(-t/.23)+.18*Math.sin(phase*3.01)*Math.exp(-t/.15)+.055*Math.sin(phase*5.03)*Math.exp(-t/.05))*e*.38;
  }
  out[i]=x;
 }
 return out;
}
