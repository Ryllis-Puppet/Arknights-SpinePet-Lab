import { expect, it, vi } from "vitest";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseArchiveCodes, portraitCandidates, OperatorAppearanceStore } from "../src/main/product/operator-appearance.js";
it("reads authoritative numbers for multiple characters on one row", () => {
  expect(parseArchiveCodes('<tr><td rowspan="1"><b>KJ</b></td><td>KJ01</td><td><a title="凛御银灰">凛御银灰</a></td><td>B00W</td><td><a title="维什戴尔">维什戴尔</a></td></tr>')).toEqual({ "凛御银灰": "KJ01", "维什戴尔": "B00W" });
});
it("downloads base, elite two and outfits, persists selections, and switches offline by identity", async () => {
  const root = await mkdtemp(join(tmpdir(), 'appearance-'));
  const page = vi.fn(async (url:string) => ({ finalUrl:url, html: decodeURIComponent(url).endsWith('干员编号一览')
    ? '<td>KJ01</td><td><a title="凛御银灰">凛御银灰</a></td>'
    : '<h1 id="firstHeading">凛御银灰</h1><div id="spine-root" data-id="char_a"></div><script>var char_info={"nameEn":"SilverAsh the Reignfrost"};var charskin_params={"skin1":{"name":"雪覆伦城",},};</script>' }));
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64');
  const network=vi.fn(async(url:string)=>url.includes('api.php')?new Response(JSON.stringify({query:{pages:Object.fromEntries(portraitCandidates('var charskin_params={"skin1":{"name":"雪覆伦城"}};', '凛御银灰').map((p,i)=>[i,{title:p.title.replace(/_/g,' '),imageinfo:[{url:`https://media.prts.wiki/${p.key}.png`}]}]))}})):new Response(bytes));
  vi.stubGlobal('fetch',network);
  try {
    const store=new OperatorAppearanceStore(root,page);
    await store.prepare('凛御银灰','char_a',new AbortController().signal);
    expect((await readdir(root)).filter(p=>p.endsWith('.png'))).toHaveLength(3);
    expect(await store.info('凛御银灰','char_a','默认')).toMatchObject({code:'KJ01',selected:'base'});
    await store.image('凛御银灰','char_a','默认','elite2');
    expect(await store.info('凛御银灰','char_a','默认')).toMatchObject({selected:'base'});
    await store.select('凛御银灰','char_a','默认','elite2');
    await expect(store.image('凛御银灰','char_a','默认','skin1')).rejects.toThrow('不匹配');
    network.mockRejectedValue(new Error('offline'));page.mockRejectedValue(new Error('offline'));
    const reopened=new OperatorAppearanceStore(root,page);
    expect(await reopened.info('凛御银灰','char_a','默认')).toMatchObject({selected:'elite2',code:'KJ01'});
    expect(await reopened.image('凛御银灰','char_a','雪覆伦城')).toContain('data:image/png;base64,');
    expect(await reopened.info('凛御银灰','char_a','默认')).toMatchObject({selected:'elite2'});
    await reopened.select('凛御银灰','char_a','默认','base');
    expect(await new OperatorAppearanceStore(root,page).info('凛御银灰','char_a','默认')).toMatchObject({selected:'base'});
    await expect(reopened.select('凛御银灰','char_a','默认','skin1')).rejects.toThrow('不匹配');
    expect(network).toHaveBeenCalledTimes(4);
  } finally {vi.unstubAllGlobals();}
});
it("pairs basic and elite two portraits with default Spine and each outfit with its own Spine", () => {
  expect(portraitCandidates('var charskin_params={"skin1":{"name":"雪覆伦城",},};', '凛御银灰')).toEqual([
    { key: 'base', label: '基础', skinName: '默认', title: '文件:立绘_凛御银灰_1.png' },
    { key: 'elite2', label: '精英二', skinName: '默认', title: '文件:立绘_凛御银灰_2.png' },
    { key: 'skin1', label: '雪覆伦城', skinName: '雪覆伦城', title: '文件:立绘_凛御银灰_skin1.png' },
  ]);
});
it("keeps pictures available when optional number/name metadata is unavailable, including offline reopen",async()=>{
  const root=await mkdtemp(join(tmpdir(),'portrait-optional-metadata-'));
  const page=vi.fn(async(url:string)=>{if(decodeURIComponent(url).endsWith('干员编号一览'))throw Error('number source unavailable');return {finalUrl:url,html:'<h1 id="firstHeading">测试</h1><div id="spine-root" data-id="char_test"></div>'};});
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64');
  const network=vi.fn(async(url:string)=>url.includes('api.php')?new Response(JSON.stringify({query:{pages:{1:{title:'文件:立绘 测试 1.png',imageinfo:[{url:'https://media.prts.wiki/test.png'}]}}}})):new Response(bytes));
  vi.stubGlobal('fetch',network);
  try {
    const store=new OperatorAppearanceStore(root,page);await store.prepare('测试','char_test',new AbortController().signal);
    network.mockRejectedValue(new TypeError('fetch failed'));page.mockRejectedValue(new TypeError('fetch failed'));
    const reopened=new OperatorAppearanceStore(root,page);
    expect(await reopened.info('测试','char_test','默认')).toMatchObject({code:'—',selected:'base'});
    expect(await reopened.image('测试','char_test','默认')).toContain('data:image/png;base64,');
    expect(network).toHaveBeenCalledTimes(2);
  }finally{vi.unstubAllGlobals();}
});
it("reuses verified legacy portraits offline rather than downloading the same character again", async () => {
  const root=await mkdtemp(join(tmpdir(),'portrait-migrate-')), legacy=await mkdtemp(join(tmpdir(),'portrait-old-'));
  const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64');
  const name='塑心',id='char_245_cello',sha256=createHash('sha256').update(bytes).digest('hex');
  await writeFile(join(root,`profile-${hash([name,id])}.json`),JSON.stringify({name,characterId:id,english:'Virtuosa',code:'LT22',portraits:[{key:'base',label:'基础',skinName:'默认',title:'文件:立绘_塑心_1.png',url:'https://media.prts.wiki/base.png'}]}));
  await writeFile(join(legacy,`${hash([name,'默认'])}.json`),JSON.stringify({name,skin:'默认',sha256}));
  await writeFile(join(legacy,`${hash([name,'默认'])}.png`),bytes);
  const network=vi.fn(async()=>{throw new TypeError('fetch failed');});vi.stubGlobal('fetch',network);
  try {
    const store=new OperatorAppearanceStore(root,undefined,legacy);
    expect(await store.image(name,id,'默认')).toBe(`data:image/png;base64,${bytes.toString('base64')}`);
    expect(network).not.toHaveBeenCalled();
    expect(await new OperatorAppearanceStore(root).image(name,id,'默认')).toContain('data:image/png;base64,');
    const coldRoot=await mkdtemp(join(tmpdir(),'portrait-cold-upgrade-'));
    const offlinePage=vi.fn(async()=>{throw new TypeError('fetch failed');});
    expect(await new OperatorAppearanceStore(coldRoot,offlinePage,legacy).image(name,id,'默认')).toContain('data:image/png;base64,');
    expect(offlinePage).not.toHaveBeenCalled();
  }finally{vi.unstubAllGlobals();}
});
