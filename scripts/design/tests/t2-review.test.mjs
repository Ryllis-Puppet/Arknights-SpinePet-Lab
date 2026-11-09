import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import { createTaskScope, createRequestGate, createAssetCache, installationOf, readyCount, homePhase } from '../../../docs/product/prototypes/t2/review-core.mjs';

function clock(){let now=0,id=0;const timers=new Map();return {setTimeout(fn,delay){timers.set(++id,{at:now+delay,fn});return id;},clearTimeout(id){timers.delete(id);},tick(ms){const end=now+ms;for(;;){const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;now=next[1].at;timers.delete(next[0]);next[1].fn();}now=end;}};}
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}

test('cancel then retry cannot receive the previous install completion',()=>{
  const c=clock(),tasks=createTaskScope(c),events=[];
  tasks.begin('install').later(()=>events.push('old installed'),7200);
  c.tick(2000);tasks.cancel('install');c.tick(100);
  tasks.begin('install').later(()=>events.push('new installed'),7200);
  c.tick(5100);assert.deepEqual(events,[]);c.tick(2100);assert.deepEqual(events,['new installed']);
});
test('new search invalidates old query, without cancelling an independent install',()=>{
  const c=clock(),tasks=createTaskScope(c),events=[];
  tasks.begin('search').later(()=>events.push('old query'),1000);
  tasks.begin('install').later(()=>events.push('install'),1500);
  c.tick(500);tasks.begin('search').later(()=>events.push('new query'),1000);
  c.tick(500);assert.deepEqual(events,[]);c.tick(500);assert.deepEqual(events,['install','new query']);
});
test('reset or exit invalidates every queued task',()=>{
  const c=clock(),tasks=createTaskScope(c);let calls=0;
  tasks.begin('search').later(()=>calls++,10);tasks.begin('install').later(()=>calls++,10);
  tasks.cancelAll();c.tick(100);assert.equal(calls,0);
});
test('empty catalog has no ready models; successful items need not form a prefix',()=>{
  const ids=['default','solo'];assert.equal(readyCount([],ids),0);
  const catalog=[{id:'solo',valid:true},{id:'default',valid:false}];
  assert.equal(installationOf(catalog,'default'),'INVALID');assert.equal(installationOf(catalog,'solo'),'VALID');
  assert.equal(installationOf(catalog,'missing'),'NOT_INSTALLED');assert.equal(readyCount(catalog,ids),1);
});
test('all terminal and transitional session phases have truthful homepage labels',()=>{
  assert.equal(homePhase('DEGRADED'),'NEEDS ATTENTION');assert.equal(homePhase('ERROR'),'ACTIVATION FAILED');
  assert.equal(homePhase('ROLLING_BACK'),'RESTORING');assert.equal(homePhase('SWITCH_ACTIVATING'),'SWITCHING');
  assert.equal(homePhase('SWITCH_PREPARING'),'SWITCHING');assert.equal(homePhase('ACTIVATING'),'ACTIVATING');
  assert.equal(homePhase('NONE'),'IDLE');assert.equal(homePhase('ACTIVE'),'ACTIVE');
});
test('requesting displayed A invalidates in-flight B before taking the A cache shortcut',()=>{
  const gate=createRequestGate();gate.next();const b=gate.next();const a=gate.next();
  assert.equal(gate.isCurrent(b),false);assert.equal(gate.isCurrent(a),true);
});
test('cache coalesces concurrent requests and reuses complete assets before allocating again',async()=>{
  const d=deferred();let loads=0;const cache=createAssetCache(()=>{loads++;return d.promise;},()=>{});
  const a=cache.get('A'),b=cache.get('A');d.resolve({id:'A'});
  assert.equal(await a,await b);assert.equal(await cache.get('A'),await a);assert.equal(loads,1);
});
test('failed assets are not cached and can be retried',async()=>{
  let loads=0;const cache=createAssetCache(async()=>{if(++loads===1)throw Error('network');return {id:'A'};},()=>{});
  await assert.rejects(cache.get('A'),/network/);assert.equal((await cache.get('A')).id,'A');assert.equal(loads,2);
});
test('dispose releases loaded and in-flight assets exactly once',async()=>{
  const d=deferred(),released=[];const cache=createAssetCache(id=>id==='A'?Promise.resolve({id}):d.promise,a=>released.push(a.id));
  await cache.get('A');const pending=cache.get('B');cache.dispose();cache.dispose();d.resolve({id:'B'});await pending;
  assert.deepEqual(released.sort(),['A','B']);await assert.rejects(cache.get('C'),/disposed/);
});

