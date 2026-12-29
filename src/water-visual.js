// Shared shader for the wide cheap ocean and a snapped denser near-surface
// patch. The global mesh clips the patch area to avoid double translucency.
export const WATER_RESPONSE_GLSL=`
uniform float uTime;
uniform vec4 uRipples[24];
uniform vec4 uWake[4];
uniform vec4 uWakeDir[4];
uniform vec4 uPatch;
uniform float uPatchMask;
vec2 waterResponse(vec2 p){
  float lift=0.,foam=0.;
  for(int i=0;i<4;i++){
    vec4 w=uWake[i],v=uWakeDir[i];if(w.z<.1||w.w<.005)continue;
    vec2 d=p-w.xy,dir=normalize(v.xy+vec2(.00001,.00001));
    float along=dot(d,dir),side=abs(d.x*dir.y-d.y*dir.x),r=w.z;
    float bow=exp(-pow((along-r*.65)/max(.35,r*.4),2.)-pow(side/max(.3,r*.8),2.));
    float back=max(0.,-along);
    float crest=exp(-pow((side-r*.65-back*.25)/max(.24,r*.23),2.))*exp(-back/max(.7,r*3.4))*smoothstep(0.,r*.6,back);
    float hollow=exp(-pow(side/max(.24,r*.6),2.))*exp(-back/max(.5,r*2.8))*smoothstep(0.,r*.35,back);
    lift+=w.w*(bow*.88+crest*.62-hollow*.28);
    foam+=min(1.,w.w*1.05+.24)*(bow*1.08+crest*1.16);
  }
  for(int i=0;i<24;i++){
    vec4 r=uRipples[i];float age=uTime-r.z;
    if(age>0.&&age<7.){
      float d=length(p-r.xy),rad=age*(3.+r.w*.2),width=max(.45,r.w*.045),s=(d-rad)/width;
      float fade=(1.-age/7.)*min(1.,r.w/8.),ring=exp(-s*s);
      foam+=ring*fade*.88;
      lift+=ring*fade*min(1.4,r.w*.023)-exp(-pow(s+1.3,2.))*fade*min(.4,r.w*.008);
    }
  }
  return vec2(clamp(lift,-.7,2.8),clamp(foam,0.,1.25));
}
`;
export const WATER_VERTEX=`
${WATER_RESPONSE_GLSL}
varying vec3 vWorld;varying vec3 vNormal;
void main(){
 vec4 world=modelMatrix*vec4(position,1.);
 float base=sin(world.x*.035+uTime*.6)*cos(world.z*.028+uTime*.45)*.16+sin(world.x*.1+world.z*.09+uTime*.9)*.045;
 // Only the near patch has enough tessellation for meaningful local waves.
 float edge=max(abs(world.x-uPatch.x),abs(world.z-uPatch.y));
 float response=uPatchMask<.5?waterResponse(world.xz).x*(1.-smoothstep(uPatch.z*.8,uPatch.z,edge)):0.;
 world.y+=base+response;vWorld=world.xyz;vNormal=normalize(vec3(-cos(world.x*.035+uTime*.6)*.035,1.,-sin(world.z*.028+uTime*.45)*.028));
 gl_Position=projectionMatrix*viewMatrix*world;
}
`;
export const WATER_FRAGMENT=`
precision highp float;
${WATER_RESPONSE_GLSL}
uniform sampler2D uDepth;varying vec3 vWorld;varying vec3 vNormal;
void main(){
 vec2 edge=abs(vWorld.xz-uPatch.xy);
 if(uPatchMask>.5&&uPatch.w>.5&&max(edge.x,edge.y)<uPatch.z-.01)discard;
 vec2 uv=(vWorld.xz+1024.)/2048.;float h=-25.;
 if(uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.)h=texture2D(uDepth,uv).r*200.-100.;
 float depth=max(.01,.45-h),shallow=exp(-depth*.17);vec3 color=mix(vec3(.12,.40,.58),vec3(.43,.76,.77),shallow);
 float waves=sin(vWorld.x*.12+uTime*.6+sin(vWorld.z*.07))*sin(vWorld.z*.15-uTime*.45);color+=floor((waves+.9)*2.)*.012;
 float shore=exp(-depth*.9)*smoothstep(.35,.76,sin(vWorld.x*.29+vWorld.z*.24-uTime*1.15)*.5+.5);
 float glint=sin(vWorld.x*.51+sin(vWorld.z*.17+uTime*.4)*1.4-uTime*.45);
 float sparkle=smoothstep(.92,.99,glint)*smoothstep(.22,.82,waves)*.16;
 float foam=waterResponse(vWorld.xz).y;
 color+=vec3(.36,.43,.4)*(shore+sparkle);color=mix(color,vec3(.91,.98,.98),clamp(foam*.91,0.,.94));
 float fog=1.-exp(-pow(length(cameraPosition-vWorld)*.00130,2.));color=mix(color,vec3(.72,.85,.91),fog);
 gl_FragColor=vec4(color,mix(.94,.60,shallow));
}
`;
