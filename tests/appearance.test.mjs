import test from 'node:test';
import assert from 'node:assert/strict';
import {surfaceAppearance,FUR_COLOR,SKIN_COLOR} from '../src/appearance.js';

test('the unclothed coat covers torso, hips and legs; only face, hands and feet expose blue skin',()=>{
  const points=[[0,1.67,.085],[.33,.75,0],[.095,.06,.05],[.29,1.1,0],[.095,.5,0],[0,1.3,.1],[0,1.66,-.08],[.095,.80,0],[0,.86,.10],[.095,.73,-.06]];
  const positions=new Float32Array(points.flat()),before=positions.slice();
  const result=surfaceAppearance(positions);
  for(let i=0;i<points.length;i++){
    const expected=i<3?SKIN_COLOR:FUR_COLOR;
    for(let c=0;c<3;c++)assert.ok(Math.abs(result.colors[i*3+c]-expected[c])<1e-6);
    assert.equal(result.fur[i],i<3?0:1);
  }
  assert.deepEqual(positions,before,'Appearance does not change positions');
});
