import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const code=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
function fakePage(){
  const records=new Map(),fill={style:{}};
  const get=id=>{if(!records.has(id))records.set(id,{hidden:false,textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v;},querySelector(){return fill;}});return records.get(id);};
  let id=0,timeout;
  const window={addEventListener(){}};
  const document={getElementById:get,querySelector:()=>get('bar')};
  runInNewContext(code,{window,document,location:{origin:'http://localhost'},setTimeout(fn){timeout=fn;return ++id;},clearTimeout(){}});
  return {get,fill,loading:window.__colossusLoading,timeout:()=>timeout()};
}
test('status is static and both backgrounds reference the same local asset',()=>{
  assert.match(html,/<p id="load-status">Connecting to Sandbox<\/p>/);
  assert.doesNotMatch(main,/load-status.*textContent\s*=/);
  assert.doesNotMatch(code,/load-status.*textContent\s*=/);
  assert.match(html,/#app>#loading\{[^}]*colossus-faceoff\.webp/);
  assert.match(html,/#app>#intro\{[^}]*colossus-faceoff\.webp/);
  assert.match(html,/role="progressbar" aria-label="Sandbox loading progress"/);
  assert.match(html,/prefers-reduced-motion:reduce/);
});
test('bar advances monotonically across actual stages, never 100 until ready',()=>{
  const {get,fill,loading}=fakePage();
  loading.stage('Downloading graphics…');assert.equal(fill.style.width,'8%');
  loading.stage('Shaping islands · 3 of 6');assert.equal(fill.style.width,'21%');
  loading.stage('Building settlements…');assert.equal(fill.style.width,'57%');
  loading.stage('Shaping the archipelago…');assert.equal(fill.style.width,'57%');
  loading.stage('unknown stage');assert.equal(fill.style.width,'57%');
  loading.stage('Preparing your solo world…');assert.equal(fill.style.width,'96%');
  loading.ready();assert.equal(fill.style.width,'100%');assert.equal(get('bar').attrs['aria-valuenow'],'100');
});
test('stalled startup still reports exact internal stage and exposes retry error',()=>{
  const {get,loading,timeout}=fakePage();
  get('error').hidden=true;loading.stage('Growing forests…');timeout();
  assert.equal(get('loading').hidden,true);assert.equal(get('error').hidden,false);
  assert.match(get('error-detail').textContent,/Growing forests/);
  loading.ready();assert.equal(get('error').hidden,false);
  assert.match(html,/onclick="location.reload\(\)">Try again/);
});
