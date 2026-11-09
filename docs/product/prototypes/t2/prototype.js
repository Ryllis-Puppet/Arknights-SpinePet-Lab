import {createTaskScope,installationOf,readyCount,homePhase} from './review-core.mjs';
// Isolated review fixture: local assets only, no production IPC or persistence.
const $=s=>document.querySelector(s), panel=$('#panel'), frame=$('#scene'), viewport=$('#viewport'), previewLayer=$('#preview-layer');
const names=['缪尔赛思','阿米娅(医疗)','塑心','予愿安洁莉娜'];
const english=['MUELSYSE','AMIYA','VIRTUOSA','ANGELINA THE MELLOW WISH'];
const operatorCodes=['RL09','R001','LT22','R102'],themeColors=['#88936b','#688b93','#897b9e','#c58b62'];
const baseModels=()=>[
  {id:'muel-default',who:0,skin:'默认',valid:true},{id:'muel-branch',who:0,skin:'新枝',valid:true},
  {id:'amiya-default',who:1,skin:'默认',valid:true},{id:'cello-default',who:2,skin:'默认',valid:false},
  {id:'angelina-default',who:3,skin:'默认',valid:true},
];
const targetsFor=who=>who===1?[{id:'amiya-default',who:1,skin:'默认',valid:true},{id:'amiya-solo',who:1,skin:'寰宇独奏',valid:true}]:baseModels().filter(m=>m.who===who).map(m=>({...m,valid:true}));
const tasks=createTaskScope();
let state,page='home',history=[],svgDoc,revealTimer,renderedPage,waitingFocus=null,previewRetryFocus=false;
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const translations={'ADD OPERATOR':'添加干员','CHANGE OPERATOR':'更换干员','SELECT OPERATOR':'选择干员','SEARCH':'查找','INSTALL OPERATOR':'安装干员','EXIT TERMINAL':'退出终端','RETRY':'重试'};
function button(label,action,disabled=false,cls='',id=''){
  const zh=translations[label],accessible=zh?`${label} · ${zh}`:label;
  return `<button type="button" ${id?`id="${id}"`:''} class="${cls}" data-action="${action}" aria-label="${escape(accessible)}" ${zh?`title="${zh}"`:''} ${disabled?'disabled':''}>${label}</button>`;
}
const busy=()=>['ACTIVATING','SWITCH_PREPARING','SWITCH_ACTIVATING','ROLLING_BACK'].includes(state.session)||state.app!=='READY';
const installing=()=>['QUEUED','DOWNLOADING','VERIFYING','COMMITTING'].includes(state.install);
const current=()=>state.models.find(m=>m.id===state.active);
const validModels=()=>state.models.filter(m=>m.valid);
function reset(){
  tasks.cancelAll();waitingFocus=null;previewRetryFocus=false;
  state={models:baseModels(),active:'muel-default',selected:null,session:'ACTIVE',app:'READY',settings:'VALID',catalog:'READY',search:'IDLE',query:'',searchWho:null,searchValidation:'',install:'IDLE',installWho:null,installItems:{},currentInstallId:null,progress:0,unknown:false,stop:false,message:'',catalogIssue:null,sessionError:'',preview:{phase:'idle',model:null,target:null}};
  page='home';history=[];render();
}
function positionPreview(){
  const stage=panel.querySelector('.spine-stage');
  previewLayer.hidden=page!=='detail'||!current()||!stage;
  if(previewLayer.hidden)return;
  const r=stage.getBoundingClientRect(),v=viewport.getBoundingClientRect();
  Object.assign(previewLayer.style,{left:r.left-v.left+'px',top:r.top-v.top+'px',width:r.width+'px',height:r.height+'px'});
}
new ResizeObserver(positionPreview).observe(viewport);addEventListener('resize',positionPreview);
frame.tabIndex=-1;previewLayer.tabIndex=-1;
function visible(el){return !!el&&!el.closest('[hidden]')&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';}
function controlKey(el){if(!el)return null;if(el.dataset.selectFor)return 'select:'+el.dataset.selectFor;if(el.id)return 'id:'+el.id;if(el.dataset.action)return 'action:'+el.dataset.action;return null;}
function findControl(key){if(!key)return null;return [...panel.querySelectorAll('[id],[data-action],[data-select-for]')].find(el=>controlKey(el)===key);}
function rememberFocus(){
  const active=document.activeElement;
  if(waitingFocus&&active?.id==='operation-status')return waitingFocus;
  if(waitingFocus&&active!==document.body&&active?.id!=='operation-status')waitingFocus=null;
  if(renderedPage!==page){waitingFocus=null;return null;}
  const key=panel.contains(active)?controlKey(active):null;
  if(!key)return waitingFocus;
  return {key,start:active.selectionStart,end:active.selectionEnd};
}
function restoreFocus(saved){
  if(!saved)return;
  let target=findControl(saved.key);
  if(target?.disabled){
    waitingFocus=saved;target=$('#search-cancel')||$('#operation-status');
  }else if(!visible(target))target=$('#install-action')||$('#operation-status')||$('#page-title');
  if(visible(target)&&!target.disabled){target.focus({preventScroll:true});if(target.setSelectionRange&&typeof saved.start==='number')target.setSelectionRange(saved.start,saved.end);if(controlKey(target)===saved.key)waitingFocus=null;}
}
function go(next){if(next===page)return;history.push(page);page=next;state.message='';if(page!=='operators')state.catalogIssue=null;waitingFocus=null;render();if(!viewport.classList.contains('opening'))$('#page-title')?.focus();}
function back(){page=history.pop()||'home';state.message='';state.catalogIssue=null;waitingFocus=null;render();if(page==='home')$('.detail-hit').focus();else $('#page-title')?.focus();}
function heading(title,description='',action=''){return `<header class="panel-heading"><div><h1 id="page-title" tabindex="-1">${title}</h1>${description?`<p>${description}</p>`:''}</div>${action}</header>`;}
function operationStatus(){return `<p id="operation-status" class="operator-status${state.sessionError?' error':''}" role="status" aria-live="polite" tabindex="-1">${escape(state.sessionError||sessionLabel())}</p>`;}
function render(){
  if(!state)return;
  const focused=rememberFocus(),scroll=panel.querySelector('.scroll')?.scrollTop||0;
  const opening=page!=='home'&&!viewport.classList.contains('secondary');
  if(page==='home'){clearTimeout(revealTimer);viewport.classList.remove('opening');}
  else if(opening&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    clearTimeout(revealTimer);viewport.classList.add('opening');const destination=page;
    revealTimer=setTimeout(()=>{viewport.classList.remove('opening');if(page===destination&&[document.body,...$('#navigation').querySelectorAll('button')].includes(document.activeElement))$('#page-title')?.focus();},580);
  }
  viewport.classList.toggle('secondary',page!=='home');viewport.classList.toggle('operator-page',page==='detail');viewport.classList.toggle('install-page',page==='add'&&state.search==='SUCCEEDED');
  $('#home-return').hidden=page==='home';$('#home-actions').hidden=page!=='home';panel.hidden=page==='home';$('#back').hidden=page==='home';
  const empty=state.catalog==='READY'&&!validModels().length;
  $('#home-actions').querySelectorAll('button').forEach(b=>{b.dataset.go=!current()?(empty?'add':'operators'):'detail';b.setAttribute('aria-label',current()?'查看当前干员详情':empty?'添加首位干员':'选择已安装干员');});
  $('#navigation').querySelectorAll('button').forEach(b=>{b.setAttribute('aria-current',page===b.dataset.go||page==='add'&&b.dataset.go==='operators'?'page':'false');b.disabled=state.app==='EXITING';});
  if(page==='detail')renderDetail();if(page==='operators')renderOperators();if(page==='add')renderAdd();if(page==='system')renderSystem();
  $('#notice').textContent=state.app==='EXITING'?state.message:'';
  $('#task').hidden=state.install==='IDLE'||page==='add';$('#task').textContent=`${names[state.installWho]||'干员'} · ${installLabel()} · 查看安装任务`;
  paintScene();window.refreshThemedSelects?.();positionPreview();
  if(panel.querySelector('.scroll'))panel.querySelector('.scroll').scrollTop=renderedPage===page?scroll:0;
  restoreFocus(focused);renderedPage=page;
}
function renderDetail(){
  const m=current(),skins=m?state.models.filter(v=>v.who===m.who&&v.valid):[];
  const empty=!validModels().length;
  panel.innerHTML=heading('OPERATOR')+`<div class="operator-content">${m?`<div class="operator-info"><h2>${names[m.who]}<br>${english[m.who]}</h2>${operationStatus()}<div class="outfit-field"><label for="outfit">OUTFIT <span>时装</span></label><select id="outfit" ${busy()?'disabled':''}>${skins.map(s=>`<option value="${s.id}" ${s.id===m.id?'selected':''}>${escape(s.skin)}${skins.filter(v=>v.skin===s.skin).length>1?' · '+escape(s.id):''}${s.id===m.id?' · 当前':''}</option>`).join('')}</select></div></div><figure class="spine-window" style="--operator-accent:${themeColors[m.who]}"><div class="spine-stage"></div><figcaption id="preview-status" role="status"></figcaption></figure>`:`<div class="empty"><h2>NO OPERATOR</h2><p>${empty?'还没有已安装的干员。添加一位干员后即可开始驻留。':'当前没有运行中的桌宠。请选择有效的已安装干员。'}</p>${operationStatus()}</div>`}</div><div class="bottom"><span></span>${button(m?'CHANGE OPERATOR':empty?'ADD OPERATOR':'SELECT OPERATOR',empty?'add':'operators',busy(),'primary','detail-action')}</div>`;
  if(m){previewLayer.dataset.model=m.id;previewLayer.title=names[m.who]+'基建 Spine 预览';previewLayer.contentWindow.postMessage({type:'preview-model',model:m.id,fault:state.previewFault===true},location.origin);state.previewFault=false;updatePreviewStatus();}
  $('#outfit')?.addEventListener('change',e=>{if(e.target.value!==m.id&&!busy()){state.selected=e.target.value;activate();}});
}
function renderOperators(){
  let content='';
  if(state.catalog==='LOADING')content='<div class="empty"><h2>正在读取本地档案</h2><p role="status">正在扫描已安装的基建模型…</p></div>';
  else if(state.catalog==='ERROR')content='<div class="empty"><h2>目录暂时不可用</h2><p class="error">本地资源扫描失败，请查看系统诊断。</p>'+button('SYSTEM · 系统诊断','system')+'</div>';
  else if(!state.models.length)content='<div class="empty"><h2>YOUR FIRST OPERATOR</h2><p>按 PRTS 准确名称查找，安装基建时装后选择启动。</p>'+button('ADD OPERATOR','add',false,'primary')+'</div>';
  else names.forEach((name,who)=>{
    const rows=state.models.filter(m=>m.who===who);if(!rows.length)return;
    const active=rows.find(m=>m.id===state.active),selected=rows.find(m=>m.id===state.selected),model=active||rows.find(m=>m.valid)||rows[0];
    const issue=state.catalogIssue?.id===model.id;
    content+=`<div class="record catalog-record"><div><strong>${escape(name)}</strong><p>${english[who]}</p>${!rows.some(m=>m.valid)?'<p class="error">资源不完整</p>':''}</div>${button(active?'当前使用':selected&&busy()?'切换中':model.valid?'选择':'查看原因',`select:${model.id}`,busy()||!!active)}${issue?`<div class="row-error" role="status"><p>${escape(name)}的基建资源不完整，暂时无法启动。重新查询并安装该干员即可重装损坏项。</p>${button(installing()?'查看当前安装任务':'查询该干员',installing()?'add':`query:${who}`,false,'','catalog-recovery')}</div>`:''}</div>`;
  });
  panel.innerHTML=heading('OPERATORS','',button('ADD OPERATOR','add',state.app!=='READY'))+`<div class="scroll">${content}</div>${busy()||state.sessionError?operationStatus():''}`;
}
function installLabel(){return {IDLE:'尚未安装',QUEUED:'正在准备',DOWNLOADING:'正在下载',VERIFYING:'正在校验',COMMITTING:'正在安全提交',INSTALLED:'全部基建时装已安装',PARTIAL:'部分安装成功',FAILED:'安装失败',CANCELLED:'安装已取消'}[state.install];}
function renderAdd(){
  const targets=targetsFor(state.searchWho),own=state.installWho===state.searchWho,complete=readyCount(state.models,targets.map(t=>t.id));
  const result=state.search==='SUCCEEDED';
  const phaseText={SEARCHING:'正在查询 PRTS…',NOT_FOUND:'未找到对应干员，请核对准确名称和括号后缀。',FAILED:'暂时无法连接目录，检查网络后可重新查找。',CANCELLED:'已取消查询，可修改名称重新查找。',IDLE:'输入 PRTS 中的准确干员名称。'}[state.search]||'';
  let rows='',progress='';
  if(result){
    if(own&&state.install!=='IDLE')progress=`<div class="status-line" role="status" aria-live="polite"><div>${installLabel()} · ${complete} / ${targets.length} 项已就绪</div>${installing()?`<p>${state.currentInstallId?escape(targets.find(t=>t.id===state.currentInstallId)?.skin||'当前时装'):'正在准备'}${state.install==='DOWNLOADING'?` · ${state.progress} MB / ${state.unknown?'总大小未知':'24 MB'}`:state.install==='COMMITTING'?' · 完成当前时装后才可停止':''}</p><progress aria-label="当前时装资源进度" ${state.install==='DOWNLOADING'&&!state.unknown?`value="${state.progress}" max="24"`:''}></progress>`:''}</div>`;
    rows=targets.map(t=>{
      const validity=installationOf(state.models,t.id),item=own?state.installItems[t.id]:null;
      const label=validity==='VALID'?'已安装 · 校验有效':item==='FAILED'?'下载未完成 · 可重试':item==='CANCELLED'?'未完成 · 可重试':item==='COMMITTING'?'正在安全提交':item==='VERIFYING'?'正在校验':item==='DOWNLOADING'?'正在下载':validity==='INVALID'?'资源不完整 · 安装时重新下载':'尚未安装';
      return `<div class="record install-record"><strong>${escape(t.skin)}</strong><small class="${validity==='INVALID'||item==='FAILED'?'error':''}">${label}</small></div>`;
    }).join('');
  }
  let action=button('返回干员目录','operators',false,'','install-action');
  if(result)action=installing()?button(state.stop?'停止请求已记录':state.install==='COMMITTING'?'完成当前时装后停止':'取消安装','cancel-install',state.stop,'','install-action'):complete===targets.length?button('SELECT OPERATOR','operators',false,'primary','install-action'):button(own&&state.install!=='IDLE'?'重试缺失或失败项':'INSTALL OPERATOR','install',false,'primary','install-action');
  panel.innerHTML=heading('ADD OPERATOR',result?`添加干员 · ${names[state.searchWho]} / ${targets.length} 个基建模型`:'添加干员 · 准确名称查询',result?button('重新查找','new-search',installing()):'')+`<form id="search-form" ${result?'hidden':''}><label for="query">EXACT PRTS OPERATOR NAME · 准确名称</label><div class="search-row"><input id="query" maxlength="80" value="${escape(state.query)}" placeholder="例如：阿米娅(医疗)" aria-describedby="search-help" ${installing()?'disabled':''}><button id="search-submit" type="submit" aria-label="SEARCH · 查找" title="查找" ${state.search==='SEARCHING'||installing()?'disabled':''}>SEARCH</button>${state.search==='SEARCHING'?button('取消查询','cancel-search',false,'','search-cancel'):''}</div><p id="search-help" class="search-help${state.searchValidation?' error':''}" role="status">${escape(state.searchValidation||phaseText)}</p></form>${progress}<div class="scroll">${rows}</div><div class="bottom"><p>${result&&complete===targets.length?'资源已就绪，请选择干员启动。':result?'整干员安装，有效项自动跳过。':''}</p>${action}</div>`;
  $('#search-form').onsubmit=e=>{e.preventDefault();search();};
}
function renderSystem(){panel.innerHTML=heading('SYSTEM','系统 · 运行状态与诊断')+`<div class="scroll"><h2>${state.app==='EXITING'?'正在安全退出':state.session==='DEGRADED'||state.catalog==='ERROR'?'需要处理的问题':'终端运行中'}</h2><dl><div><dt>当前驻留</dt><dd>${sessionLabel()}</dd></div><div><dt>本地目录</dt><dd>${state.catalog==='ERROR'?'扫描失败':state.catalog==='LOADING'?'正在扫描':`${state.models.length} 个基建模型`}</dd></div><div><dt>设置</dt><dd>${state.settings==='CORRUPT'?'设置损坏，已使用安全默认值':state.settings==='MISSING'?'首次启动，使用默认设置':'已加载'}</dd></div></dl>${state.sessionError?`<p class="error">${escape(state.sessionError)}</p>`:''}<p class="quiet">关闭管理窗口后，桌宠与安装任务仍会继续。可通过系统托盘重新打开。</p><details><summary>TECHNICAL DETAILS · 技术详情</summary><pre>App: ${state.app}\nSession: ${state.session}\nScheduler: legacy（只读）\nSettings: ${state.settings}\nCatalog: ${state.catalog}\n此处为原型场景数据，不代表实际程序状态。</pre></details></div><div class="bottom"><p>退出终端会停止桌宠及后台任务。</p>${button('EXIT TERMINAL','exit',state.app==='EXITING','danger')}</div>`;}
function sessionLabel(){return {NONE:'尚无驻留干员',ACTIVE:'正在驻留',ACTIVATING:'正在启动',SWITCH_PREPARING:'正在准备切换',SWITCH_ACTIVATING:'正在启动目标干员',ROLLING_BACK:'正在恢复原干员',ERROR:'启动失败，请选择有效模型重试',DEGRADED:'恢复失败，当前没有运行中的桌宠'}[state.session];}
function search(){
  if(installing())return;
  state.query=$('#query').value.trim();
  if(!state.query){state.searchValidation='请输入准确干员名称。';render();$('#query').focus();return;}
  const task=tasks.begin('search');state.searchValidation='';state.search='SEARCHING';render();
  task.later(()=>{state.searchWho=names.indexOf(state.query);state.search=state.searchWho<0?'NOT_FOUND':'SUCCEEDED';render();},1000);
}
function install(){
  if(state.searchWho===null||state.search!=='SUCCEEDED'||installing())return;
  const who=state.searchWho,targets=targetsFor(who),queue=targets.filter(t=>installationOf(state.models,t.id)!=='VALID'),task=tasks.begin('install');
  state.installWho=who;state.stop=false;state.progress=0;state.install='QUEUED';state.installItems=Object.fromEntries(targets.map(t=>[t.id,installationOf(state.models,t.id)==='VALID'?'ALREADY_INSTALLED':'PENDING']));render();
  function item(index){
    if(index>=queue.length){state.install='INSTALLED';state.currentInstallId=null;render();return;}
    const target=queue[index];state.currentInstallId=target.id;
    const stages=['DOWNLOADING','DOWNLOADING','DOWNLOADING','VERIFYING','COMMITTING'];
    stages.forEach((phase,i)=>task.later(()=>{state.install=phase;state.installItems[target.id]=phase;state.progress=Math.min(24,i*12);render();},(i+1)*900));
    task.later(()=>{
      const existing=state.models.find(m=>m.id===target.id);if(existing)existing.valid=true;else state.models.push({...target});
      state.installItems[target.id]='INSTALLED';
      if(state.stop){state.install='CANCELLED';state.currentInstallId=null;queue.slice(index+1).forEach(t=>state.installItems[t.id]='CANCELLED');render();return;}
      item(index+1);
    },5400);
  }
  item(0);
}
function cancelInstall(){
  if(!installing())return;
  if(state.install==='COMMITTING'){state.stop=true;render();return;}
  tasks.cancel('install');state.install='CANCELLED';state.currentInstallId=null;
  Object.keys(state.installItems).forEach(id=>{if(installationOf(state.models,id)!=='VALID')state.installItems[id]='CANCELLED';});render();
}
function activate(){
  const target=state.models.find(m=>m.id===state.selected);if(!target?.valid||busy())return;
  const task=tasks.begin('activation'),old=state.active,origin=page;
  state.session=old?'SWITCH_PREPARING':'ACTIVATING';state.sessionError='';state.catalogIssue=null;render();
  task.later(()=>{state.session=old?'SWITCH_ACTIVATING':'ACTIVATING';render();},900);
  task.later(()=>{state.active=target.id;state.session='ACTIVE';state.selected=null;if(page===origin&&origin==='operators')go('detail');else render();},2200);
}
function updatePreviewStatus(){
  const caption=$('#preview-status'),m=current();if(!caption||!m)return;
  const retryFocused=document.activeElement?.id==='preview-retry';caption.tabIndex=-1;
  const p=state.preview,waiting=p.phase==='loading'||p.target!==m.id;
  const oldModel=state.models.find(model=>model.id===p.model),oldLabel=oldModel?`${names[oldModel.who]} · ${oldModel.skin}`:'上一模型';
  caption.classList.toggle('error',p.phase==='error');
  caption.textContent=p.phase==='error'?`预览加载失败${p.model?'，暂留 '+oldLabel:''}。`:waiting?`正在加载预览${p.model?'，暂留 '+oldLabel:''}…`:`当前时装 · ${m.skin}`;
  if(p.phase==='error')caption.insertAdjacentHTML('beforeend',button('RETRY','retry-preview',false,'preview-retry','preview-retry'));
  if(retryFocused){previewRetryFocus=true;caption.focus({preventScroll:true});}
  if(p.phase==='ready'&&previewRetryFocus){if(document.activeElement===caption)findControl('select:outfit')?.focus();previewRetryFocus=false;}
}
window.addEventListener('message',e=>{
  if(!state||e.origin!==location.origin||e.source!==previewLayer.contentWindow)return;
  if(!['spine-loading','spine-ready','spine-error'].includes(e.data?.type))return;
  const wanted=current()?.id;
  if(e.data.type==='spine-ready'&&wanted&&e.data.model!==wanted){previewLayer.contentWindow.postMessage({type:'preview-model',model:wanted},location.origin);return;}
  if(wanted&&e.data.target!==wanted&&e.data.model!==wanted)return;
  state.preview={phase:e.data.type==='spine-error'?'error':e.data.type==='spine-loading'?'loading':'ready',model:e.data.displayed||e.data.model||state.preview.model,target:e.data.target||e.data.model};updatePreviewStatus();
});
function recoverQuery(who){
  if(installing()){go('add');return;}
  state.query=names[who];state.search='IDLE';state.searchWho=null;state.searchValidation='';go('add');$('#query')?.focus();
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.dataset.go)return go(b.dataset.go);
  const a=b.dataset.action;
  if(['operators','add','system'].includes(a))return go(a);
  if(a?.startsWith('select:')){const model=state.models.find(m=>m.id===a.slice(7));if(!model.valid){state.catalogIssue={id:model.id};render();$('#catalog-recovery')?.focus();return;}state.selected=model.id;activate();}
  if(a?.startsWith('query:')){recoverQuery(Number(a.slice(6)));}
  if(a==='new-search'&&!installing()){state.search='IDLE';state.searchValidation='';render();$('#query').focus();}
  if(a==='install')install();if(a==='cancel-install')cancelInstall();
  if(a==='cancel-search'){tasks.cancel('search');state.search='CANCELLED';render();}
  if(a==='retry-preview'){state.preview.phase='loading';previewLayer.contentWindow.postMessage({type:'preview-model',model:current()?.id,retry:true},location.origin);updatePreviewStatus();}
  if(a==='exit'){tasks.cancelAll();state.app='EXITING';state.message='演示：正在停止任务并安全退出。使用评审工具可重置。';render();}
});
$('#back').onclick=back;$('#task').onclick=()=>go('add');$('#reset').onclick=()=>{$('#scenario').value='normal';reset();};
$('#home-return').onclick=()=>{page='home';history=[];state.catalogIssue=null;waitingFocus=null;render();$('.detail-hit').focus();};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&page!=='home')back();});
$('#scenario').onchange=e=>{
  const value=e.target.value;reset();
  const phases={download:'DOWNLOADING',unknown:'DOWNLOADING',verify:'VERIFYING',commit:'COMMITTING',partial:'PARTIAL',failed:'FAILED',cancelled:'CANCELLED',installed:'INSTALLED'};
  if(value==='empty'){state.models=[];state.active=null;state.session='NONE';state.settings='MISSING';}
  if(value==='none'){state.active=null;state.session='NONE';}
  if(value==='loading'){state.catalog='LOADING';state.app='BOOTING';state.active=null;state.session='NONE';page='operators';}
  if(['searching','notfound','network'].includes(value)){state.search={searching:'SEARCHING',notfound:'NOT_FOUND',network:'FAILED'}[value];state.query=names[1];page='add';}
  if(phases[value]){
    state.search='SUCCEEDED';state.searchWho=state.installWho=1;state.query=names[1];state.install=phases[value];state.progress=12;state.unknown=value==='unknown';state.currentInstallId='amiya-solo';
    state.models=state.models.filter(m=>m.id!=='amiya-solo'&&(value!=='failed'||m.id!=='amiya-default'));
    state.installItems={'amiya-default':value==='failed'?'FAILED':'ALREADY_INSTALLED','amiya-solo':['partial','failed'].includes(value)?'FAILED':value==='cancelled'?'CANCELLED':state.install};
    if(value==='installed')state.models.push({...targetsFor(1)[1]});page='add';
  }
  if(['switch','rollback','restored'].includes(value)){state.selected=value==='restored'?null:'amiya-default';state.session=value==='switch'?'SWITCH_ACTIVATING':value==='rollback'?'ROLLING_BACK':'ACTIVE';state.sessionError=value==='restored'?'切换到阿米娅(医疗)未完成，已恢复缪尔赛思。可再次选择阿米娅重试。':'';page='operators';}
  if(value==='degraded'){state.active=null;state.session='DEGRADED';state.sessionError='目标启动与原干员恢复均失败。请选择有效干员重新启动。';page='operators';}
  if(value==='corrupt'){state.settings='CORRUPT';page='system';}if(value==='catalog-error'){state.catalog='ERROR';page='operators';}
  if(value==='angelina'){state.active='angelina-default';page='detail';}
  if(value==='preview-failed'){state.active='angelina-default';state.previewFault=true;page='detail';}
  if(value==='long'){state.models.push({id:'char_1037_amiya3__building_model_variant_02_with_stable_identifier',who:1,skin:'寰宇独奏 · 多模型长名称排版压力演示',valid:true});page='operators';}
  if(value==='exit'){state.app='EXITING';page='system';}
  if(page!=='home')history=['home'];render();
};

