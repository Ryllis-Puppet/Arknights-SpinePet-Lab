import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
const S = '"Noto Sans SC","Microsoft YaHei",sans-serif';
const E = '"Bahnschrift","Segoe UI",sans-serif';
const esc = v => String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const R = (x,y,w,h,fill,extra='') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
const L = (x1,y1,x2,y2,color='#9fa5a0',sw=1,extra='') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${sw}" ${extra}/>`;
const T = (x,y,value,size=16,color='#1d2523',weight=400,extra='') => `<text x="${x}" y="${y}" font-family='${S}' font-size="${size}" font-weight="${weight}" fill="${color}" ${extra}>${esc(value)}</text>`;
const ET = (x,y,value,size=12,color='#5e6a66',weight=500,extra='') => `<text x="${x}" y="${y}" font-family='${E}' font-size="${size}" font-weight="${weight}" fill="${color}" ${extra}>${esc(value)}</text>`;
const C = (cx,cy,r,fill,extra='') => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" ${extra}/>`;
const P = (d,stroke,sw=1,extra='') => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`;
const svg = (body,defs='') => `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs>${defs}</defs>${body}</svg>`;

function plate() {
  const defs=`<linearGradient id="plate" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fdfdf8" stop-opacity=".94"/><stop offset=".56" stop-color="#e9efea" stop-opacity=".78"/><stop offset="1" stop-color="#d4ded8" stop-opacity=".6"/></linearGradient><linearGradient id="line" x1="0" x2="1"><stop stop-color="#b9cbc1" stop-opacity=".1"/><stop offset=".5" stop-color="#879d92" stop-opacity=".55"/><stop offset="1" stop-color="#b9cbc1" stop-opacity=".1"/></linearGradient>`;
  let b=R(0,0,1280,720,'#edece4')+R(0,0,1280,9,'#242d2b');
  b+=L(48,64,1232,64,'#a4ada6')+ET(48,42,'R.I.  /  OPERATOR RESIDENCE',12,'#263330',600,'letter-spacing="2"')+T(956,42,'罗德岛干员驻留终端',15,'#263330',500);
  b+=ET(48,110,'01 / CURRENT PRESENCE',12,'#6d7772',600,'letter-spacing="1.8"')+T(48,193,'阿米娅',76,'#1c2522',500,'letter-spacing="-3"')+R(48,220,4,29,'#e89a43')+T(67,243,'正在驻留',20,'#2c3934',500)+L(48,275,352,275,'#aab5ad');
  b+=T(48,316,'寰宇独奏',16,'#26332d')+T(48,348,'基建模型',14,'#64716a')+ET(48,410,'SESSION / ACTIVE',12,'#6f7e74',600,'letter-spacing="1.4"')+L(48,427,350,427,'#bac4ba')+T(48,470,'桌面已连接',16,'#26332d');
  b+=R(48,527,300,52,'#1d2925')+T(72,560,'更换干员',16,'#f3f1e9',500)+ET(319,559,'↗',23,'#e7a450');
  b+=R(411,91,566,498,'url(#plate)','rx="9" stroke="#aabdb0" stroke-width="1.2"')+R(428,108,532,464,'none','rx="4" stroke="#dce5da"');
  b+=L(443,124,542,124,'#a5b8aa')+L(443,124,443,221,'#a5b8aa')+L(845,556,945,556,'#a5b8aa')+L(945,457,945,556,'#a5b8aa');
  b+=ET(446,147,'01 / PRESENCE PLATE',10,'#677a6f',600,'letter-spacing="1.5"')+ET(814,540,'RI-OP-001',11,'#677a6f',600,'letter-spacing="1"');
  // Abstract optical membrane: instrument material, not a fabricated portrait.
  for(let i=0;i<20;i++) b+=P(`M ${472+i*10} ${487-i*8} C ${455+i*7} ${380-i*3}, ${675+i*5} ${370-i*9}, ${718+i*5} ${120+i*8}`,'url(#line)',i%5===0?1.6:.7,`opacity="${(0.35+i*.018).toFixed(2)}"`);
  b+=P('M 530 488 C 597 430, 604 322, 704 255 C 783 205, 804 149, 815 124','#8ea599',1.5,'opacity=".45"')+P('M 503 496 C 597 501, 726 448, 824 474','#d18b4c',1,'opacity=".65"');
  for(const [x,y] of [[425,105],[963,105],[425,575],[963,575]]) b+=C(x,y,4,'#e1e7dd','stroke="#879a8d" stroke-width="1"');
  b+=ET(1026,110,'SYSTEM FACTS',12,'#6d7772',600,'letter-spacing="1.8"')+L(1026,128,1232,128,'#a9b3ab');
  for(const [y,label,value] of [[176,'当前会话','已激活'],[281,'资源','已就绪'],[386,'桌面','已连接']]){b+=T(1026,y,label,13,'#758078')+T(1026,y+38,value,25,'#26322d',500)+L(1026,y+58,1232,y+58,'#b8c2b8')}
  b+=L(48,625,1232,625,'#a4ada6')+R(48,645,4,28,'#e89a43')+T(66,667,'驻留',16,'#1f2b26',600)+T(229,667,'干员',16,'#65736a')+T(390,667,'接入',16,'#65736a')+ET(1033,666,'LOCAL / REVISION 01',11,'#6d7772',500,'letter-spacing="1"');
  return svg(b,defs);
}

