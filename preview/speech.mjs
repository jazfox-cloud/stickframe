let worker, next=0,cancel;
export function stopVoice(){cancel?.();}
export function browserVoice(onStatus){
  return {generate(text,{voice}){
    return new Promise((resolve,reject)=>{
      const id=++next;
      worker ??= new Worker('/speech-worker.mjs',{type:'module'});
      function stop(message){
        clearTimeout(timer);cancel=undefined;
        worker.terminate();
        worker=undefined;
        reject(Error(message));
      }
      cancel=()=>stop('Voice stopped');
      const timer=setTimeout(()=>stop('Voice synthesis timed out'),180000);
      worker.onerror=e=>stop(e.message||'Could not start voice engine');
      worker.onmessage=({data})=>{
        if(data.id!==id)return;
        if(data.progress!==undefined){
          onStatus(data.progress===100?'Preparing the voice engine…':'Loading voice model… '+data.progress+'%');
          return;
        }
        if(data.error)return stop(data.error);
        clearTimeout(timer);cancel=undefined;
        worker.onmessage=worker.onerror=null;
        resolve(data);
      };
      worker.postMessage({id,text,voice});
    });
  }};
}