function paintHomeIdentity(doc,name,label){
  const chinese=doc.querySelector('[data-identity-above]');
  const english=[...doc.querySelectorAll('text')].find(t=>t.getAttribute('x')==='109'&&t.getAttribute('y')==='317.5');
  const width=Math.min(1280,doc.defaultView.innerWidth,doc.defaultView.innerHeight*16/9),scale=width/1280;
  const leading=(width<1100?30:32)/scale,maxWidth=250;
  function wrap(node,value){
    const lines=[];let line='';
    const measure=text=>{node.textContent=text;return node.getComputedTextLength();};
    for(const word of value.trim().split(/\s+/)){
      if(measure(word)>maxWidth){
        if(line){lines.push(line);line='';}
        for(const character of word){if(line&&measure(line+character)>maxWidth){lines.push(line);line='';}line+=character;}
      }else if(line&&measure(line+' '+word)>maxWidth){lines.push(line);line=word;}
      else line+=(line?' ':'')+word;
    }
    if(line)lines.push(line);return lines;
  }
  const chineseLines=wrap(chinese,name),englishLines=wrap(english,label);
  chinese.setAttribute('aria-label',name);english.setAttribute('aria-label',label);
  function write(node,lines,bottom){
    node.textContent='';
    lines.forEach((line,index)=>{const span=doc.createElementNS('http://www.w3.org/2000/svg','tspan');span.setAttribute('x','109');span.setAttribute('y',bottom-(lines.length-1-index)*leading);span.textContent=line;node.append(span);});
  }
  write(chinese,chineseLines,317.5-englishLines.length*leading);write(english,englishLines,317.5);
}
function paintScene() {
  if(!svgDoc) return;
  const secondary = page !== 'home';
  svgDoc.querySelector('#rail-carriage').style.transform = secondary ? 'translateX(-300px)' : 'translateX(0)';
  svgDoc.querySelector('.details').style.visibility = secondary ? 'hidden' : 'visible';
  const m = current(), who = m?.who;
  const texts = [...svgDoc.querySelectorAll('text')];
  for (const t of texts) {
    if(t.getAttribute('x') === '109') {
      t.style.visibility = secondary ? 'hidden' : 'visible';
      const y = t.getAttribute('y');
      if(t.dataset.typeRole==='body'&&y==='435')t.textContent=current()?'VIEW DETAILS':validModels().length?'SELECT OPERATOR':'ADD OPERATOR';
      if(y === '349' || t.dataset.homeStatus) {t.dataset.homeStatus='true';t.setAttribute('y','349');t.textContent=homePhase(state.session,state.app);}
    }
    if(t.getAttribute('x')==='530'&&(t.getAttribute('y')==='584.5'||t.dataset.nameplate)){t.dataset.nameplate='true';t.textContent='';t.style.display='none';}
    if(t.getAttribute('x') === '750' && t.getAttribute('y') === '584.5') t.textContent = m ? operatorCodes[who] : '—';
    if(t.dataset.typeRole === 'archive-number') t.textContent = m ? operatorCodes[who] : '—';
  }
  paintHomeIdentity(svgDoc,m?names[who]:'暂无驻留干员',m?english[who]:'NO OPERATOR');
  svgDoc.querySelector('#portrait-canvas').style.opacity = who === 0 ? '1' : '0';
  svgDoc.querySelector('.static-portrait').style.opacity = who === 0 ? '1' : '0';
  svgDoc.querySelector('#portrait-fallback').textContent = m ? 'PORTRAIT UNAVAILABLE' : 'NO OPERATOR';
  svgDoc.querySelector('#portrait-fallback').style.opacity=who===0?'0':'1';
  svgDoc.querySelector('#portrait-fallback').setAttribute('aria-hidden',String(who===0));
}

