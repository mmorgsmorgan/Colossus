const cacheName=`colossus-solo-${buildId}`;
const home=new URL('./',self.registration.scope);
const assets=new Set(files.map(file=>new URL(file,home).href));
const gameFiles=[home.href,...assets];

async function prepareFiles() {
  const cache=await caches.open(cacheName);
  const current=new Set((await cache.keys()).map(request=>request.url));
  const missing=gameFiles.filter(url=>!current.has(url));
  if(missing.length)await cache.addAll(missing);
}

self.addEventListener('install',event=>{
  event.waitUntil(prepareFiles().then(()=>self.skipWaiting()));
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const names=await caches.keys();
    await Promise.all(names.filter(name=>name.startsWith('colossus-solo-')&&name!==cacheName).map(name=>caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message',event=>{
  const port=event.ports[0];
  if(!port||!['verify-files','save-files'].includes(event.data))return;
  event.waitUntil((async()=>{
    try{
      if(event.data==='save-files')await prepareFiles();
      const keys=await caches.keys();
      const cache=keys.includes(cacheName)?await caches.open(cacheName):null;
      const cached=new Set(cache?(await cache.keys()).map(request=>request.url):[]);
      port.postMessage(gameFiles.every(url=>cached.has(url)));
    }catch{
      port.postMessage(false);
    }
  })());
});

self.addEventListener('fetch',event=>{
  const {request}=event;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(assets.has(url.href)){
    event.respondWith(caches.open(cacheName).then(async cache=>await cache.match(request)||fetch(request)));
    return;
  }
  const isGamePage=url.pathname===home.pathname||url.pathname===`${home.pathname}index.html`;
  if(request.mode!=='navigate'||url.origin!==home.origin||!isGamePage)return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    const cached=await cache.match(home.href);
    // Online navigation always checks the current release first. Returning
    // cached solo HTML unconditionally can strand users on an older build
    // even while the server is reachable. Keep offline fallback intact.
    try{
      const response=await fetch(request,{cache:'no-store',signal:AbortSignal.timeout(3500)});
      return response.ok?response:cached||response;
    }catch(error){
      if(cached)return cached;
      throw error;
    }
  })());
});
