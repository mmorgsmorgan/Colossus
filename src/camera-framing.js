// Pure presentation helpers. Camera yaw/pitch remain freely controlled; no
// target-lock steering or authoritative gameplay transform is changed.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function cameraFraming(height,aspect,zoom=1,pitch=.28){
  const h=Math.max(1.8,height),portrait=clamp((.95-aspect)/.55,0,1);
  const large=clamp((h-8)/65,0,1);
  const factor=2.02+large*.47+portrait*(.54+large*.32);
  // Wider top/bottom HUD-safe margin, with manual zoom still fully available.
  const distance=Math.max(5.25,h*factor)*zoom;
  const center=.57+portrait*.13+large*.025;
  return {distance,center,pitch:clamp(pitch,-.12,1.25),portrait};
}
// Raise only the camera endpoint to maintain a line above terrain, ignoring
// the immediate character contact area. Ten fixed samples, no mesh raycasts.
export function terrainCameraClearance(target,position,height,sample){
  const margin=Math.max(.75,height*.045);
  let y=Math.max(position.y,sample(position.x,position.z)+margin,.9);
  for(let i=3;i<=10;i++){
    const t=i/10,x=target.x+(position.x-target.x)*t,z=target.z+(position.z-target.z)*t;
    const ground=sample(x,z)+margin;
    y=Math.max(y,target.y+(ground-target.y)/t);
  }
  return y;
}
export function buildingCameraClearance(position,buildings,destroyed,height){
  let floor=position.y;
  const margin=Math.max(.32,Math.min(2.4,height*.04));
  for(const b of buildings||[]){
    if(destroyed?.has(b.id)||Math.abs(position.x-b.x)>Math.max(b.w,b.d)+margin||Math.abs(position.z-b.z)>Math.max(b.w,b.d)+margin)continue;
    const c=Math.cos(b.angle||0),s=Math.sin(b.angle||0),dx=position.x-b.x,dz=position.z-b.z;
    const x=dx*c-dz*s,z=dx*s+dz*c;
    if(Math.abs(x)<b.w*.5+margin&&Math.abs(z)<b.d*.5+margin)floor=Math.max(floor,b.y+b.h+margin);
  }
  return floor;
}
