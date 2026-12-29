import {RECORDED_ASSETS} from './recorded-assets.js';
export const RECORDED_LOOP_KEYS=['wind','surf','music'];
export function recordedStepSurface(material,water=false){return water||material<4?'water':material<6?'sand':material<9?'grass':material<13?'gravel':material<15?'stone':'snow'}
export function recordedLayers(kind,surface,height,event={}){
 const giant=height>=24, titan=height>=6;
 const body=titan?(giant?.65:.83):1, take=(key,level=1,rate=body)=>({key,level,rate});
 if(kind==='step')return [take(surface,.85,body),...(giant?[take('rumble',.14,.84)]:[])];
 if(kind==='punch'||kind==='heavy')return [take('punch',kind==='heavy'?1:.82,body),...(kind==='heavy'?[take('fabric',.24,.77)]:[])];
 if(kind==='guard'||kind==='shield')return [take('fabric',.70,kind==='shield'?1.12:.92),take('punch',.25,.94)];
 if(kind==='whiff'||kind==='heavyWhiff'||kind==='dodge'||kind==='throw')return [take('whoosh',kind==='throw'?.85:.64,body),...(kind==='dodge'?[take('cloth',.24,1.12)]:[])];
 if(kind==='lift')return [take('stone-lift',.86,body),take('cloth',.13,1)];
 if(kind==='grab')return [take('cloth',.72,body),take('fabric',.24,body)];
 if(kind==='jump')return [take('jump',.42,body)];
 if(kind==='landing')return [take(surface==='water'?'water':'landing',.86,body),...(giant?[take('rumble',.55,.82)]:[])];
 if(kind==='rock')return [take('debris',1,body),take('landing',.6,body)];
 if(kind==='stomp'||kind==='fall'||kind==='collision')return [take(surface==='water'?'water':'landing',.95,body),...(titan?[take('rumble',giant?.83:.38,.77)]:[]),...(kind==='collision'||event.broken?.length?[take('debris',.90,.79)]:[])];
 if(kind.startsWith('ultimate-warning-'))return [take('rumble',.75,.74)];
 if(kind.startsWith('ultimate-release-'))return [take('landing',1,.6),take('rumble',1,.67),take('debris',.78,.76)];
 if(kind==='omen')return [take('rumble',.37,.72)];
 // No synthetic pings or unverified substitute for magic/rewards.
 return [];
}
export function chooseRecordedTake(bags,key,length,random=Math.random){
 if(length<=1)return 0;
 let bag=bags.get(key)||{remaining:[],last:-1};
 if(!bag.remaining.length){bag.remaining=Array.from({length},(_,i)=>i);for(let i=length-1;i>0;i--){const j=Math.floor(random()*(i+1));[bag.remaining[i],bag.remaining[j]]=[bag.remaining[j],bag.remaining[i]]}
  if(bag.remaining.at(-1)===bag.last)[bag.remaining[0],bag.remaining[length-1]]=[bag.remaining[length-1],bag.remaining[0]];
 }
 bag.last=bag.remaining.pop();bags.set(key,bag);return bag.last;
}
export async function loadRecordedAssets(ctx,{onKey=()=>{},onError=()=>{},assets=RECORDED_ASSETS,fetcher=globalThis.fetch}={}){
 // Browser downloads only bundled local project assets, never provider sites.
 // First variant of each movement/contact bank is loaded before alternatives.
 if(typeof ctx.decodeAudioData!=='function'||typeof fetcher!=='function')return;
 const queue=Object.entries(assets).flatMap(([key,urls])=>urls.map((url,i)=>({key,url,i}))).sort((a,b)=>a.i-b.i);
 let cursor=0;const work=async()=>{while(cursor<queue.length){const {key,url,i}=queue[cursor++];try{const response=await fetcher(url);if(!response.ok)throw Error('HTTP '+response.status);const data=await ctx.decodeAudioData(await response.arrayBuffer());if(data.length>0)onKey(key,i,data);else throw Error('empty audio buffer')}catch(error){onError(key,error)}}};
 await Promise.all(Array.from({length:Math.min(4,queue.length)},work));
}
