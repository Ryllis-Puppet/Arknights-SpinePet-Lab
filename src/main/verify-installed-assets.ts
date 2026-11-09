import { app, BrowserWindow, ipcMain, nativeImage } from "electron";
import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { InstalledCatalog } from "./product/installed-catalog.js";
import { OperatorAppearanceStore } from "./product/operator-appearance.js";
import { loadManagementPreview } from "./product/management-preview.js";

export async function verifyInstalledAssets(projectRoot: string): Promise<boolean> {
  const source=join(app.getPath("appData"),"Electron");
  const evidence=app.getPath("userData"), cache=join(evidence,"appearances");await mkdir(cache,{recursive:true});
  for(const name of await readdir(join(source,"appearances"))) if(/^[\w.-]+\.(json|png)$/.test(name))await copyFile(join(source,"appearances",name),join(cache,name));
  const store=new OperatorAppearanceStore(cache,undefined,join(source,"portraits"));
  const catalog=new InstalledCatalog({characterPackagesRoot:join(source,"character-packages")});
  const snapshot=await catalog.scan();
  const results:Array<Record<string,unknown>>=[];
  const report=async(row:Record<string,unknown>)=>{results.push(row);console.log(`[asset-audit] ${JSON.stringify(row)}`);await writeFile(join(evidence,"report.json"),JSON.stringify({results},null,2));};
  const win=new BrowserWindow({show:false,width:300,height:300,webPreferences:{contextIsolation:true,sandbox:true,backgroundThrottling:false,preload:join(projectRoot,"dist/renderer/verification-preload.cjs")}});
  ipcMain.handle("verification:preview",async(event,identity)=>{if(event.sender!==win.webContents)throw Error("Unauthorized verification");return loadManagementPreview(catalog,identity);});
  const checked=new Set<string>();
  try {
    await win.loadFile(join(projectRoot,"dist/renderer/verification.html"));
    for(const entry of snapshot.entries.filter(e=>e.launchable&&e.identity)) {
      try {
        const info=await store.info(entry.characterName,entry.identity!.characterId,entry.skinName);
        for(const portrait of info.portraits) {
          const key=JSON.stringify([entry.identity!.characterId,portrait.key]);if(checked.has(key))continue;checked.add(key);
          try {
            const image=await store.image(entry.characterName,entry.identity!.characterId,portrait.skinName,portrait.key);
            const decoded=nativeImage.createFromDataURL(image);if(decoded.isEmpty())throw new Error("PNG cannot decode");
            await report({phase:"portrait",name:entry.characterName,portrait:portrait.label,passed:true,size:decoded.getSize()});
          }catch(error){await report({phase:"portrait",name:entry.characterName,portrait:portrait.label,passed:false,error:String(error)});}
        }
        const result=await win.webContents.executeJavaScript(`window.verifyPreview(${JSON.stringify(entry.identity)})`);
        const b=result.visible;
        if(!b||b.x<0||b.y<0||b.x+b.width>result.width||b.y+b.height>result.height
          ||Math.max(b.width/result.width,b.height/result.height)<.3)throw new Error(`Visible preview invalid: ${JSON.stringify(result)}`);
        await report({phase:"preview",name:entry.characterName,skin:entry.skinName,passed:true,visible:b,code:info.code});
      }catch(error){await report({phase:"preview",name:entry.characterName,skin:entry.skinName,passed:false,error:String(error)});}
    }
  }finally{ipcMain.removeHandler("verification:preview");win.destroy();}
  const passed=results.length>0&&results.every(r=>r.passed===true);
  console.log(`[asset-audit] ${results.length} checks; passed=${passed}; cache=${cache}`);
  return passed;
}
