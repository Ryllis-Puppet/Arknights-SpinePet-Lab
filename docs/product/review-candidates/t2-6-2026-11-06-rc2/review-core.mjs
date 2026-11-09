// Rules shared by the local review fixture and its regression tests.
export function createTaskScope(clock=globalThis){
  const tasks=new Map();
  function cancel(key){const task=tasks.get(key);if(!task)return;task.active=false;task.timers.forEach(id=>clock.clearTimeout(id));tasks.delete(key);}
  return {cancel,cancelAll(){[...tasks.keys()].forEach(cancel);},begin(key){
    cancel(key);const task={active:true,timers:new Set()};tasks.set(key,task);
    return {isCurrent:()=>task.active&&tasks.get(key)===task,later(fn,delay){const id=clock.setTimeout(()=>{task.timers.delete(id);if(task.active&&tasks.get(key)===task)fn();},delay);task.timers.add(id);}};
  }};
}
export function createRequestGate(){let revision=0;return {next:()=>++revision,isCurrent:token=>token===revision};}
export function installationOf(models,id){const model=models.find(m=>m.id===id);return !model?'NOT_INSTALLED':model.valid?'VALID':'INVALID';}
export function readyCount(models,ids){return ids.filter(id=>installationOf(models,id)==='VALID').length;}
export function homePhase(session,app='READY'){
  if(app==='EXITING')return 'SHUTTING DOWN';if(app==='BOOTING')return 'INITIALIZING';
  return {NONE:'IDLE',ACTIVE:'ACTIVE',ACTIVATING:'ACTIVATING',SWITCH_PREPARING:'SWITCHING',SWITCH_ACTIVATING:'SWITCHING',ROLLING_BACK:'RESTORING',ERROR:'ACTIVATION FAILED',DEGRADED:'NEEDS ATTENTION'}[session]||'NEEDS ATTENTION';
}
export function createAssetCache(load,release){
  const cache=new Map();let disposed=false;
  function free(entry){if(entry.asset&&!entry.released){entry.released=true;release(entry.asset);}}
  return {get(id){
    if(disposed)return Promise.reject(Error('asset cache disposed'));
    if(cache.has(id))return cache.get(id).promise;
    const entry={asset:null,released:false};
    entry.promise=Promise.resolve().then(()=>load(id)).then(asset=>{entry.asset=asset;if(disposed)free(entry);return asset;},error=>{if(cache.get(id)===entry)cache.delete(id);throw error;});
    cache.set(id,entry);return entry.promise;
  },dispose(){if(disposed)return;disposed=true;cache.forEach(free);cache.clear();},get size(){return cache.size;}};
}
