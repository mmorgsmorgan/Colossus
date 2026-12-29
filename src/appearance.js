const clamp=value=>Math.max(0,Math.min(1,value));
const smooth=(a,b,value)=>{const t=clamp((value-a)/(b-a));return t*t*(3-2*t);};
const linear=value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4;
export const FUR_COLOR=[242,244,245].map(v=>linear(v/255));
export const SKIN_COLOR=[83,148,206].map(v=>linear(v/255));
export function surfaceAppearance(positions) {
  const colors=new Float32Array(positions.length),fur=new Float32Array(positions.length/3);
  for(let i=0;i<fur.length;i++) {
    const x=positions[i*3],y=positions[i*3+1],z=positions[i*3+2];
    const frontFace=smooth(1.535,1.563,y)*(1-smooth(1.717,1.749,y))*smooth(-.025,.004,z);
    const ears=smooth(.085,.098,Math.abs(x))*smooth(1.6,1.62,y)*(1-smooth(1.70,1.73,y));
    const hands=smooth(.24,.27,Math.abs(x))*(1-smooth(.788,.802,y));
    const feet=1-smooth(.112,.13,y);
    const skin=clamp(Math.max(frontFace,ears,hands,feet));fur[i]=1-skin;
    for(let c=0;c<3;c++)colors[i*3+c]=FUR_COLOR[c]*(1-skin)+SKIN_COLOR[c]*skin;
  }
  return {colors,fur};
}
