import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {generateAnatomy} from '../src/anatomy.js';
import {createCharacter,installAnatomy} from '../src/character.js';
import {TITAN_FORMS,titanVariantFor,visualTitanVariant} from '../src/titan-form-appearance.js';

test('four regular forms have unique coat, skin and accent palettes with valid identity fallback',()=>{
  assert.equal(Object.keys(TITAN_FORMS).length,4);
  for(const key of ['coat','skin','face','muzzle','accent','signal'])assert.equal(new Set(Object.values(TITAN_FORMS).map(s=>s[key])).size,4);
  for(const form of Object.keys(TITAN_FORMS)){
    assert.equal(titanVariantFor({regularForm:form,undyingVariant:'shadow'}),form);
    assert.equal(titanVariantFor({undyingVariant:form}),form);
  }
  assert.equal(visualTitanVariant('invalid'),'yeti');assert.equal(visualTitanVariant('bone'),'bone');assert.equal(titanVariantFor({}),'yeti');
});
test('switching variants keeps rig/skin/coat geometry, finite three-accent budget and shader palette isolation',()=>{
  const gradient={addColorStop(){}};
  const context={fillRect(){},beginPath(){},moveTo(){},quadraticCurveTo(){},stroke(){},createLinearGradient(){return gradient;}};
  globalThis.document={createElement:()=>({getContext:()=>context})};
  const anatomy=generateAnatomy(()=>{},'low');installAnatomy(anatomy,anatomy);
  const model=createCharacter(0,'yeti'),skin=model.skin.geometry,coat=model.coat.geometry,bones=model.bones.slice();
  const accents=()=>{const found=[];model.root.traverse(o=>{if(o.name==='regular-titan-accent')found.push(o);});return found;};
  assert.equal(accents().length,0);
  for(const [name,spec] of Object.entries(TITAN_FORMS)){
    model.setVariant(name);assert.equal(model.variant,name);
    assert.equal(model.skin.geometry,skin);assert.equal(model.coat.geometry,coat);assert.deepEqual(model.bones,bones);
    assert.equal(model.coat.material.color.getHexString(),new THREE.Color(spec.coat).getHexString());
    assert.equal(accents().length,3);
    for(const accent of accents()){
      assert.ok(accent.geometry.attributes.position.array.every(Number.isFinite));
      assert.ok(accent.position.toArray().every(Number.isFinite));assert.ok(accent.scale.toArray().every(v=>v>0&&Number.isFinite(v)));
    }
    const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <map_fragment>\n#include <color_fragment>\n#include <opaque_fragment>'};
    model.skin.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uRegularSkin.value.getHexString(),new THREE.Color(spec.skin).getHexString());
    assert.equal(shader.uniforms.uRegularCoat.value.getHexString(),new THREE.Color(spec.coat).getHexString());
    assert.match(shader.fragmentShader,/mix\(uRegularSkin,uRegularCoat/);
  }
  model.setVariant('bone');assert.equal(accents().length,0);
  model.setVariant('yeti');assert.equal(accents().length,0);assert.equal(model.skin.geometry,skin);
  model.setQuality('low');assert.ok(model.skin.geometry.attributes.position.array.every(Number.isFinite));model.dispose();
});
