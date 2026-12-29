function filesReady(worker,command,timeoutMs) {
  return new Promise(resolve=>{
    const channel=new MessageChannel();
    const timeout=setTimeout(()=>finish(false),timeoutMs);
    function finish(ready){
      clearTimeout(timeout);
      channel.port1.close();
      resolve(ready===true);
    }
    channel.port1.onmessage=({data})=>finish(data);
    try{worker.postMessage(command,[channel.port2]);}catch{finish(false);}
  });
}

function waitForActivation(worker) {
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>finish(Error('Offline save timed out')),30000);
    function finish(error){
      clearTimeout(timeout);
      worker.removeEventListener('statechange',check);
      if(error)reject(error);else resolve();
    }
    function check(){
      if(worker.state==='activated')finish();
      else if(worker.state==='redundant')finish(Error('Offline worker could not activate'));
    }
    worker.addEventListener('statechange',check);
    check();
  });
}

export function addOfflineControl(actions) {
  if(!import.meta.env.PROD||!navigator.serviceWorker)return;
  const scriptURL=new URL('./offline-worker.js',location.origin+'/').href;
  const button=document.createElement('button');
  button.type='button';
  button.id='save-offline';
  button.textContent='Save for offline';
  const status=document.createElement('span');
  status.className='offline-status';
  status.setAttribute('role','status');
  actions.append(button,status);

  function installed(){
    button.hidden=true;
    status.textContent='Saved for offline';
  }

  navigator.serviceWorker.getRegistration().then(async registration=>{
    const active=registration?.active;
    if(active?.scriptURL===scriptURL&&await filesReady(active,'verify-files',2500))installed();
  }).catch(()=>{});

  button.addEventListener('click',async()=>{
    button.disabled=true;
    status.textContent='Saving game files…';
    try{
      const registration=await navigator.serviceWorker.register(scriptURL);
      const worker=registration.installing||registration.waiting||registration.active;
      if(!worker)throw Error('The offline worker is unavailable');
      await waitForActivation(worker);
      if(!await filesReady(worker,'save-files',30000))throw Error('The offline files are incomplete');
      installed();
    }catch{
      button.disabled=false;
      status.textContent='Could not save. Try again while online.';
    }
  });
}
