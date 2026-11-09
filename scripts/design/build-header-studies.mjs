import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const root=process.cwd(),out='docs/product/experiments/r20-baseline/depth-10/';
fs.mkdirSync(out,{recursive:true});
const source=fs.readFileSync('docs/product/experiments/r20-baseline/depth-09/index.html','utf8');
const oldHeader=/<text x="45" y="67"[^>]*>RHODES ISLAND<\/text><g data-compact-shift="26"[^>]*>[\s\S]*?<\/g>/;
if(!oldHeader.test(source))throw Error('Fixed outer header boundary missing');
const text=(s,x,y,size,min=11.5,weight=300,extra='')=>`<text x="${x}" y="${y}" font-size="${size}" data-base-font="${size}" data-min-font="${min}" font-weight="${weight}" fill="${weight===400?'#50564c':'#383b35'}" ${extra}>${s}</text>`;
const headers={
 a:text('OPERATOR / RESIDENCE',45,75,27,21,300,'letter-spacing=".1"')+text('RHODES ISLAND',1235,70,11.5,11.5,400,'text-anchor="end" letter-spacing=".25"'),
 b:text('RHODES ISLAND',45,70,11.5,11.5,400,'letter-spacing=".25"')+text('OPERATOR / RESIDENCE',640,74,23,19.5,300,'text-anchor="middle" letter-spacing=".25"'),
 c:text('RHODES',45,57,16,14,400,'letter-spacing=".5"')+text('ISLAND',45,80,16,14,400,'letter-spacing=".5"')+text('OPERATOR',209,57,20,17,300,'letter-spacing=".15"')+text('RESIDENCE',209,80,20,17,300,'letter-spacing=".15"')
};
const variants=Object.entries(headers).map(([id,content])=>`<g id="header-${id}" data-header-variant="${id}" display="${id==='b'?'inline':'none'}">${content}</g>`).join('');
let html=source.replace(oldHeader,variants).replaceAll('A9 · 半透明档案夹层','H1 · 顶部排版对比');
html=html.replace('<span class="rail-controls">','<span class="header-controls" aria-label="顶部排版方案"><button data-header="a" aria-pressed="false">A 标题左置</button><button data-header="b" aria-pressed="true">B 中轴门楣</button><button data-header="c" aria-pressed="false">C 双列铭牌</button></span><span class="rail-controls">');
html=html.replace('<a href="http://127.0.0.1:48728/?v=a8-1">A8 原稿</a>','<a href="http://127.0.0.1:48729/?v=a9-1">A9 原稿</a>');
const runtime=`(() => {const buttons=document.querySelectorAll('[data-header]');const names={a:'A · 标题左置 / 品牌右置',b:'B · 中轴门楣 / 品牌左置',c:'C · 双列铭牌 / 两行对齐'};function select(id){if(!names[id])id='b';document.querySelectorAll('[data-header-variant]').forEach(g=>g.setAttribute('display',g.dataset.headerVariant===id?'inline':'none'));buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.header===id)));document.querySelector('#status').textContent='H1 顶部排版对比 · '+names[id];const url=new URL(location.href);url.searchParams.set('header',id);history.replaceState(null,'',url);}buttons.forEach(b=>b.addEventListener('click',()=>select(b.dataset.header)));document.fonts.ready.then(()=>select(new URLSearchParams(location.search).get('header')||'b'));})();`;
html=html.replace('</html>',`<script>${runtime}</script></html>`);
fs.writeFileSync(out+'index.html',html);
const require=createRequire(path.join(root,'.cache/design-runtime/package.json')),{Resvg}=require('@resvg/resvg-js');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const a=html.indexOf('<svg xmlns='),b=html.indexOf('</svg></div><div class="toolbar"',a)+6;
const scene=html.slice(a,b);
const show=(svg,id)=>svg.replace(/(<g id="header-([abc])" data-header-variant="[abc]" display=")[^"]+/g,(_,prefix,key)=>prefix+(key===id?'inline':'none'));
const render=svg=>new Resvg(svg,{font:{fontFiles,loadSystemFonts:false}}).render().asPng();
for(const id of ['a','b','c'])for(const width of [1280,1152,960]){
 let svg=show(scene,id).replace('width="1280" height="720" viewBox="0 0 1280 720"',`width="${width}" height="${width*9/16}" viewBox="0 0 1280 720"`);
 svg=svg.replace(/font-size="[^"]+" data-base-font="([^"]+)" data-min-font="([^"]+)"/g,(_,base,min)=>`font-size="${Math.max(+base,+min/(width/1280))}" data-base-font="${base}" data-min-font="${min}"`);
 fs.writeFileSync(out+`header-${id}-${width}.png`,render(svg));
}
const defs=scene.match(/<defs>[\s\S]*?<\/defs>/)[0];
const strips=Object.entries(headers).map(([id,content],i)=>`<g transform="translate(0 ${i*160})"><rect width="1280" height="130" fill="url(#wall)"/><path d="M0 129.5H1280" stroke="#8d9385" stroke-width=".8"/><g font-family="Manrope">${content}</g></g>`).join('');
fs.writeFileSync(out+'section.png',render(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="450" viewBox="0 0 1280 450">${defs}<rect width="1280" height="450" fill="#c9c7bf"/>${strips}</svg>`));
fs.writeFileSync(out+'experiment.json',JSON.stringify({revision:10,sourceSHA256:createHash('sha256').update(source).digest('hex'),scope:'Top outer brand and title only; cassette, inner archive text, menu and glass unchanged',variants:{a:'Title left / brand right, common single-line rhythm',b:'Title aligned to cassette centre axis / quiet brand left',c:'Two compact columns with shared two-line baselines'},default:'b',sizes:[1280,1152,960]},null,2));
console.log('Header studies: http://127.0.0.1:48730/?header=b');
