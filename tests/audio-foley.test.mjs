import test from 'node:test';
import assert from 'node:assert/strict';
import {FOLEY_KINDS,SAMPLE_RATE,nextTake,renderFoley,renderInstrument,sizeTier} from '../src/audio-foley.js';
const peak=x=>x.reduce((m,v)=>Math.max(m,Math.abs(v)),0);
test('four non-repeating takes per shuffle bag, including refill boundary',()=>{
 const bags=new Map(),seq=Array.from({length:100},()=>nextTake(bags,'grass:2',()=>.24));
 for(let i=1;i<seq.length;i++)assert.notEqual(seq[i],seq[i-1]);
 for(let i=0;i<100;i+=4)assert.equal(new Set(seq.slice(i,i+4)).size,4);
});
test('deterministic, varied, clean foley waveforms for each surface, size and common action',()=>{
 assert.deepEqual([1.8,10,60].map(sizeTier),[0,1,2]);
 const a=renderFoley('step','grass',0,1);assert.deepEqual(a,renderFoley('step','grass',0,1));assert.notDeepEqual(a,renderFoley('step','grass',0,2));
 for(const surface of ['grass','water','sand','stone','snow'])for(let tier=0;tier<3;tier++)for(let take=0;take<4;take++){
  const d=renderFoley('step',surface,tier,take);assert.ok(d.every(Number.isFinite));assert.equal(d[0],0);assert.equal(d.at(-1),0);assert.ok(peak(d)>.2&&peak(d)<.79);
 }
 for(const kind of FOLEY_KINDS){const d=renderFoley(kind,'stone',2,3);assert.ok(peak(d)>.2&&peak(d)<.79);assert.ok(d.length<=SAMPLE_RATE);assert.equal(d.at(-1),0)}
});
test('impact hierarchy has stronger transients than movement; music instruments are finite and tapered',()=>{
 assert.ok(peak(renderFoley('stomp','stone',2))>peak(renderFoley('step','stone',2)));
 assert.ok(peak(renderFoley('heavy','stone',2))>peak(renderFoley('whiff','stone',2)));
 for(const name of ['bow','pluck','drum']){const d=renderInstrument(name,48,1);assert.ok(d.every(Number.isFinite));assert.ok(peak(d)>.05&&peak(d)<.8);assert.ok(Math.abs(d.at(-1))<.001)}
});
