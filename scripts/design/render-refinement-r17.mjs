import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const font={fontFiles:['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f)),loadSystemFonts:false};
const text=(s,x,y,size,weight=400,color='#50564c',spacing=0,family='Manrope')=>`<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${color}" letter-spacing="${spacing}">${s}</text>`;
const line=(x,y,x2,y2,c='#a4a69b')=>`<path d="M${x} ${y}L${x2} ${y2}" stroke="${c}" stroke-width=".8"/>`;
const samples=[['saria','SARIA'],['silence','SILENCE'],['muelsyse','MUELSYSE']];
const render=s=>new Resvg(s,{font}).render().asPng();
const hash=b=>createHash('sha256').update(b).digest('hex');
const records=[];
for(const [id,name] of samples){
 const original=fs.readFileSync(path.join(root,`.cache/design-review/operator-${id}-r14.svg`),'utf8');
 const defs=original.match(/<defs>[\s\S]*?<\/defs>/)[0];
 const first=original.indexOf('<g transform="scale(1)">');
 const last=original.lastIndexOf('<text',original.indexOf('>001 / ACTIVE</text>'));
 if(first<0||last<=first)throw Error('R14 composition anchor missing');
 const cassette=original.slice(first,last);
 for(const width of [1280,1152,960]){
  const k=width/1280;
  const micro=Math.max(11,10/k),meta=Math.max(12,11/k),body=Math.max(14,13/k),nav=Math.max(15,14/k);
  const sep=width===960?193:180, titleX=sep+29;
  let ui='';
  ui+=text('RHODES ISLAND',45,40,micro,400,'#50564c',.2);
  ui+=text('R&amp;D DEPT. PRODUCT',45,56,micro,400,'#50564c',.05);
  ui+=text('VER. 0.6',45,72,micro,400,'#50564c',.2);
  ui+=line(sep,31,sep,75,'#93978b');
  ui+=text('OPERATOR / RESIDENCE',titleX,54,25,300,'#383b35',.3);
  ui+=text('RHODES ISLAND TERMINAL',titleX,77,micro,400,'#50564c',.15);
  ui+=text('RHODES ISLAND',1062,47,micro,400,'#50564c',.25)+line(1062,66,1228,66);
  ui+=text(name,109,306,29,300,'#383b35',.15);
  ui+=text('001 / ACTIVE',109,335,meta,400,'#50564c',.45);
  ui+=text('CURRENT DESKTOP OPERATOR',109,381,body,400,'#50564c');
  ui+=text('ELITE 0 PORTRAIT',109,405,body,400,'#50564c');
  ui+=text('VIEW DETAILS',109,455,body,400,'#383b35',.15);
  ui+='<path d="M270 450h19m-6-5 6 5-6 5" stroke="#50564c" stroke-width="1.1" fill="none"/>'+line(109,469,289,469,'#7b8173');
  ui+=line(1005,287,1005,451);
  ['PRESENCE','OPERATORS','ADD OPERATOR','SYSTEM'].forEach((label,i)=>{
   const y=306+i*44;
   ui+=text(`0${i+1}`,1024,y,meta,400,'#50564c',.35);
   ui+=text(label,1060,y,nav,i===0?400:300,i===0?'#383b35':'#50564c',.1);
  });
  ui+='<circle cx="1005" cy="301" r="3.2" fill="#bf873e"/>';
  ui+=text('罗德岛干员驻留终端',45,688,Math.max(12,12/k),400,'#50564c',0,'Noto Sans SC');
  ui+='<circle cx="1091" cy="684" r="3" fill="#dba354"/>';
  ui+=text('LOCAL / ACTIVE',1107,688,Math.max(12,11/k),400,'#50564c',.15);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${width*9/16}" viewBox="0 0 1280 720"><title>罗德岛干员驻留终端 · R17 — ${name} / R14 typography refinement</title>${defs}<g font-family="Manrope"><rect width="1280" height="720" fill="url(#wall)"/><g stroke="#a4a69b" stroke-width="1"><path d="M0 113H1280 M0 605H1280"/><path d="M45 663H1228"/></g>${cassette}${ui}</g></svg>`;
  fs.writeFileSync(path.join(root,`.cache/design-review/refinement-${id}-r17-${width}.svg`),svg);
  fs.writeFileSync(path.join(out,`residence-${id}-r17-${width}.png`),render(svg));
  if(width===1280){
   const crop=s=>s.replace(/width="1280" height="720" viewBox="0 0 1280 720"/,'width="272" height="472" viewBox="504 113 272 472"');
   const before=hash(render(crop(original))),after=hash(render(crop(svg)));
   if(before!==after)throw Error(`${id}: preserved center changed`);
   records.push({id,centerBeforeSha256:before,centerAfterSha256:after,identical:true});
  }
 }
}
const report={version:'R17',baseline:'R14 with R13 A portrait filter',scope:'Peripheral typography only; retained original scene and official portraits; no image generation',sizes:[1280,1152,960],centerRegion:{x:504,y:113,width:272,height:472},centerVerification:records};
fs.writeFileSync(path.join(out,'residence-refinement-r17-verification.json'),JSON.stringify(report,null,2));
const figures=samples.map(([id,name])=>`<section id="${id}" class="operator"><h2>${name}</h2><div class="compare"><input type="radio" name="version-${id}" id="old-${id}" class="old"><label for="old-${id}">R14 原稿</label><input type="radio" name="version-${id}" id="new-${id}" class="new" checked><label for="new-${id}">R17 精修</label><div class="frame">${[14,17].map(r=>`<div class="v${r}">${[1280,1152,960].map(w=>`<a data-size="${w}" href="residence-${id}-r${r}-${w}.png"><img loading="lazy" width="${w}" height="${w*9/16}" src="residence-${id}-r${r}-${w}.png" alt="${name} R${r} ${w}×${w*9/16}"></a>`).join('')}</div>`).join('')}</div></div></section>`).join('');
const gallery=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>R14 → R17 · 原风格精修对照</title><style>
*{box-sizing:border-box}body{margin:0;padding:28px clamp(16px,4vw,60px);background:#efede7;color:#383b35;font-family:Arial,"Microsoft YaHei",sans-serif}h1,h2{font-weight:400}h1{font-size:25px}h2{font-size:21px;letter-spacing:.6px}p{line-height:1.8;max-width:84ch;font-size:14px}a{color:#4d5b44;text-underline-offset:4px}nav{display:flex;gap:24px;margin:24px 0;flex-wrap:wrap}input[type=radio]{accent-color:#59644e;vertical-align:middle;margin:0 6px 0 16px}label{cursor:pointer;display:inline-block;padding:10px 8px;font-size:14px}input:checked+label{background:#dedfd5;color:#25321f}input:focus-visible+label,a:focus-visible{outline:2px solid #795c2f;outline-offset:3px}::selection{background:#dacba8}.operator{margin:42px 0 56px;padding-top:18px;border-top:1px solid #b7baae}.frame{margin-top:18px;width:100%;max-width:1280px;aspect-ratio:16/9;overflow:hidden;background:#d8d5cd}.frame a{display:none}.frame img{width:100%;height:auto;display:block}.v14{display:none}.old:checked~.frame .v14{display:block}.old:checked~.frame .v17{display:none}#w1280:checked~#gallery [data-size="1280"],#w1152:checked~#gallery [data-size="1152"],#w960:checked~#gallery [data-size="960"]{display:block}#w1152:checked~#gallery .frame{max-width:1152px}#w960:checked~#gallery .frame{max-width:960px}footer{font-size:13px;line-height:1.85;padding-top:24px;border-top:1px solid #b7baae}
</style><h1>R14 → R17 · 原风格精修</h1><p>回到 R14。中心盒体、槽位、人物裁切、柔彩滤镜与墙面色调保留；本轮只调整外围排版。三位角色的中心区域已验证渲染结果完全一致。</p><nav><a href="#saria">塞雷娅</a><a href="#silence">赫默</a><a href="#muelsyse">缪尔赛思</a><a href="residence-refinement-r17-verification.json">保留区域验证记录</a></nav><p>选择尺寸，再点击各角色的「R14 原稿 / R17 精修」原位切换。图片始终同尺寸；窄屏按可用宽度缩放，点击图片打开原图。</p><input type="radio" name="size" id="w1280" checked><label for="w1280">1280 × 720</label><input type="radio" name="size" id="w1152"><label for="w1152">1152 × 648</label><input type="radio" name="size" id="w960"><label for="w960">960 × 540</label><main id="gallery">${figures}</main><footer>调整：姓名改为轻字重并置于状态前；导航编号与名称分列，首行与姓名共用基线；顶部小字提高字号与对比度；最小窗口单独补偿功能文字尺寸；页脚规则线对齐品牌边界。<br>本轮无图像生成、无新增参考图、无生产页面改动。人物使用 R14 已有的官方 E0 图与 R13 A 滤镜。编号、ACTIVE、版本标识沿用设计样例，不代表当前运行数据。此页仅供静态方案比较，不模拟产品操作。</footer></html>`;
fs.writeFileSync(path.join(out,'residence-refinement-r17-review.html'),gallery);
console.log(JSON.stringify(report));
