import {createRequestGate,createAssetCache} from './review-core.mjs';
// A single, local preview canvas. Assets are cached before any repeat allocation.
const allowed=['muel-default','muel-branch','amiya-default','amiya-solo','cello-default','angelina-default'];
const app=new PIXI.Application({resizeTo:document.body,backgroundAlpha:0,antialias:true,resolution:Math.min(devicePixelRatio,2),autoDensity:true});
document.body.prepend(app.view);
const reduced=matchMedia('(prefers-reduced-motion: reduce)'),gate=createRequestGate(),fallback=document.querySelector('#fallback');
let pet,bounds,fade=null,entrance=null,displayed=null,disposed=false,assetLoads=0;
function emit(type,target){parent.postMessage({type,target,model:displayed,displayed},location.origin);}
function releaseAsset(asset){asset.textures.forEach(t=>t.destroy());asset.bitmaps.forEach(b=>b.close());}
async function checked(url,kind){const response=await fetch(url);if(!response.ok)throw Error('preview resource unavailable');return response[kind]();}
async function readAsset(id){
  const base='models/'+id+'/',textures=[],bitmaps=[];assetLoads++;document.body.dataset.assetLoads=String(assetLoads);
  try{
    const manifest=await checked(base+'manifest.json','json');
    const [atlasText,binary]=await Promise.all([checked(base+manifest.atlas,'text'),checked(base+manifest.skeleton,'arrayBuffer')]);
    const images={};
    for(const name of manifest.textures){
      const start=atlasText.indexOf(name),size=start<0?null:atlasText.slice(start+name.length).match(/size:\s*(\d+)\s*,\s*(\d+)/);
      if(!size)throw Error('preview atlas has no page size');
      const blob=await checked(base+name,'blob');
      const bitmap=await createImageBitmap(blob,{resizeWidth:Number(size[1]),resizeHeight:Number(size[2]),resizeQuality:'high'});bitmaps.push(bitmap);
      const texture=new PIXI.BaseTexture(bitmap,{resourceOptions:{ownsImageBitmap:false}});textures.push(texture);images[name]=texture;
    }
    const atlas=await new Promise((resolve,reject)=>new PIXI.spine.TextureAtlas(atlasText,(name,done)=>{if(!images[name]){reject(Error('missing atlas texture'));return;}done(images[name]);},resolve));
    const spineData=new PIXI.spine.SkeletonBinary(new PIXI.spine.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(binary));
    return {spineData,textures,bitmaps};
  }catch(error){releaseAsset({textures,bitmaps});throw error;}
}
const assets=createAssetCache(readAsset,releaseAsset);
function fitPet(model,b){const s=Math.min(app.screen.width*.72/b.width,app.screen.height*.74/b.height);model.scale.set(s);model.position.set(app.screen.width/2-(b.x+b.width/2)*s,app.screen.height/2-(b.y+b.height/2)*s);}
function fit(){if(pet&&bounds)fitPet(pet,bounds);if(fade)fitPet(fade.previous,fade.bounds);}
function finishFade(){if(!fade)return;app.stage.removeChild(fade.previous);fade.previous.destroy({children:true,texture:false,baseTexture:false});pet.alpha=1;fade=null;document.body.dataset.transition='idle';document.body.dataset.blends=String(Number(document.body.dataset.blends||0)+1);}
new ResizeObserver(fit).observe(document.body);
app.ticker.add(()=>{
  if(!pet||document.hidden)return;const dt=Math.min(app.ticker.deltaMS/1000,.05);
  if(!reduced.matches){pet.update(dt);if(fade)fade.previous.update(dt);}
  if(entrance!==null){entrance+=dt;const t=Math.min(1,entrance/.32);pet.alpha=1-Math.pow(1-t,3);if(t===1||reduced.matches){pet.alpha=1;entrance=null;document.body.dataset.transition='idle';}}
  if(fade){fade.elapsed+=dt;const t=Math.min(1,fade.elapsed/.42),e=t*t*(3-2*t);pet.alpha=e;fade.previous.alpha=1-e;document.body.dataset.mix=e.toFixed(3);if(t===1||reduced.matches)finishFade();}
});
async function load(id,{fault=false}={}){
  if(!allowed.includes(id)||disposed)return;
  const request=gate.next(); // Also invalidate B when A is already displayed.
  document.body.dataset.target=id;
  if(displayed===id&&!fault){document.body.dataset.phase='ready';fallback.hidden=true;emit('spine-ready',id);return;}
  document.body.dataset.phase='loading';fallback.hidden=!!pet;fallback.textContent='正在加载预览…';emit('spine-loading',id);
  try{
    if(fault)throw Error('review fixture: preview unavailable');
    const asset=await assets.get(id);if(!gate.isCurrent(request)||disposed)return;
    const replacement=new PIXI.spine.Spine(asset.spineData);replacement.autoUpdate=false;
    const animation=replacement.spineData.findAnimation('Relax')?'Relax':replacement.spineData.animations.find(a=>a.duration>0)?.name;
    if(animation)replacement.state.setAnimation(0,animation,true);replacement.update(0);
    finishFade();entrance=null;const previous=pet,previousBounds=bounds;pet=replacement;bounds=pet.getLocalBounds();app.stage.addChild(pet);
    if(previous&&!reduced.matches){pet.alpha=0;fade={previous,bounds:previousBounds,elapsed:0};document.body.dataset.transition='blending';}
    else if(previous){app.stage.removeChild(previous);previous.destroy({children:true,texture:false,baseTexture:false});}
    if(!previous&&!reduced.matches){pet.alpha=0;entrance=0;document.body.dataset.transition='entering';}
    fit();app.render();fallback.hidden=true;displayed=id;
    Object.assign(document.body.dataset,{ready:'true',phase:'ready',model:id,cacheSize:String(assets.size)});emit('spine-ready',id);
  }catch(error){
    if(!gate.isCurrent(request)||disposed)return;
    document.body.dataset.phase='error';fallback.hidden=!!pet;fallback.textContent='预览未能加载，请重试。';emit('spine-error',id);
  }
}
addEventListener('message',e=>{if(e.source===parent&&e.origin===location.origin&&e.data?.type==='preview-model')void load(e.data.model,{fault:e.data.fault===true});});
addEventListener('pagehide',()=>{disposed=true;gate.next();app.stop();finishFade();assets.dispose();app.destroy(false,{children:true,texture:false,baseTexture:false});},{once:true});
void load(new URLSearchParams(location.search).get('model'));
