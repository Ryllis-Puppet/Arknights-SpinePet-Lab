// Shared themed select presentation; original selects retain their change contracts.
(() => {
  let openMenu;
  function close(restore=false){if(!openMenu)return;const {menu,trigger}=openMenu;menu.remove();trigger.setAttribute('aria-expanded','false');if(restore&&trigger.isConnected)trigger.focus();openMenu=null;}
  function show(select,trigger){
    if(select.disabled)return;
    if(openMenu?.trigger===trigger){close();return;}close();
    const menu=document.createElement('ul');menu.className=select.id==='outfit'?'select-menu outfit-menu':'select-menu';menu.id=select.id+'-options';menu.setAttribute('role','listbox');menu.setAttribute('aria-label',trigger.getAttribute('aria-label'));
    const options=[...select.options];let index=Math.max(0,select.selectedIndex);
    function choose(i){if(options[i].disabled)return;select.value=options[i].value;close(true);select.dispatchEvent(new Event('change',{bubbles:true}));refresh();}
    options.forEach((option,i)=>{const item=document.createElement('li');item.setAttribute('role','option');item.setAttribute('aria-selected',String(i===select.selectedIndex));item.setAttribute('aria-disabled',String(option.disabled));item.tabIndex=-1;item.textContent=option.textContent;item.onclick=()=>choose(i);menu.append(item);});
    document.body.append(menu);const r=trigger.getBoundingClientRect();
    if(select.id==='outfit'){
      const footer=document.querySelector('.operator-page .bottom')?.getBoundingClientRect();
      menu.style.maxHeight=Math.max(32,Math.min(160,(footer?.top??innerHeight)-r.top-12))+'px';
    }
    const height=Math.min(menu.scrollHeight,parseFloat(getComputedStyle(menu).maxHeight)||240);menu.style.width=Math.max(r.width,180)+'px';menu.style.left=Math.max(8,Math.min(r.left,innerWidth-menu.offsetWidth-8))+'px';menu.style.top=(select.id==='outfit'?r.top+4:r.bottom+height+12>innerHeight?Math.max(8,r.top-height-6):r.bottom+6)+'px';
    trigger.setAttribute('aria-expanded','true');openMenu={menu,trigger,select};menu.children[index].focus();
    menu.onkeydown=e=>{if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();index=e.key==='Home'?0:e.key==='End'?options.length-1:(index+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;menu.children[index].focus();}else if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(index);}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);}else if(e.key==='Tab'){
      e.preventDefault();const candidates=[...document.querySelectorAll('button,input,a[href],[tabindex]')].filter(el=>el.tabIndex>=0&&!el.disabled&&!el.closest('[hidden]')&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden');
      const at=candidates.indexOf(trigger),target=candidates[at+(e.shiftKey?-1:1)];close();(target||trigger).focus();
    }};
  }
  function selectLabel(select){return document.querySelector('label[for="'+CSS.escape(select.id)+'"]')?.textContent?.trim()||(select.id==='outfit'?'切换时装':'选择');}
  function refresh(){
    if(openMenu&&(!openMenu.select.isConnected||openMenu.trigger.closest('[hidden]')))close();
    document.querySelectorAll('select').forEach(select=>{
      let wrapper=select.parentElement;
      if(!select.dataset.themed){
        select.dataset.themed='true';select.hidden=true;select.tabIndex=-1;
        wrapper=document.createElement('div');wrapper.className='theme-select';select.before(wrapper);wrapper.append(select);
        const trigger=document.createElement('button');trigger.type='button';trigger.className='select-trigger';trigger.dataset.selectFor=select.id;trigger.setAttribute('aria-haspopup','listbox');trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-controls',select.id+'-options');trigger.setAttribute('aria-label',select.id==='outfit'?'切换时装':'状态场景');wrapper.append(trigger);
        trigger.onclick=()=>show(select,trigger);trigger.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();show(select,trigger);}};
      }
      const trigger=wrapper.querySelector('.select-trigger');const text=select.selectedOptions[0]?.textContent||'';
      if(trigger.textContent!==text)trigger.textContent=text;
      trigger.setAttribute('aria-label',selectLabel(select)+'，当前：'+text);
      if(trigger.disabled!==select.disabled)trigger.disabled=select.disabled;
    });
  }
  window.refreshThemedSelects=refresh;
  new MutationObserver(refresh).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
  document.addEventListener('click',e=>{if(!e.target.closest('.theme-select,.select-menu'))close();});
  document.addEventListener('contextmenu',()=>close());
  addEventListener('resize',()=>close());document.addEventListener('scroll',e=>{if(!e.target.closest?.('.select-menu'))close();},true);refresh();
})();
