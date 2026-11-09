import { commitJsonAtomically, readJsonFile } from "../manifest-store.js";
import { DEFAULT_PORTRAIT_LAYOUT, portraitLayoutKey, validPortraitLayout, type PortraitLayout } from "./portrait-layout.js";
import type { ModelIdentity } from "../types.js";
export class PortraitLayoutStore {
  private tail=Promise.resolve();
  constructor(private readonly file: string) {}
  private async read(): Promise<Record<string,PortraitLayout>> {
    const loaded=await readJsonFile(this.file);
    if(loaded.status!=="valid") return {};
    const data=loaded.value as {version?:number;layouts?:unknown};
    if(data?.version!==1 || !data.layouts || typeof data.layouts!=="object" || Array.isArray(data.layouts)) return {};
    return Object.fromEntries(Object.entries(data.layouts).filter(([,value])=>validPortraitLayout(value)));
  }
  async get(identity: ModelIdentity, portrait?: string): Promise<PortraitLayout> {
    return (await this.getSaved(identity,portrait))??{...DEFAULT_PORTRAIT_LAYOUT};
  }
  /** Null means automatic sizing; a saved old default is still an explicit user choice. */
  async getSaved(identity:ModelIdentity,portrait?:string):Promise<PortraitLayout|null>{
    await this.tail;
    const layouts = await this.read();
    const key = portrait ? JSON.stringify([identity.characterId, identity.skinId, portrait]) : portraitLayoutKey(identity);
    const saved=layouts[key] ?? (portrait !== "elite2" ? layouts[portraitLayoutKey(identity)] : undefined);
    return saved?{...saved}:null;
  }
  save(identity: ModelIdentity, layout: PortraitLayout, portrait?: string): Promise<void> {
    if(!validPortraitLayout(layout)) return Promise.reject(new Error("Invalid portrait layout"));
    const key=portrait ? JSON.stringify([identity.characterId, identity.skinId, portrait]) : portraitLayoutKey(identity), value={...layout};
    const work=this.tail.then(async()=>{
      const layouts=await this.read();
      layouts[key]=value;
      await commitJsonAtomically(this.file,{version:1,layouts});
    });
    this.tail=work.catch(()=>{});
    return work;
  }
  flush(): Promise<void> { return this.tail; }
}