function bulletin() {
  let b=R(0,0,1280,720,'#f4f3ed')+R(899,0,381,720,'#202b2b')+R(0,0,10,720,'#dd9146');
  b+=ET(52,48,'RHODES ISLAND  /  RESIDENCE TERMINAL',12,'#4b5a55',600,'letter-spacing="1.8"')+T(52,94,'罗德岛干员驻留终端',20,'#1d2927',500)+L(52,117,851,117,'#aeb7ae');
  b+=ET(52,169,'CURRENT OPERATOR   /   001',13,'#67736b',600,'letter-spacing="2"')+T(48,302,'阿米娅',124,'#1b2725',500,'letter-spacing="-7"');
  b+=R(56,346,6,35,'#dd9146')+T(81,376,'正在驻留',28,'#1d2b27',500)+ET(51,419,'ACTIVE SESSION',13,'#68766e',600,'letter-spacing="2"');
  b+=L(52,470,851,470,'#aeb7ae')+ET(52,500,'MODEL',12,'#6f7b73',600,'letter-spacing="1.5"')+T(52,544,'寰宇独奏 · 基建',23,'#29352e',500)+ET(530,500,'DESKTOP',12,'#6f7b73',600,'letter-spacing="1.5"')+T(530,544,'已连接',23,'#29352e',500);
  b+=L(52,591,851,591,'#aeb7ae')+T(52,633,'这位干员正在桌面运行',16,'#536159')+ET(767,635,'01 / 04',14,'#536159',600);
  b+=ET(945,47,'LOCAL INDEX',13,'#b4c4bd',600,'letter-spacing="2"')+L(945,70,1235,70,'#667570')+T(945,113,'干员',28,'#f0eee5',500);
  b+=R(930,147,7,107,'#dc9252')+ET(951,176,'01 / ACTIVE',12,'#e9ad70',600,'letter-spacing="1.5"')+T(951,219,'阿米娅',35,'#f2f0e6',500)+L(945,270,1235,270,'#596c65');
  b+=ET(951,306,'02 / INSTALLED',12,'#a6b6ad',600,'letter-spacing="1.5"')+T(951,351,'缄默德克萨斯',23,'#e4e9df',500)+T(951,383,'待选择',14,'#a4b4ac')+L(945,412,1235,412,'#596c65');
  b+=T(951,454,'＋  接入干员',18,'#e3eae1')+L(945,485,1235,485,'#596c65')+R(945,559,290,64,'#e9e8dc')+T(971,600,'更换干员',19,'#22302c',500)+ET(1193,600,'↗',23,'#22302c');
  b+=ET(945,675,'RESEARCH-LED  /  HUMAN-FIRST',10,'#9aaba2',500,'letter-spacing="1.4"');
  return svg(b);
}

