import { expect,it,vi } from "vitest";
import { PortraitImageCache } from "../src/renderer/portrait-image-cache.js";
const identity=(id:string)=>({characterId:id,skinId:'默认',modelId:'默认/基建'});
const image=(src:string)=>({src,naturalWidth:100,naturalHeight:100});
it("deduplicates concurrent loads and decoding, retries failures and evicts least recent images",async()=>{
  const load=vi.fn(async id=>'image:'+id.characterId),decode=vi.fn(async url=>image(url));
  const cache=new PortraitImageCache(load,decode);
  await Promise.all([cache.get(identity('A'),'base'),cache.get(identity('A'),'base')]);
  expect(load).toHaveBeenCalledTimes(1);expect(decode).toHaveBeenCalledTimes(1);
  for(const id of ['B','C','D','E','F','G'])await cache.get(identity(id),'base');
  await cache.get(identity('A'),'base');expect(load).toHaveBeenCalledTimes(8);
  load.mockRejectedValueOnce(Error('network'));await expect(cache.get(identity('H'),'base')).rejects.toThrow('network');
  await cache.get(identity('H'),'base');expect(load).toHaveBeenCalledTimes(10);
});
it("bounds decoded memory and never repopulates an invalidated cache with a stale reply",async()=>{
  let finish!:(value:string)=>void;
  const load=vi.fn().mockImplementationOnce(()=>new Promise<string>(resolve=>{finish=resolve;})).mockResolvedValue('next');
  const cache=new PortraitImageCache(load,async src=>image(src));
  const pending=cache.get(identity('A'),'base');cache.clear();finish('old');await pending;
  await cache.get(identity('A'),'base');expect(load).toHaveBeenCalledTimes(2);
  const huge=new PortraitImageCache(load,async src=>({...image(src),naturalWidth:5000,naturalHeight:5000}));
  await huge.get(identity('B'),'base');await huge.get(identity('B'),'base');expect(load).toHaveBeenCalledTimes(4);
});
