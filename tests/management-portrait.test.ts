import { expect, it, vi } from "vitest";
import { mkdtemp, readFile, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { portraitFileTitle, ManagementPortraitStore, parseOperatorEnglishName } from "../src/main/product/management-portrait.js";
it("reads the real English name without evaluating page code",()=>{
  expect(parseOperatorEnglishName('var char_info={"name":"阿米娅","nameEn":"Amiya",};')).toBe('Amiya');
  expect(parseOperatorEnglishName(String.raw`var char_info={"nameEn":"Wiš\'adel"};`)).toBe("Wiš'adel");
  expect(()=>parseOperatorEnglishName('var char_info={"nameEn":"<script>"};')).toThrow();
});
it("caches operator names for offline switching and verifies catalog identity",async()=>{
  const root=await mkdtemp(join(tmpdir(),'operator-'));
  const page=vi.fn(async()=>({html:'<h1 id="firstHeading">阿米娅</h1><div id="spine-root" data-id="char_002_amiya"></div><script>var char_info={"nameEn":"Amiya",};</script>',finalUrl:'https://prts.wiki/w/test'}));
  const store=new ManagementPortraitStore(root,page);
  expect(await store.operatorName('阿米娅','char_002_amiya')).toBe('Amiya');
  expect(await store.operatorName('阿米娅','char_002_amiya')).toBe('Amiya');expect(page).toHaveBeenCalledTimes(1);
  await expect(store.operatorName('阿米娅','char_other')).rejects.toThrow('identity');
});
it("maps exact outfits from PRTS metadata rather than substituting another portrait", () => {
  const html = 'var charskin_params={"skin1":{"name":"新枝","introduce":"a } brace",},};';
  expect(portraitFileTitle(html, "缪尔赛思", "默认")).toBe("文件:立绘_缪尔赛思_1.png");
  expect(portraitFileTitle(html, "缪尔赛思", "新枝")).toBe("文件:立绘_缪尔赛思_skin1.png");
  expect(() => portraitFileTitle(html, "缪尔赛思", "不存在")).toThrow();
});
it("downloads the matching image, reuses verified offline cache and repairs corrupt images", async () => {
  const root=await mkdtemp(join(tmpdir(),"portrait-"));
  const loadPage=vi.fn(async()=>({html:'<h1 id="firstHeading">塑心</h1><div id="spine-root" data-id="char_245_cello"></div>',finalUrl:"https://prts.wiki/w/test"}));
  const bytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=","base64");
  const network=vi.fn(async(url:string)=>url.includes("api.php")?new Response(JSON.stringify({query:{pages:{"1":{imageinfo:[{url:"https://media.prts.wiki/test.png"}]}}}})):new Response(bytes));
  vi.stubGlobal("fetch",network);
  try {
    const store=new ManagementPortraitStore(root,loadPage);
    const first=await store.ensure("塑心","默认");
    expect(first).toBe(`data:image/png;base64,${bytes.toString("base64")}`);
    expect(await store.ensure("塑心","默认")).toBe(first);
    expect(network).toHaveBeenCalledTimes(2);
    const png=(await readdir(root)).find(name=>name.endsWith(".png"))!;
    await writeFile(join(root,png),"damaged");
    expect(await store.ensure("塑心","默认")).toBe(first);
    expect(await readFile(join(root,png))).toEqual(bytes);
    expect(network).toHaveBeenCalledTimes(4);
  } finally { vi.unstubAllGlobals(); }
});
