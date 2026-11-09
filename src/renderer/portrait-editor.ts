import { clampPortrait, zoomPortrait, type PortraitLayout } from "../main/product/portrait-layout";

export function createPortraitEditor(options: {
  viewport: HTMLElement; panel: HTMLElement;
  apply(layout: PortraitLayout): void;
  save(layout: PortraitLayout): Promise<PortraitLayout>;
  defaults():PortraitLayout;
  close(saved?: PortraitLayout): void;
}) {
  let draft: PortraitLayout | undefined, saving=false, revision=0;
  let drag: {id:number;x:number;y:number;start:PortraitLayout}|undefined;
  const surface=document.createElement("div"); surface.className="portrait-adjust-surface"; surface.tabIndex=0;
  surface.setAttribute("role","group");surface.setAttribute("aria-label","立绘构图画布，拖动移动，滚轮缩放，方向键微调，Escape取消");
  const dock=document.createElement("div");dock.className="portrait-adjust-dock";
  dock.innerHTML='<header class="panel-heading"><div><h1 tabindex="-1">ADJUST PORTRAIT</h1><p>调整当前立绘</p></div></header><div class="adjust-controls"><label for="portrait-scale">缩放 <output id="portrait-percent"></output></label><div class="adjust-scale"><button type="button" data-edit="minus" aria-label="缩小立绘">−</button><input id="portrait-scale" aria-label="立绘缩放比例" type="range" min="25" max="300" step="1"><button type="button" data-edit="plus" aria-label="放大立绘">＋</button></div><p>框内拖动 · 滚轮缩放<br>方向键微调 · Shift 加速<br>Escape 取消</p><p>仅保存到当前角色的这张立绘。</p></div><p class="error" role="status" id="portrait-save-status"></p><div class="bottom adjust-actions"><button type="button" data-edit="reset">恢复默认</button><button type="button" data-edit="cancel">取消</button><button type="button" data-edit="save">保存</button></div>';
  const range=dock.querySelector<HTMLInputElement>("input")!, output=dock.querySelector<HTMLOutputElement>("output")!, status=dock.querySelector<HTMLElement>("#portrait-save-status")!;
  function update(next:PortraitLayout) { draft=clampPortrait(next); options.apply(draft);range.value=String(Math.round(draft.scale*100));output.value=`${Math.round(draft.scale*100)}%`; }
  function position() {
    const r=options.viewport.getBoundingClientRect(), scale=r.width/1280;
    Object.assign(surface.style,{left:`${(527-300)*scale}px`,top:`${159.5*scale}px`,width:`${226*scale}px`,height:`${387.2*scale}px`});
  }
  const observer=new ResizeObserver(()=>{if(draft)position();});observer.observe(options.viewport);
  function end(saved?:PortraitLayout) { revision++;draft=undefined;drag=undefined;surface.remove();dock.remove();options.close(saved); }
  function zoom(scale:number, x=0,y=0) {if(draft&&!saving)update(zoomPortrait(draft,scale,x,y));}
  range.oninput=()=>zoom(Number(range.value)/100);
  surface.onwheel=event=>{if(!draft)return;event.preventDefault();const r=surface.getBoundingClientRect();zoom(draft.scale*Math.exp(-event.deltaY*.0015),(event.clientX-r.left)/r.width-.5,(event.clientY-r.top)/r.height-.5);};
  surface.onpointerdown=event=>{if(event.button!==0||!draft||saving)return;event.preventDefault();surface.focus();surface.setPointerCapture(event.pointerId);drag={id:event.pointerId,x:event.clientX,y:event.clientY,start:{...draft}};surface.classList.add("dragging");};
  surface.onpointermove=event=>{if(!drag||drag.id!==event.pointerId||saving)return;const r=surface.getBoundingClientRect();update({...drag.start,x:drag.start.x+(event.clientX-drag.x)/r.width,y:drag.start.y+(event.clientY-drag.y)/r.height});};
  const stop=()=>{drag=undefined;surface.classList.remove("dragging");};surface.onpointerup=stop;surface.onpointercancel=stop;surface.onlostpointercapture=stop;
  const keyboard=(event:KeyboardEvent)=>{
    if(!draft)return;
    if(event.key==="Escape"){event.preventDefault();event.stopImmediatePropagation();if(!saving)end();return;}
    if(event.target!==surface||saving)return;
    const delta=event.shiftKey?.025:.0025;
    if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)){event.preventDefault();event.stopImmediatePropagation();update({...draft,x:draft.x+(event.key==="ArrowLeft"?-delta:event.key==="ArrowRight"?delta:0),y:draft.y+(event.key==="ArrowUp"?-delta:event.key==="ArrowDown"?delta:0)});}
    if(event.key==="+"||event.key==="="){event.preventDefault();zoom(draft.scale*1.05);}
    if(event.key==="-"){event.preventDefault();zoom(draft.scale/1.05);}
  };
  window.addEventListener("keydown",keyboard,true);
  dock.onclick=event=>{
    const button=(event.target as HTMLElement).closest<HTMLButtonElement>("button");if(!button||!draft||saving)return;
    if(button.dataset.edit==="minus")zoom(draft.scale/1.05);
    if(button.dataset.edit==="plus")zoom(draft.scale*1.05);
    if(button.dataset.edit==="reset")update({...options.defaults()});
    if(button.dataset.edit==="cancel")end();
    if(button.dataset.edit==="save"){
      const ticket=revision, value={...draft};
      saving=true;status.textContent="正在保存…";range.disabled=true;dock.querySelectorAll("button").forEach(b=>b.disabled=true);
      void Promise.resolve().then(()=>options.save(value)).then(saved=>{if(ticket===revision)end(saved);}).catch(()=>{if(ticket===revision)status.textContent="保存失败，调整已保留，请重试。";}).finally(()=>{saving=false;range.disabled=false;dock.querySelectorAll("button").forEach(b=>b.disabled=false);});
    }
  };
  return {
    get active(){return !!draft;},
    get layout(){return draft;},
    open(layout:PortraitLayout){if(draft||saving)return;revision++;status.textContent="";options.panel.replaceChildren(dock);options.viewport.append(surface);update({...layout});position();surface.focus();},
    cancel(){if(draft)end();},
    dispose(){observer.disconnect();window.removeEventListener("keydown",keyboard,true);surface.remove();dock.remove();},
  };
}
