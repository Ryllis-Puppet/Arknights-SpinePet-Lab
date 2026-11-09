import { expect, it, vi } from "vitest";
vi.mock("electron",()=>({
  screen:{getPrimaryDisplay:()=>({id:1,workArea:{x:0,y:0,width:2048,height:1223}}),getAllDisplays:()=>[],on(){},removeListener(){}},
  BrowserWindow:class {
    bounds={x:0,y:0,width:1152,height:648};content={width:1152,height:648};frame={width:0,height:0};
    getBounds(){return {...this.bounds};}getContentBounds(){return {...this.bounds,...this.content};}
    setBounds(b:typeof this.bounds){this.bounds={...b};this.content={width:b.width-this.frame.width,height:b.height-this.frame.height};}
    setContentSize(width:number,height:number){this.frame={width:2,height:1};this.content={width,height};this.bounds={...this.bounds,width:width+2,height:height+1};}
    setMinimumSize(){}setMenuBarVisibility(){}setAspectRatio(){}isDestroyed(){return false;}isMinimized(){return false;}isMaximized(){return false;}isFullScreen(){return false;}on(){}once(){}
  },
}));
import { createNativeManagementWindow } from "../src/main/product/native-management-window.js";
import { ProductSettingsStore } from "../src/main/product/product-settings.js";
import { productPathsFromUserData } from "../src/main/product/product-paths.js";
it("re-measures fractional DPI frame changes before committing a restored window",async()=>{
  const settings=new ProductSettingsStore(productPathsFromUserData('C:/verification'));
  vi.spyOn(settings,'load').mockResolvedValue({status:'valid',settings:{version:1,managementWindowBounds:{x:100000,y:-100000,width:2200,height:1700}}});
  const win=await createNativeManagementWindow('C:/verification',settings);
  const outer=win.getBounds(),content=win.getContentBounds();
  expect(outer.x+outer.width).toBeLessThanOrEqual(2048);
  expect(outer.y+outer.height).toBeLessThanOrEqual(1223);
  expect(content.width*9).toBe(content.height*16);
});