// Drive the actual app install/cancel functions with a clock; no duplicate simulator.
const source=await readFile(new URL('../../../docs/product/prototypes/t2/prototype.js',import.meta.url),'utf8');
test('home information keeps the same status and descriptor for long and short names',()=>{
  const text=(x,y,role,content='',extra={})=>({attrs:{x:String(x),y:String(y),...extra},dataset:{typeRole:role},style:{},textContent:content,
    getAttribute(key){return this.attrs[key]??null;},hasAttribute(key){return key in this.attrs;},setAttribute(key,value){this.attrs[key]=String(value);},append(){}});
  const name=text(109,285.5,'identity','',{'data-identity-above':'317.5'}),english=text(109,317.5,'identity');
  const status=text(109,349,'caption'),descriptor=text(109,390,'body','DESKTOP OPERATOR'),details=text(109,435,'body');
  const nodes=[name,english,status,descriptor,details],parts=new Map();
  const doc={querySelectorAll:()=>nodes,querySelector:selector=>{if(!parts.has(selector))parts.set(selector,{style:{},setAttribute(){}});return parts.get(selector);},createElementNS:()=>({setAttribute(){}})};
  const context={svgDoc:doc,page:'home',current:()=>({who:3}),validModels:()=>[{}],names:['缪尔赛思','','','予愿安洁莉娜'],english:['MUELSYSE','','','ANGELINA THE MELLOW WISH'],operatorCodes:['RL09','','','R102'],state:{session:'ACTIVE',app:'READY'},homePhase,paintHomeIdentity(){}};
  const end=source.includes('function initializeScene()')?source.indexOf('function initializeScene()'):source.indexOf('frame.onload=');
  vm.runInNewContext(source.slice(source.indexOf('function paintScene()'),end)+';paintScene();',context);
  assert.equal(status.attrs.y,'349');assert.equal(descriptor.style.visibility,'visible');assert.equal(descriptor.textContent,'DESKTOP OPERATOR');
  context.current=()=>({who:0});vm.runInNewContext('paintScene();',context);
  assert.equal(status.attrs.y,'349');assert.equal(descriptor.style.visibility,'visible');
});
test('scene attaches once even if iframe load preceded the parent module',()=>{
  let paints=0;const handlers={};const element={setAttribute(){},append(){},classList:{remove(){}}};
  const doc={readyState:'complete',querySelector:()=>element,querySelectorAll:()=>[],createElement:()=>({}),createElementNS:()=>element,head:{append(){}},addEventListener(){},defaultView:{addEventListener(){}},fonts:{ready:{then(){}}}};
  const frame={contentDocument:doc,addEventListener(type,fn){handlers[type]=fn;}};
  const start=source.includes('function initializeScene()')?source.indexOf('function initializeScene()'):source.indexOf('frame.onload=');
  const context={frame,svgDoc:undefined,paintScene:()=>paints++,page:'home',back(){},reset(){}};
  vm.runInNewContext(source.slice(start),context);
  assert.equal(paints,1);(handlers.load||frame.onload)();assert.equal(paints,1);
});
const installSource=source.slice(source.indexOf('function install(){'),source.indexOf('function activate(){'));
function installFixture(models=[]){
  const c=clock(),state={models,searchWho:1,search:'SUCCEEDED',install:'IDLE'},events=[];
  const context={state,tasks:createTaskScope(c),installationOf,
    targetsFor:()=>[{id:'default',who:1,skin:'默认',valid:true},{id:'solo',who:1,skin:'独奏',valid:true}],
    installing:()=>['QUEUED','DOWNLOADING','VERIFYING','COMMITTING'].includes(state.install),render:()=>events.push(state.install)};
  vm.runInNewContext(installSource+';globalThis.fixture={install,cancelInstall};',context);
  return {...context.fixture,state,events,clock:c};
}
test('real app install: cancel/retry never commits an old task or finishes early',()=>{
  const f=installFixture();f.install();f.clock.tick(1800);f.cancelInstall();f.clock.tick(100);f.install();
  f.clock.tick(3500);assert.equal(f.state.models.length,0);assert.equal(f.state.install,'DOWNLOADING');
  f.clock.tick(1900);assert.equal(f.state.models.length,1);assert.notEqual(f.state.install,'INSTALLED');
  f.clock.tick(5400);assert.equal(f.state.install,'INSTALLED');assert.equal(f.state.models.length,2);
});
test('real app install: committing cancellation retains this item and never starts the next',()=>{
  const f=installFixture();f.install();f.clock.tick(4500);assert.equal(f.state.install,'COMMITTING');
  f.cancelInstall();assert.equal(f.state.stop,true);f.clock.tick(900);
  assert.equal(f.state.install,'CANCELLED');assert.equal(f.state.models.length,1);
  f.clock.tick(10000);assert.equal(f.state.models.length,1);assert.equal(f.state.installItems.solo,'CANCELLED');
});
test('real app install: a ready non-prefix item is skipped by identity',()=>{
  const f=installFixture([{id:'solo',valid:true}]);f.install();f.clock.tick(5400);
  assert.equal(f.state.install,'INSTALLED');assert.equal(f.state.models.length,2);assert.equal(f.state.installItems.solo,'ALREADY_INSTALLED');
});
test('resource recovery cannot discard a running install query context',()=>{
  const branch=source.split('\n').find(line=>line.includes("if(a?.startsWith('query:'))"));
  const start=source.indexOf('function recoverQuery('),end=source.indexOf("document.addEventListener('click'",start);
  const helper=start<0?'':source.slice(start,end);
  const state={query:'阿米娅(医疗)',search:'SUCCEEDED',searchWho:1,install:'DOWNLOADING'};
  const context={state,a:'query:2',names:['缪尔赛思','阿米娅(医疗)','塑心'],installing:()=>true,go:()=>{},$:()=>({focus(){}})};
  vm.runInNewContext(helper+branch,context);
  assert.equal(state.query,'阿米娅(医疗)');assert.equal(state.search,'SUCCEEDED');assert.equal(state.searchWho,1);
});