function observation() {
  const defs=`<linearGradient id="film" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#e7eee8"/><stop offset=".58" stop-color="#d4e3da"/><stop offset="1" stop-color="#edf1e8"/></linearGradient>`;
  let b=R(0,0,1280,720,'#e3e8df')+R(0,0,1280,70,'#eaece5')+L(32,70,1248,70,'#9dad9e')+T(32,44,'罗德岛干员驻留终端',18,'#25332e',500)+ET(1004,44,'OPERATOR / 001',12,'#53665c',600,'letter-spacing="1.7"');
  // Horizontal optical film: a different information silhouette from the vertical plate.
  b+=R(30,91,1220,403,'url(#film)','rx="4" stroke="#a2b8a8"')+R(47,108,1186,369,'none','stroke="#c0d1c3"');
  for(let i=0;i<18;i++) b+=P(`M ${426+i*21} 472 C ${278+i*23} ${343-i*2}, ${427+i*14} ${198-i*4}, ${580+i*20} 112`,'#6f9c8a',i%4===0?1.25:.55,`opacity="${(0.12+i*.019).toFixed(2)}"`);
  b+=R(64,135,4,258,'#dc9352')+ET(84,165,'CURRENT PRESENCE',12,'#566e61',600,'letter-spacing="2"')+T(84,244,'阿米娅',78,'#20312a',500,'letter-spacing="-3"')+T(88,289,'正在驻留',21,'#344a3d',500)+L(88,321,324,321,'#9eb7a5')+T(88,356,'寰宇独奏',16,'#42564b')+T(88,384,'基建模型',14,'#607468');
  b+=ET(984,143,'LIVE / LOCAL',11,'#577065',600,'letter-spacing="1.5"')+L(983,157,1198,157,'#abc0ad')+T(984,197,'桌面已连接',17,'#30443a',500)+T(984,229,'资源已就绪',14,'#5d7164');
  b+=ET(66,466,'OBSERVATION FILM  /  001',10,'#577065',600,'letter-spacing="1.5"')+ET(1115,466,'16:9',11,'#577065',600);
  b+=R(0,516,1280,204,'#273631')+L(0,516,1280,516,'#1c2924')+ET(32,556,'SELECTED OPERATOR',11,'#9ab0a1',600,'letter-spacing="1.4"')+T(32,606,'缄默德克萨斯',28,'#ebefe5',500)+T(32,644,'已安装 · 待切换',14,'#aabcae');
  b+=L(424,539,424,679,'#657c6a')+ET(459,556,'CURRENT',11,'#9ab0a1',600,'letter-spacing="1.4"')+T(459,606,'阿米娅',28,'#ebefe5',500)+T(459,644,'驻留中',14,'#df9b57');
  b+=L(813,539,813,679,'#657c6a')+R(848,559,393,75,'#eaece3')+T(875,608,'切换干员',21,'#23342b',500)+ET(1193,606,'↗',28,'#23342b');
  b+=L(32,684,1248,684,'#61776a')+ET(32,705,'RESIDENCE',11,'#aabcae',600,'letter-spacing="1.5"')+T(365,705,'驻留',11,'#dfe9dd')+T(734,705,'干员',11,'#aabcae')+T(1098,705,'接入',11,'#aabcae');
  return svg(b,defs);
}

for(const [name,body] of [['optical-plate',plate()],['research-bulletin',bulletin()],['observation-film',observation()]]){
  writeFileSync(join(dir,`rhine-${name}.svg`),body,'utf8');
  console.log(`wrote rhine-${name}.svg`);
}
