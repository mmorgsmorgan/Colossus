import {generateTerrain} from './terrain.js';
import {generateAnatomy} from './anatomy.js';
self.onmessage=({data})=>{
  try{
    const world=generateTerrain(data.seed??7,.33,(message)=>self.postMessage({type:'progress',message}));
    const anatomy=generateAnatomy(message=>self.postMessage({type:'progress',message}));
    const lowAnatomy=generateAnatomy(()=>{},'low');
    self.postMessage({type:'ready',world,anatomy,lowAnatomy},[world.heights.buffer,world.materials.buffer,world.deformation.buffer,...Object.values(anatomy).map(value=>value.buffer),...Object.values(lowAnatomy).map(value=>value.buffer)]);
  }catch(error){self.postMessage({type:'error',message:error.message});}
};
