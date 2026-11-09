import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const root=process.cwd();
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const refined=process.argv.includes('--typeset');
const revision=refined?'r08':'r07';
const out=path.join(root,'docs/product/visuals');
const cache=path.join(root,'.cache/design-review');
fs.mkdirSync(cache,{recursive:true});
const png=p=>'data:image/png;base64,'+fs.readFileSync(path.join(root,p)).toString('base64');
const frame=png('docs/product/visuals/empty-operator-cassette.png');
const portrait=png('.cache/design-assets/amiya-e0.png');
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;');
const text=(s,x,y,size=12,fill='#50564c',weight=400,tracking=.65)=>`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}" letter-spacing="${tracking}">${escape(s)}</text>`;
function scene(W){
 const H=W*9/16,k=W/1280;
 const cx=W/2,bw=270*k,bh=470*k,bx=cx-bw/2,by=114*k;
 const lx=109*k,nx=1024*k,sy=297*k;
 const body=refined?14:12,nav=refined?14:W<1100?13:14,brand=W<1100?22:25;
 const navY=[250,294,338,382].map(y=>y*k);
 return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
 <title>罗德岛干员驻留终端 · Presence 首页 ${revision.toUpperCase()}</title>
 <desc>标准正视首页：加强功能文字，新增详情入口提示，并以裁切材质使盒体与槽位贴合。静态设计修订稿。</desc>
 <defs>
  <linearGradient id="wall" x1="0" y1="0" x2="1" y2=".65"><stop stop-color="#e5e0d9"/><stop offset="1" stop-color="#d1cec5"/></linearGradient>
  <linearGradient id="slot" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#72786b"/><stop offset=".025" stop-color="#acae9f"/><stop offset=".975" stop-color="#b5b4a7"/><stop offset="1" stop-color="#73796c"/></linearGradient>
  <filter id="material" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values=".42"/><feComponentTransfer><feFuncR type="linear" slope=".86" intercept=".06"/><feFuncG type="linear" slope=".86" intercept=".06"/><feFuncB type="linear" slope=".86" intercept=".06"/></feComponentTransfer></filter>
  <filter id="portrait" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/></filter>
  <clipPath id="portraitClip"><rect x="${cx-111*k}" y="${178*k}" width="${222*k}" height="${289*k}" rx="${4*k}"/></clipPath>
 </defs>
 <g font-family="Manrope,Segoe UI,sans-serif">
 <rect width="${W}" height="${H}" fill="url(#wall)"/>
 <g stroke="#a4a69b" stroke-width="1"><path d="M0 ${113*k}H${W} M0 ${605*k}H${W}"/><path d="M${58*k} ${663*k}H${1222*k}"/></g>
 ${text('RHODES ISLAND',45*k,42*k,8,'#72756b',400,.3)}
 ${text('R&D DEPT. PRODUCT',45*k,54*k,8,'#72756b',400,.3)}
 ${text('VER. 0.6',45*k,66*k,8,'#72756b',400,.3)}
 <path d="M${163*k} ${34*k}V${68*k}" stroke="#93978b"/>
 ${text('OPERATOR / RESIDENCE',193*k,55*k,brand,'#383b35',300,refined?.6:.3)}
 ${text('RHODES ISLAND TERMINAL',193*k,75*k,refined?10:9,refined?'#50564c':'#72756b',400,.3)}
 ${text('RHODES ISLAND',1062*k,46*k,9,'#383b35',400,.3)}
 <path d="M${1062*k} ${65*k}H${1228*k}" stroke="#a4a69b"/>
 <rect x="${bx-3*k}" y="${by-3*k}" width="${bw+6*k}" height="${bh+6*k}" fill="url(#slot)"/>
 <path d="M${bx-3*k} ${by+bh+3*k}V${by-3*k}H${bx+bw+3*k}" fill="none" stroke="#777e70" stroke-width="${1*k}" opacity=".65"/>
 <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="#c9c4b9"/>
 <g clip-path="url(#portraitClip)">
  <rect x="${cx-111*k}" y="${178*k}" width="${222*k}" height="${289*k}" fill="#cbc7bd"/>
  <image x="${cx-281*k}" y="${168*k}" width="${530*k}" height="${530*k}" xlink:href="${portrait}" opacity=".8" filter="url(#portrait)"/>
 </g>
 <svg x="${bx}" y="${by}" width="${bw}" height="${bh}" viewBox="228 40 572 1336" preserveAspectRatio="none" overflow="hidden">
  <image width="1024" height="1536" xlink:href="${frame}" filter="url(#material)" opacity=".88"/>
 </svg>
 <rect x="${cx-110*k}" y="${179*k}" width="${220*k}" height="${287*k}" rx="${4*k}" fill="#f5f0df" opacity=".055"/>
 ${text('001 / ACTIVE',lx,sy,12,'#50564c',400,.7)}
 ${text('AMIYA',lx,345*k,25,'#383b35',refined?400:300,refined?0:.4)}
 ${text('CURRENT DESKTOP OPERATOR',lx,383*k,body,'#50564c',400,refined?0:.25)}
 ${text('ELITE 0 PORTRAIT',lx,refined?383*k+22:403*k,body,'#50564c',400,refined?0:.25)}
 ${text('VIEW DETAILS',lx,451*k,refined?14:13,'#383b35',400,refined?.3:.7)}
 <g stroke="#50564c" fill="none" stroke-width="1.15"><path d="M${lx+130} ${446*k}h14m-5-5 5 5-5 5"/><path d="M${lx} ${462*k}H${lx+145}" opacity=".6"/></g>
 <path d="M${1005*k} ${231*k}V${393*k}" stroke="#a4a69b"/>
 <circle cx="${1005*k}" cy="${navY[0]-5}" r="3.2" fill="#bf873e"/>
 ${['01 / PRESENCE','02 / OPERATORS','03 / ADD OPERATOR','04 / SYSTEM'].map((s,i)=>text(s,nx,navY[i],nav,i===0?'#383b35':'#50564c',400,.45)).join('')}
 <text x="${45*k}" y="${(refined?688:687)*k}" font-family="${refined?'Noto Sans SC':'Microsoft YaHei,Noto Sans SC,sans-serif'}" font-size="${refined?12:W<1100?10:11}" fill="#50564c" font-weight="400" letter-spacing="0" xml:lang="zh-CN">罗德岛干员驻留终端</text>
 <circle cx="${1091*k}" cy="${684*k}" r="3" fill="#dba354"/>
 ${text('LOCAL / ACTIVE',1107*k,688*k,refined?12:W<1100?11:12,'#50564c',400,.2)}
 </g></svg>`;
}
const results=[];
for(const width of [1280,1152,960]){
 const svg=scene(width),source=path.join(cache,`homepage-${revision}-${width}.svg`);
 fs.writeFileSync(source,svg);
 const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf',...(refined?['NotoSansSC-Title-Regular.ttf']:[])].map(f=>path.join(root,'.cache/design-assets',f));
 const render=new Resvg(svg,{font:{fontFiles,loadSystemFonts:true,defaultFontFamily:'Manrope'}});
 const dest=path.join(out,`residence-home-${revision}-${width}.png`);
 fs.writeFileSync(dest,render.render().asPng());results.push({width,height:width*9/16,source,dest});
}
const luminance=h=>{const a=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*a[0]+.7152*a[1]+.0722*a[2]};
const contrast=(a,b)=>{const [hi,lo]=[luminance(a),luminance(b)].sort((x,y)=>y-x);return (hi+.05)/(lo+.05)};
const ratios=['#e5e0d9','#d1cec5'].map(b=>contrast('#50564c',b));
if(Math.min(...ratios)<4.5)throw new Error('Functional text contrast below 4.5:1');
console.log(JSON.stringify({results,functionalTextContrast:ratios.map(v=>+v.toFixed(2)),scope:'static homepage revision; Figma R06 unchanged'},null,2));
