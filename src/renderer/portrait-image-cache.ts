import type { ModelIdentity } from "../main/types";

export interface DecodedPortrait {
  src:string;
  naturalWidth:number;
  naturalHeight:number;
}

/** Retain decoded images, not only data URLs, with bounded memory and shared requests. */
export class PortraitImageCache {
  private ready=new Map<string,DecodedPortrait>();
  private pending=new Map<string,Promise<DecodedPortrait>>();
  private revision=0;
  constructor(
    private load:(identity:ModelIdentity,choice?:string)=>Promise<string>,
    private decode:(url:string)=>Promise<DecodedPortrait>,
  ){}
  get(identity:ModelIdentity,choice?:string):Promise<DecodedPortrait>{
    const key=JSON.stringify([identity.characterId,identity.skinId,choice]);
    const cached=this.ready.get(key);
    if(cached){this.ready.delete(key);this.ready.set(key,cached);return Promise.resolve(cached);}
    const pending=this.pending.get(key);if(pending)return pending;
    const revision=this.revision;
    const request=this.load({...identity},choice).then(url=>this.decode(url)).then(image=>{
      if(revision===this.revision){
        this.ready.set(key,image);
        const bytes=(p:DecodedPortrait)=>p.naturalWidth*p.naturalHeight*4;
        let total=[...this.ready.values()].reduce((sum,p)=>sum+bytes(p),0);
        while(this.ready.size>6||total>64*1024*1024){
          const oldest=this.ready.keys().next().value!;
          total-=bytes(this.ready.get(oldest)!);this.ready.delete(oldest);
        }
      }
      return image;
    });
    this.pending.set(key,request);
    void request.finally(()=>{if(this.pending.get(key)===request)this.pending.delete(key);}).catch(()=>{});
    return request;
  }
  clear():void{this.revision++;this.ready.clear();this.pending.clear();}
}
