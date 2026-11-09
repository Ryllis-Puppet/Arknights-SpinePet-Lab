import { expect, it } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PortraitLayoutStore } from "../src/main/product/portrait-layout-store.js";
import { DEFAULT_PORTRAIT_LAYOUT } from "../src/main/product/portrait-layout.js";
it("persists independent outfits across reopen and serializes simultaneous saves",async()=>{
  const file=join(await mkdtemp(join(tmpdir(),"layout-")),"layouts.json"), store=new PortraitLayoutStore(file);
  const a={characterId:"A",skinId:"default",modelId:"base"},b={...a,skinId:"other"};
  expect(await store.get(a)).toEqual(DEFAULT_PORTRAIT_LAYOUT);
  await Promise.all([store.save(a,{scale:1.2,x:.1,y:-.1}),store.save(b,{scale:.5,x:-.5,y:1})]);
  const reopened=new PortraitLayoutStore(file);
  expect(await reopened.get(a)).toEqual({scale:1.2,x:.1,y:-.1});
  expect(await reopened.get(b)).toEqual({scale:.5,x:-.5,y:1});
  await store.save(a,{scale:1,x:0,y:0});
  expect(await reopened.get(a)).toEqual({scale:1,x:0,y:0});
  await writeFile(file,'broken');
  expect(await reopened.get(a)).toEqual(DEFAULT_PORTRAIT_LAYOUT);
});
it("keeps basic and elite two framing independent while sharing one default Spine identity",async()=>{
  const file=join(await mkdtemp(join(tmpdir(),'portrait-views-')),'layouts.json');
  const store=new PortraitLayoutStore(file),identity={characterId:'A',skinId:'默认',modelId:'默认/基建'};
  await store.save(identity,{scale:1.3,x:.2,y:0});
  expect(await store.get(identity,'base')).toEqual({scale:1.3,x:.2,y:0});
  expect(await store.get(identity,'elite2')).toEqual(DEFAULT_PORTRAIT_LAYOUT);
  await Promise.all([store.save(identity,{scale:1.4,x:.1,y:0},'base'),store.save(identity,{scale:.8,x:0,y:.2},'elite2')]);
  const reopened=new PortraitLayoutStore(file);
  expect(await reopened.get(identity,'base')).toEqual({scale:1.4,x:.1,y:0});
  expect(await reopened.get(identity,'elite2')).toEqual({scale:.8,x:0,y:.2});
});
it("distinguishes automatic framing from explicitly saved layouts, including a saved old default",async()=>{
  const file=join(await mkdtemp(join(tmpdir(),'portrait-auto-')),'layouts.json'),store=new PortraitLayoutStore(file);
  const identity={characterId:'A',skinId:'默认',modelId:'默认/基建'};
  expect(await store.getSaved(identity,'base')).toBeNull();
  const saved={scale:1,x:0,y:0};await store.save(identity,saved,'base');
  expect(await store.getSaved(identity,'base')).toEqual(saved);
  expect(await store.getSaved(identity,'elite2')).toBeNull();
  expect(await new PortraitLayoutStore(file).getSaved(identity,'base')).toEqual(saved);
});
