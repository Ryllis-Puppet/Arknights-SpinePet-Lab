import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const root=process.cwd(),out='docs/product/experiments/r20-baseline/depth-11/';
if(fs.existsSync(out+'FROZEN.md'))throw Error('T1.2 is frozen. Create a new experiment and output directory for further changes.');
fs.mkdirSync(out,{recursive:true});
const source=fs.readFileSync('docs/product/experiments/r20-baseline/depth-10/index.html','utf8');
const tokens=JSON.parse(fs.readFileSync('scripts/design/residence-type-tokens.json','utf8'));
let html=source.replace(/<g id="header-([bc])"[\s\S]*?<\/g>/g,'').replace('<g id="header-a" data-header-variant="a" display="none">','<g id="header-a" display="inline">');
html=html.replace(/<span class="header-controls"[\s\S]*?<\/span>/,'').replace(/<script>\(\(\) => \{const buttons=document.querySelectorAll\('\[data-header\]'\)[\s\S]*?<\/script>/,'');
if(html.includes('data-header-variant'))throw Error('Unselected header variants remain');
html=html.replaceAll('H1 · 顶部排版对比','T1.2 · A方案双行姓名').replace('<a href="http://127.0.0.1:48729/?v=a9-1">A9 原稿</a>','<a href="http://127.0.0.1:48730/?header=a">A 排版原稿</a>');
const inventory=[];
html=html.replace(/<text\b([^>]*)>([^<]*)<\/text>/g,(_,attrs,content)=>{
 const x=Number(attrs.match(/\bx="([^"]+)"/)?.[1]);
 let role='caption';
 if(content==='OPERATOR / RESIDENCE')role='title';
 else if(content==='MUELSYSE'&&x===109)role='identity';
 else if(['DESKTOP OPERATOR','VIEW DETAILS','OPERATORS','SYSTEM'].includes(content))role='body';
 else if(content==='001'&&x===744)role='archive-number';
 else if(['OPERATOR ARCHIVE','ELITE 0 PORTRAIT'].includes(content)||(content==='RHODES ISLAND'&&x===547))role='print';
 const t=tokens[role];
 attrs=attrs.replace(/\s(?:font-size|font-weight|letter-spacing|data-base-font|data-min-font)="[^"]*"/g,'');
 if(content==='RHODES ISLAND'&&x===1235)attrs=attrs.replace('y="70"','y="75"');
 inventory.push({content,x,role});
 return `<text${attrs} data-type-role="${role}" font-size="${t.size}" font-weight="${t.weight}" letter-spacing="${t.tracking}">${content}</text>`;
});
const caption=tokens.caption;
const chinese=(content,extra='')=>`<tspan font-family="Noto Sans SC" data-type-role="caption" data-type-gap="16" dx="16" font-size="${caption.size}" font-weight="${caption.weight}" letter-spacing="${caption.tracking}" fill="#50564c" ${extra}>${content}</tspan>`;
const identity=tokens.identity;
const chineseName=`<text x="109" y="${317.5-identity.leading}" data-identity-above="317.5" font-family="Noto Sans SC" data-type-role="identity" font-size="${identity.size}" font-weight="${identity.weight}" letter-spacing="${identity.tracking}" fill="#383b35">缪尔赛思</text>`;
html=html.replace(/(<text[^>]*data-type-role="identity"[^>]*>MUELSYSE<\/text>)/,chineseName+'$1');
const translations={OPERATORS:'干员',SYSTEM:'系统'};
inventory.push({content:'缪尔赛思',parent:'MUELSYSE',role:'identity',position:'Above English name, same left edge and type role'});
for(const [label,translation] of Object.entries(translations)){
 const pattern=new RegExp('(<text[^>]*data-type-role="body"[^>]*>'+label+')(<\\/text>)');
 if(!pattern.test(html))throw Error('Menu label missing: '+label);
 html=html.replace(pattern,(_,start,end)=>start+chinese(translation,'class="nav-translation" opacity="0" pointer-events="none"')+end);
 inventory.push({content:translation,parent:label,role:'caption',visibility:'Parent menu row hover only'});
}
html=html.replace('</defs>','<style>.nav-translation{opacity:0;transition:opacity 180ms ease-out}.nav-row:hover .nav-translation{opacity:1}@media(prefers-reduced-motion:reduce){.nav-translation{transition:none}}</style></defs>');
const chineseFont=fs.readFileSync('.cache/design-assets/NotoSansSC-Bilingual-Regular.ttf').toString('base64');
const fontFace=/@font-face\{font-family:'Noto Sans SC';[^}]+\}/;
if(!fontFace.test(html))throw Error('Chinese font-face missing');
const chineseLight=fs.readFileSync('.cache/design-assets/NotoSansSC-Identity-Light.ttf').toString('base64');
html=html.replace(fontFace,`@font-face{font-family:'Noto Sans SC';font-weight:300;src:url(data:font/ttf;base64,${chineseLight})}@font-face{font-family:'Noto Sans SC';font-weight:400;src:url(data:font/ttf;base64,${chineseFont})}`);
const fitStart=html.indexOf("const preview=document.querySelector('.preview'),tools=document.querySelector('.toolbar');");
const fitEnd=html.indexOf('document.fonts.ready.then(fit);fit();',fitStart);
if(fitStart<0||fitEnd<fitStart)throw Error('Old responsive type-fit boundary missing');
const fit=`const preview=document.querySelector('.preview'),tools=document.querySelector('.toolbar');const typeTokens=${JSON.stringify(tokens)};function fit(){const reserve=tools.getBoundingClientRect().height+12;const width=Math.min(1280,innerWidth-24,Math.max(240,(innerHeight-24-reserve)*16/9));preview.style.width=width+'px';const scale=width/1280;const compact=width<1100;document.querySelectorAll('[data-type-role]').forEach(node=>{const role=typeTokens[node.dataset.typeRole];const size=role.scaleWithMaterial?role.size:(compact?role.compact:role.size)/scale;node.setAttribute('font-size',size);if(node.dataset.typeGap)node.setAttribute('dx',Number(node.dataset.typeGap)/scale);if(node.dataset.identityAbove)node.setAttribute('y',Number(node.dataset.identityAbove)-(compact?role.compactLeading:role.leading)/scale);});}new ResizeObserver(fit).observe(tools);addEventListener('resize',fit);document.fonts.ready.then(fit);fit();`;
html=html.slice(0,fitStart)+fit+html.slice(fitEnd+'document.fonts.ready.then(fit);fit();'.length);
html=html.replace('.toolbar{font-size:11px;gap:5px}', '.toolbar{font-size:12px;gap:5px}');
fs.writeFileSync(out+'index.html',html);
fs.writeFileSync(out+'experiment.json',JSON.stringify({revision:11,header:'A, fixed',tokens,inventory,compactBreakpoint:1100,sourceSHA256:createHash('sha256').update(source).digest('hex'),scope:'Text roles and fixed A header only; physical geometry, official portrait, filters, archive layers and motion retained'},null,2));
const require=createRequire(path.join(root,'.cache/design-runtime/package.json')),{Resvg}=require('@resvg/resvg-js');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Bilingual-Regular.ttf','NotoSansSC-Identity-Light.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const a=html.indexOf('<svg xmlns='),b=html.indexOf('</svg></div><div class="toolbar"',a)+6;
for(const width of [1280,1152,960]){
 let svg=html.slice(a,b).replace('width="1280" height="720" viewBox="0 0 1280 720"',`width="${width}" height="${width*9/16}" viewBox="0 0 1280 720"`);
 svg=svg.replace(/(<(?:text|tspan)[^>]*data-type-role="([^"]+)"[^>]*font-size=")[^"]+/g,(_,prefix,id)=>{const t=tokens[id];return prefix+(t.scaleWithMaterial?t.size:(width<1100?t.compact:t.size)/(width/1280));});
 svg=svg.replace(/(data-type-gap="16" dx=")[^"]+/g,(_,prefix)=>prefix+16/(width/1280));
 svg=svg.replace(/<text\b([^>]*data-identity-above="317.5"[^>]*)>/g,(_,attrs)=>'<text'+attrs.replace(/\by="[^"]+"/,`y="${317.5-(width<1100?identity.compactLeading:identity.leading)/(width/1280)}"`)+'>');
 // Browser @font-face aliases the family; resvg resolves the font's internal family name.
 svg=svg.replace('data-identity-above="317.5" font-family="Noto Sans SC"','data-identity-above="317.5" font-family="Noto Sans SC Light"');
 // resvg does not consistently honour opacity on text spans; export the resting state explicitly.
 svg=svg.replace(/<tspan[^>]*class="nav-translation"[^>]*>[\s\S]*?<\/tspan>/g,'');
 fs.writeFileSync(out+`integrated-${width}.png`,new Resvg(svg,{font:{fontFiles,loadSystemFonts:false}}).render().asPng());
}
console.log('T1 A header and semantic type: http://127.0.0.1:48731/');