function initializeScene(){
  const doc=frame.contentDocument;
  if(!doc?.querySelector('#rail-carriage')||doc===svgDoc)return;
  svgDoc=doc;
  const style=svgDoc.createElement('style');style.textContent='main{padding:0;height:100vh}.toolbar{display:none!important}.preview{width:100%!important}#rail-carriage{cursor:default;transition:transform 560ms cubic-bezier(.16,1,.3,1)}#primary-menu{visibility:hidden}#portrait-canvas,.static-portrait,#portrait-fallback{transition:opacity 360ms cubic-bezier(.22,1,.36,1)}@media(prefers-reduced-motion:reduce){#rail-carriage,#portrait-canvas,.static-portrait,#portrait-fallback{transition:none}}';svgDoc.head.append(style);
  const fallback=svgDoc.createElementNS('http://www.w3.org/2000/svg','text');fallback.id='portrait-fallback';fallback.setAttribute('x','640');fallback.setAttribute('y','370');fallback.setAttribute('text-anchor','middle');fallback.setAttribute('font-size','12');fallback.setAttribute('fill','#50564c');svgDoc.querySelector('#rail-carriage').append(fallback);
  svgDoc.querySelector('#scene').classList.remove('test-a');
  svgDoc.querySelectorAll('button,a').forEach(el=>el.tabIndex=-1);
  svgDoc.addEventListener('keydown',e=>{if(e.key==='Escape' && page!=='home') back();});
  svgDoc.defaultView.addEventListener('resize',paintScene);
  svgDoc.fonts.ready.then(paintScene);
  paintScene();
}
reset();
frame.addEventListener('load',initializeScene);
initializeScene();
