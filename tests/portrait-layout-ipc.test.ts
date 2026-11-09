import { expect, it, vi } from "vitest";
import { installProductIpc, PRODUCT_PORTRAIT_LAYOUT_CHANNEL, type ProductIpcHandler } from "../src/main/product/product-ipc.js";
import { ProductStateStore } from "../src/main/product/product-state.js";
it("authorizes and validates portrait layout writes before touching persistence",async()=>{
  const handlers=new Map<string,ProductIpcHandler>(), sender={isDestroyed:()=>false,send:vi.fn()};
  const portraitLayout=vi.fn(async()=>({scale:1,x:0,y:0}));
  const dispose=installProductIpc({ipcMain:{handle:(channel,fn)=>{handlers.set(channel,fn);},removeHandler:channel=>{handlers.delete(channel);}},state:new ProductStateStore("legacy"),getAuthorizedSender:()=>sender,requestExit:()=>{},activate:()=>{},search:()=>{},cancelSearch:()=>{},portraitLayout});
  const handler=handlers.get(PRODUCT_PORTRAIT_LAYOUT_CHANNEL)!, identity={characterId:"A",skinId:"X",modelId:"base"};
  await expect(handler({sender:{}},{identity})).rejects.toThrow("Unauthorized");
  await expect(handler({sender},{identity,layout:{scale:Infinity,x:0,y:0}})).rejects.toThrow("Invalid");
  await expect(handler({sender},{identity,layout:{scale:1,x:0,y:0},path:"elsewhere"})).rejects.toThrow("Invalid");
  expect(portraitLayout).not.toHaveBeenCalled();
  await expect(handler({sender},{identity,layout:{scale:1.5,x:.1,y:0}})).resolves.toEqual({scale:1,x:0,y:0});
  expect(portraitLayout).toHaveBeenCalledWith(identity,{scale:1.5,x:.1,y:0});
  dispose();expect(handlers.has(PRODUCT_PORTRAIT_LAYOUT_CHANNEL)).toBe(false);
});
