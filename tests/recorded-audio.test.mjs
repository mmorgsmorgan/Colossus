import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {RECORDED_ASSETS} from '../src/recorded-assets.js';
import {recordedLayers,recordedStepSurface,chooseRecordedTake,loadRecordedAssets} from '../src/recorded-audio.js';
test('all runtime audio files have a CC0 source, documented source and verified output hashes, and valid measurements',()=>{
 const root=new URL('../',import.meta.url),rows=JSON.parse(readFileSync(new URL('audio-sources/processed-manifest.json',root)));
 for(const row of rows){
  assert.equal(row.source.license,'CC0 1.0 Universal');assert.match(row.source.source,/^https:\/\/freesound\.org\/people\//);assert.match(row.source.download,/^https:\/\/cdn\.freesound\.org\/previews\//);
  assert.match(row.source.sha256,/^[a-f0-9]{64}$/);
  assert.equal(RECORDED_ASSETS[row.key].length,row.outputs.length);
  for(const [i,o] of row.outputs.entries()){const b=readFileSync(new URL(RECORDED_ASSETS[row.key][i]));assert.equal(createHash('sha256').update(b).digest('hex'),o.sha256);assert.ok(o.peakDbFS<=-1&&o.duration>.04)}
 }
 assert.ok(rows.length>=15);
});
test('material and size selection uses actual sample families, never synthesized fallback',()=>{
 assert.deepEqual([0,4,6,10,13,15].map(m=>recordedStepSurface(m)),['water','sand','grass','gravel','stone','snow']);
 const a=recordedLayers('step','grass',1.8),b=recordedLayers('step','grass',60);assert.equal(a[0].key,'grass');assert.ok(b[0].rate<a[0].rate);assert.equal(b[1].key,'rumble');
 for(const kind of ['step','punch','heavy','guard','shield','dodge','whiff','throw','lift','grab','jump','landing','rock','stomp','fall','collision','ultimate-warning-stone','ultimate-release-mist','omen'])
 for(const l of recordedLayers(kind,'stone',30,{broken:['building']}))assert.ok(RECORDED_ASSETS[l.key],kind+' '+l.key);
 assert.deepEqual(recordedLayers('reward','grass',2),[]);
});
test('variable take counts shuffle without immediate repeats',()=>{
 const bags=new Map();for(const size of [2,3,4]){const seq=Array.from({length:60},()=>chooseRecordedTake(bags,'k'+size,size,()=>.2));for(let i=1;i<seq.length;i++)assert.notEqual(seq[i],seq[i-1]);for(let i=0;i<seq.length-size;i+=size)assert.equal(new Set(seq.slice(i,i+size)).size,size)}
});
test('local decode failure reports missing key and does not synthesize',async()=>{
 const ready=[],fail=[];const ctx={decodeAudioData:async a=>({length:a.byteLength})};
 await loadRecordedAssets(ctx,{assets:{stone:['ok','bad']},fetcher:async u=>({ok:u==='ok',status:404,arrayBuffer:async()=>new ArrayBuffer(8)}),onKey:(...x)=>ready.push(x),onError:(...x)=>fail.push(x)});
 assert.equal(ready.length,1);assert.equal(fail.length,1);
});
