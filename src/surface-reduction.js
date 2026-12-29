// Collapse only short, nearly coplanar body edges. Hands, feet, head and joint
// collars retain every sample. The link condition preserves a closed manifold.
export function reduceBodySurface(data,low=false){
  const p=data.positions,indices=data.indices,n=p.length/3,faces=indices.length/3;
  const adjacent=Array.from({length:n},()=>new Set()),alive=new Uint8Array(faces).fill(1);
  const protectedVertex=new Uint8Array(n),limit=(low?.024:.014)**2;
  for(let i=0;i<n;i++){
    const x=Math.abs(p[i*3]),y=p[i*3+1];
    protectedVertex[i]=y<.18||y>1.47||(x>.235&&y>.59&&y<.855)||(x>.18&&y>1.31&&y<1.46);
  }
  for(let f=0;f<faces;f++)for(let j=0;j<3;j++)adjacent[indices[f*3+j]].add(f);
  const neighbors=a=>{const set=new Set();for(const f of adjacent[a])for(let j=0;j<3;j++){const v=indices[f*3+j];if(v!==a)set.add(v);}return set;};
  function normal(ids,replacement=-1,point=[]){
    const v=ids.map(id=>id===replacement?point:[p[id*3],p[id*3+1],p[id*3+2]]);
    const a=v[1].map((x,i)=>x-v[0][i]),b=v[2].map((x,i)=>x-v[0][i]);
    return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  }
  const attributes=Object.keys(data).filter(k=>!['indices','skinIndices','skinWeights'].includes(k));
  for(let pass=0;pass<3;pass++)for(let a=0;a<n;a++){
    if(protectedVertex[a]||!adjacent[a].size)continue;
    const na=neighbors(a);let b=-1,best=limit;
    for(const v of na){
      if(protectedVertex[v])continue;
      const distance=(p[a*3]-p[v*3])**2+(p[a*3+1]-p[v*3+1])**2+(p[a*3+2]-p[v*3+2])**2;
      const alignment=data.normals[a*3]*data.normals[v*3]+data.normals[a*3+1]*data.normals[v*3+1]+data.normals[a*3+2]*data.normals[v*3+2];
      if(distance<best&&alignment>.96){best=distance;b=v;}
    }
    if(b<0)continue;
    const nb=neighbors(b);let common=0;for(const v of na)if(nb.has(v))common++;
    if(common!==2)continue;
    const incident=new Set([...adjacent[a],...adjacent[b]]),mid=[0,1,2].map(c=>(p[a*3+c]+p[b*3+c])*.5);
    let valid=true;
    for(const f of incident){
      const ids=[indices[f*3],indices[f*3+1],indices[f*3+2]];
      if(ids.includes(a)&&ids.includes(b))continue;
      const before=normal(ids),after=normal(ids,ids.includes(a)?a:b,mid);
      const dot=before.reduce((s,v,i)=>s+v*after[i],0);
      if(dot<=0||Math.hypot(...after)<Math.hypot(...before)*.08){valid=false;break;}
    }
    if(!valid)continue;
    for(const key of attributes)for(let c=0;c<3;c++)data[key][a*3+c]=(data[key][a*3+c]+data[key][b*3+c])*.5;
    const nl=Math.hypot(data.normals[a*3],data.normals[a*3+1],data.normals[a*3+2]);for(let c=0;c<3;c++)data.normals[a*3+c]/=nl;
    const weights=new Map();
    for(const v of [a,b])for(let c=0;c<4;c++){const id=data.skinIndices[v*4+c];weights.set(id,(weights.get(id)||0)+data.skinWeights[v*4+c]*.5);}
    const ranked=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4);while(ranked.length<4)ranked.push([0,0]);
    const sum=ranked.reduce((s,v)=>s+v[1],0);for(let c=0;c<4;c++){data.skinIndices[a*4+c]=ranked[c][0];data.skinWeights[a*4+c]=ranked[c][1]/sum;}
    for(const f of incident){
      const ids=[indices[f*3],indices[f*3+1],indices[f*3+2]];for(const v of ids)adjacent[v].delete(f);
      const next=ids.map(v=>v===b?a:v);
      if(new Set(next).size<3){alive[f]=0;continue;}
      for(let j=0;j<3;j++){indices[f*3+j]=next[j];adjacent[next[j]].add(f);}
    }
  }
  const remap=new Int32Array(n).fill(-1);let count=0;for(let i=0;i<n;i++)if(adjacent[i].size)remap[i]=count++;
  const result={};
  for(const key of Object.keys(data)){
    if(key==='indices')continue;const size=key==='skinIndices'||key==='skinWeights'?4:3;
    const values=new data[key].constructor(count*size);
    for(let i=0;i<n;i++)if(remap[i]>=0)for(let c=0;c<size;c++)values[remap[i]*size+c]=data[key][i*size+c];result[key]=values;
  }
  const output=[];for(let f=0;f<faces;f++)if(alive[f])for(let j=0;j<3;j++)output.push(remap[indices[f*3+j]]);
  result.indices=new Uint32Array(output);return result;
}
