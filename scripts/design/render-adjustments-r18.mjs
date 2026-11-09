import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const files=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'];
const font={fontFiles:files.map(f=>path.join(root,'.cache/design-assets',f)),loadSystemFonts:false};
const roles=['muelsyse','saria','silence'];
const scenes=[];
for(const id of roles){
 for(const w of [1280,1152,960]){
  let svg=fs.readFileSync(path.join(root,`.cache/design-review/refinement-${id}-r17-${w}.svg`),'utf8').replace('· R17 —','· R18 —');
  // Terminate both wall panels at the actual cassette edge, eliminating the 20px dead strip.
  svg=svg.replace('<path d="M0 113H1280 M0 605H1280"/><path d="M45 663H1228"/>','<path d="M0 113H1280 M0 584H504 M776 584H1280"/>');
  svg=svg.replaceAll('y="563"','y="568"');
  svg=svg.replaceAll('y="688"','y="657"').replace('cy="684"','cy="653"');
  fs.writeFileSync(path.join(root,`.cache/design-review/adjustments-${id}-r18-${w}.svg`),svg);
  fs.writeFileSync(path.join(out,`residence-${id}-r18-${w}.png`),new Resvg(svg,{font}).render().asPng());
  if(w===1280){
   const re=/(<g clip-path="url\(#r12Portrait\)">)(<image [^>]+\/>)(<\/g>)/;
   if(!re.test(svg))throw Error('Portrait layer missing');
   svg=svg.replace(re,'$1<g class="portrait-motion">$2</g>$3');
   svg=svg.replace(/id="([^"]+)"/g,`id="${id}-$1"`).replace(/url\(#([^)]+)\)/g,`url(#${id}-$1)`);
   svg=svg.replace('<svg ','<svg role="img" aria-label="'+id.toUpperCase()+' official E0 portrait in residence terminal" ');
   scenes.push(`<section class="scene" data-role="${id}" ${id==='muelsyse'?'':'hidden'}>${svg}</section>`);
  }
 }
}
const fonts=files.map((f,i)=>`@font-face{font-family:'${i===2?'Noto Sans SC':'Manrope'}';font-weight:${i===0?300:400};src:url(data:font/ttf;base64,${fs.readFileSync(font.fontFiles[i]).toString('base64')}) format('truetype');font-display:block}`).join('');
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>R18.1 · 呼吸幅度调整</title><style>${fonts}
*{box-sizing:border-box}body{margin:0;background:#e0ddd6;color:#383b35;font-family:Manrope,'Microsoft YaHei',sans-serif}main{min-height:100svh;display:grid;place-content:center;padding:20px}.preview{width:min(1280px,calc(100vw - 40px))}.scene[hidden]{display:none}.scene svg{display:block;width:100%;height:auto;aspect-ratio:16/9}.portrait-motion{transform-box:view-box;transform-origin:640px 536px;animation:breathe 4.8s cubic-bezier(.45,0,.3,1) infinite}@keyframes breathe{0%,100%{transform:translateY(0) scale(1,1)}42%{transform:translateY(-.8px) scale(1.006,1.018)}58%{transform:translateY(-.7px) scale(1.0055,1.017)}}.paused .portrait-motion,.page-hidden .portrait-motion{animation-play-state:paused}@media(prefers-reduced-motion:reduce){.portrait-motion{animation:none}}.toolbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding-top:20px;font-size:12px}.toolbar span{margin-right:auto}button,a{font:inherit;color:inherit}button{background:transparent;border:1px solid #9fa496;padding:9px 14px;cursor:pointer}button[aria-pressed=true]{background:#ccd0c3;border-color:#747d68}button:hover{background:#d3d6ca}button:focus-visible,a:focus-visible{outline:2px solid #8a652f;outline-offset:4px}a{text-underline-offset:4px;margin-left:10px}::selection{background:#d8c59e}.note{font-size:12px;line-height:1.8;color:#50564c;margin-bottom:0}@media(max-width:700px){main{padding:8px}.preview{width:calc(100vw - 16px)}.toolbar{gap:6px}.toolbar span{flex-basis:100%}}
</style><main><div class="preview"><div id="stage">${scenes.join('')}</div><div class="toolbar" aria-label="设计预览控制"><span>R18.1 · 呼吸幅度调整</span>${roles.map(id=>`<button type="button" data-select="${id}" aria-pressed="${id==='muelsyse'}">${id.toUpperCase()}</button>`).join('')}<button type="button" id="motion" aria-pressed="false">暂停呼吸</button><a id="before" href="residence-muelsyse-r17-1280.png">R17 对照</a></div><p class="note">盒体底边与墙缝对齐，合并底部横线；盒内姓名、编号下移 5px。呼吸周期 4.8 秒，胸肩与头部起伏约 4–6px，吸气后短暂停留再缓慢呼出；系统启用减少动态效果时静止。此页为设计动效预览，ACTIVE 为示例。</p></div></main><script>
const stage=document.querySelector('#stage');
document.querySelectorAll('[data-select]').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.scene').forEach(scene=>scene.hidden=scene.dataset.role!==button.dataset.select);document.querySelectorAll('[data-select]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));document.querySelector('#before').href='residence-'+button.dataset.select+'-r17-1280.png'}));
document.querySelector('#motion').addEventListener('click',event=>{const paused=stage.classList.toggle('paused');event.currentTarget.setAttribute('aria-pressed',String(paused));event.currentTarget.textContent=paused?'继续呼吸':'暂停呼吸'});
document.addEventListener('visibilitychange',()=>stage.classList.toggle('page-hidden',document.hidden));
const observer=new IntersectionObserver(entries=>stage.classList.toggle('page-hidden',document.hidden||!entries[0].isIntersecting));observer.observe(stage);
</script></html>`;
fs.writeFileSync(path.join(out,'residence-adjustments-r18-live.html'),html);
console.log('R18: 9 PNGs and self-contained live portrait preview generated.');
