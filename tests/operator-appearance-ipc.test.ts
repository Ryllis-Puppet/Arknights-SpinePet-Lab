import { expect, it, vi } from "vitest";
import { installProductIpc, PRODUCT_OPERATOR_INFO_CHANNEL, PRODUCT_PORTRAIT_CHANNEL, PRODUCT_SELECT_PORTRAIT_CHANNEL, type ProductIpcHandler } from "../src/main/product/product-ipc.js";
import { ProductStateStore } from "../src/main/product/product-state.js";
it("authorizes profile reads and only accepts known portrait keys with an installed identity", async () => {
  const handlers=new Map<string,ProductIpcHandler>(), sender={isDestroyed:()=>false,send:vi.fn()};
  const info={english:'Test',code:'R001',portraits:[{key:'base',label:'基础',skinName:'默认'}],selected:'base'};
  const operatorInfo=vi.fn(async()=>info), portrait=vi.fn(async()=> 'data:image/png;base64,fixture');
  const dispose=installProductIpc({ipcMain:{handle:(c,f)=>{handlers.set(c,f);},removeHandler:c=>{handlers.delete(c);}},state:new ProductStateStore('legacy'),getAuthorizedSender:()=>sender,requestExit:()=>{},activate:()=>{},search:()=>{},cancelSearch:()=>{},operatorInfo,portrait});
  const identity={characterId:'A',skinId:'默认',modelId:'默认/基建'};
  const profile=handlers.get(PRODUCT_OPERATOR_INFO_CHANNEL)!,image=handlers.get(PRODUCT_PORTRAIT_CHANNEL)!;
  await expect(profile({sender:{}},identity)).rejects.toThrow('Unauthorized');
  await expect(profile({sender},{...identity,path:'elsewhere'})).rejects.toThrow('Invalid');
  await expect(profile({sender},identity)).resolves.toEqual(info);
  await expect(image({sender},{identity,portraitKey:'../../outside'})).rejects.toThrow('Invalid');
  await expect(image({sender},{identity,portraitKey:'elite2'})).resolves.toContain('data:image/png');
  expect(portrait).toHaveBeenCalledWith(identity,'elite2');
  dispose();expect(handlers.has(PRODUCT_OPERATOR_INFO_CHANNEL)).toBe(false);
});
it("saves a cached portrait selection through a separately authorized command",async()=>{
  const handlers=new Map<string,ProductIpcHandler>(),sender={isDestroyed:()=>false,send:vi.fn()},selectPortrait=vi.fn(async()=>{});
  const dispose=installProductIpc({ipcMain:{handle:(c,f)=>{handlers.set(c,f);},removeHandler:c=>{handlers.delete(c);}},state:new ProductStateStore('legacy'),getAuthorizedSender:()=>sender,requestExit:()=>{},activate:()=>{},search:()=>{},cancelSearch:()=>{},selectPortrait});
  const select=handlers.get(PRODUCT_SELECT_PORTRAIT_CHANNEL)!,identity={characterId:'A',skinId:'默认',modelId:'默认/基建'};
  await expect(select({sender:{}},{identity,portraitKey:'base'})).rejects.toThrow('Unauthorized');
  await expect(select({sender},{identity,portraitKey:'../../path'})).rejects.toThrow('Invalid');
  await expect(select({sender},{identity,portraitKey:'base',path:'extra'})).rejects.toThrow('Invalid');
  await select({sender},{identity,portraitKey:'base'});expect(selectPortrait).toHaveBeenCalledWith(identity,'base');
  dispose();expect(handlers.has(PRODUCT_SELECT_PORTRAIT_CHANNEL)).toBe(false);
});
