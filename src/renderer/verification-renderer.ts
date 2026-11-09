import { createManagementPreview } from "./management-preview";
import type { ModelIdentity } from "../main/types";
import type { ManagementPreviewAssets } from "../main/product/management-preview";
declare global { interface Window {
  verification: { load(identity:ModelIdentity):Promise<ManagementPreviewAssets> };
  verifyPreview(identity:ModelIdentity):Promise<unknown>;
} }
let complete: ((phase:string)=>void)|undefined;
const preview=createManagementPreview(document.querySelector<HTMLElement>("#preview")!,{
  load:identity=>window.verification.load(identity),
  onState:state=>{ if(state.phase==="ready"||state.phase==="error"){complete?.(state.phase);complete=undefined;} },
});
window.verifyPreview=async identity=>{
  const started=performance.now();
  preview.show(null);
  const settled=new Promise<string>(resolve=>{complete=resolve;});
  preview.show(identity);
  const phase=await settled;
  const readyMs=performance.now()-started;
  if(phase!=="ready")throw new Error("Production preview failed to load");
  await new Promise(resolve=>setTimeout(resolve,550));
  return {...preview.diagnostics(),readyMs};
};
