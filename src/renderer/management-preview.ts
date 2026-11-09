import { Application, BaseTexture, Rectangle } from "pixi.js";
import { visiblePixelBounds } from "./preview-visible-bounds";
import { createPrtsSpineTexture } from "./prts-spine-texture";
import "@pixi/unsafe-eval";
import { Spine } from "@pixi-spine/all-3.8";
import { TextureAtlas } from "@pixi-spine/base";
import { AtlasAttachmentLoader, SkeletonBinary, SkeletonJson } from "@pixi-spine/runtime-3.8";
import type { ModelIdentity } from "../main/types";
import type { ManagementPreviewAssets } from "../main/product/management-preview";

export interface ManagementPreviewState {
  phase: "empty" | "loading" | "ready" | "error";
  message: string;
}
interface Preview {
  key: string;
  revision: number;
  bytes: number;
  pet: Spine;
  bounds: { x: number; y: number; width: number; height: number };
  dispose(): void;
}

/** A single transparent canvas; the page owns its background and loading/error UI. */
export function createManagementPreview(container: HTMLElement, options: {
  load(identity: ModelIdentity): Promise<ManagementPreviewAssets>;
  onState(state: ManagementPreviewState): void;
}) {
  let app: Application | undefined;
  let current: Preview | undefined;
  let outgoing: Preview | undefined;
  let selected: ModelIdentity | null = null;
  let generation = 0;
  let disposed = false;
  let fadeStart = 0;
  let revision = 0;
  const cached = new Map<string, Preview>();
  const warming=new Map<string,Promise<void>>();
  const keyOf=(identity:ModelIdentity)=>JSON.stringify([identity.characterId,identity.skinId,identity.modelId]);
  const park=(preview:Preview|undefined)=>{
    if(!preview)return;
    app?.stage.removeChild(preview.pet);
    preview.pet.autoUpdate=false;
    if(disposed||preview.revision!==revision){preview.dispose();return;}
    const previous=cached.get(preview.key);
    if(previous&&previous!==preview)previous.dispose();
    cached.delete(preview.key);cached.set(preview.key,preview);
    let bytes=[...cached.values()].reduce((sum,p)=>sum+p.bytes,0);
    while(cached.size>3||bytes>64*1024*1024){
      const oldest=cached.values().next().value!;
      cached.delete(oldest.key);bytes-=oldest.bytes;oldest.dispose();
    }
  };
  const emit = (phase: ManagementPreviewState["phase"], message: string) => options.onState({ phase, message });
  const fit = (preview: Preview) => {
    const width = container.clientWidth, height = container.clientHeight;
    const bounds = preview.bounds;
    const scale = Math.min(width * .74 / Math.max(1, bounds.width), height * .74 / Math.max(1, bounds.height));
    preview.pet.scale.set(scale);
    preview.pet.position.set(width / 2 - (bounds.x + bounds.width / 2) * scale,
      height / 2 - (bounds.y + bounds.height / 2) * scale);
  };
  const resize = () => {
    app?.renderer.resize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
    if (current) fit(current);
    if (outgoing) fit(outgoing);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  const updateFade = () => {
    if (!current) return;
    const progress = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      ? 1 : Math.min(1, (performance.now() - fadeStart) / 280);
    current.pet.alpha = progress;
    if (outgoing) outgoing.pet.alpha = 1 - progress;
    if (progress === 1 && outgoing) { park(outgoing); outgoing = undefined; }
  };
  const ensureApp = () => {
    if (app) return app;
    app = new Application({ backgroundAlpha: 0, antialias: true,
      resolution: Math.min(devicePixelRatio, 2), autoDensity: true,
      width: Math.max(1, container.clientWidth), height: Math.max(1, container.clientHeight) });
    const canvas = app.view as HTMLCanvasElement;
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.display = "block";
    container.append(canvas);
    app.ticker.add(updateFade);
    return app;
  };
  const load = async () => {
    const identity = selected;
    const ticket = ++generation;
    if (!identity || disposed) return;
    emit("loading", "正在加载预览…");
    let candidate: Preview | undefined;
    try {
      const key=keyOf(identity),loadedRevision=revision;
      const warmed=warming.get(key);
      if(warmed){await warmed;if(disposed||ticket!==generation)return;}
      candidate=cached.get(key);cached.delete(key);
      const renderer = ensureApp();
      if(!candidate){
        const assets = await options.load(identity);
        if (disposed || ticket !== generation) return;
        candidate = await buildPreview(assets, renderer,key,loadedRevision);
      }
      if (disposed || ticket !== generation) { candidate.dispose(); return; }
      fit(candidate);
      park(outgoing);
      outgoing = current;
      if(outgoing)outgoing.pet.alpha=1;
      current = candidate;
      current.pet.autoUpdate=true;
      current.pet.alpha = 0;
      renderer.stage.addChild(current.pet);
      fadeStart = performance.now();
      emit("ready", "");
    } catch {
      candidate?.dispose();
      if (!disposed && ticket === generation) emit("error", "预览加载失败，请重试。已有预览仍保留。");
    }
  };
  return {
    diagnostics() {
      if (!app || !current) return null;
      const canvas=app.view as HTMLCanvasElement;
      updateFade();
      // WebGL may clear the onscreen buffer after compositing. Read the frame
      // synchronously with a render rather than diagnosing that cleared buffer.
      app.render();
      const visible=visiblePixelBounds(app.renderer.extract.pixels(),canvas.width,canvas.height);
      const resolution=app.renderer.resolution;
      return { width:app.screen.width,height:app.screen.height,alpha:current.pet.alpha,
        visible:visible ? {x:visible.x/resolution,y:visible.y/resolution,width:visible.width/resolution,height:visible.height/resolution} : null };
    },
    show(identity: ModelIdentity | null) {
      if (disposed || JSON.stringify(identity) === JSON.stringify(selected)) return;
      selected = identity ? { ...identity } : null;
      if (selected) { void load(); return; }
      generation++;
      park(current); park(outgoing);
      current = outgoing = undefined;
      emit("empty", "选择已安装的模型以预览。");
    },
    retry() { if (!disposed && selected) void load(); },
    async preload(identity:ModelIdentity) {
      const key=keyOf(identity);
      if(disposed||cached.has(key)||(current?.key===key&&current.revision===revision))return;
      let request=warming.get(key);
      if(!request){
        const loadedRevision=revision;
        request=(async()=>{
          const assets=await options.load(identity);
          if(disposed||loadedRevision!==revision)return;
          const prepared=await buildPreview(assets,ensureApp(),key,loadedRevision);
          park(prepared);
        })();
        warming.set(key,request);
      }
      try{await request;}finally{if(warming.get(key)===request)warming.delete(key);}
    },
    invalidate() {
      revision++;
      for(const preview of cached.values())preview.dispose();
      cached.clear();
      warming.clear();
      if(!disposed&&selected)void load();
      else generation++;
    },
    dispose() {
      if (disposed) return;
      disposed = true; generation++; observer.disconnect();
      current?.dispose(); outgoing?.dispose();
      current = outgoing = undefined;
      for(const preview of cached.values())preview.dispose();
      cached.clear();
      warming.clear();
      app?.destroy(true, { children: true });
    },
  };
}

async function buildPreview(assets: ManagementPreviewAssets, app: Application,key:string,revision:number): Promise<Preview> {
  const textures = new Map<string, BaseTexture>();
  let pet: Spine | undefined;
  const dispose = () => {
    pet?.destroy({ children: true });
    pet = undefined;
    for (const texture of textures.values()) texture.destroy();
    textures.clear();
  };
  try {
    for (const page of assets.textures) {
      // PRTS images may be downscaled; atlas coordinates retain the original page size.
      const escaped = page.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const size = new RegExp(`(?:^|\\n)${escaped}\\r?\\nsize:\\s*(\\d+),\\s*(\\d+)`).exec(assets.atlas);
      textures.set(page.name, await createPrtsSpineTexture(
        new Blob([Uint8Array.from(page.bytes)], { type: "image/png" }),
        size ? { width: +size[1]!, height: +size[2]! } : undefined,
      ));
    }
    const atlas = await new Promise<TextureAtlas>((resolve, reject) => {
      new TextureAtlas(assets.atlas, (name, done) => {
        const texture = textures.get(name);
        if (!texture) { reject(new Error("Missing texture")); return; }
        done(texture);
      }, (value) => value ? resolve(value) : reject(new Error("Invalid atlas")));
    });
    const attachmentLoader = new AtlasAttachmentLoader(atlas);
    const skeleton = Uint8Array.from(assets.skeleton);
    const data = skeleton[0] === 0x7b
      ? new SkeletonJson(attachmentLoader).readSkeletonData(new TextDecoder().decode(skeleton))
      : new SkeletonBinary(attachmentLoader).readSkeletonData(skeleton);
    pet = new Spine(data);
    const animation = assets.animation && data.findAnimation(assets.animation)
      ? assets.animation : data.animations[0]?.name;
    if (animation) pet.state.setAnimation(0, animation, true);
    pet.update(0);
    const bounds = pet.getLocalBounds().clone();
    if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)
      || bounds.width <= 0 || bounds.height <= 0) throw new Error("Empty preview");
    // Spine bounds include transparent meshes and effects. Measure rendered alpha
    // across the idle loop once, keeping a stable frame instead of resizing each tick.
    let visual: Rectangle | undefined;
    const duration = animation ? data.findAnimation(animation)?.duration ?? 0 : 0;
    const steps = duration > 0 ? 8 : 1;
    for (let sample = 0; sample < steps; sample++) {
      if (sample) pet.update(duration / steps);
      const region = pet.getLocalBounds().clone();
      if (region.width <= 0 || region.height <= 0) continue;
      const texture = app.renderer.generateTexture(pet, { region, resolution: Math.min(1, 512 / Math.max(region.width, region.height)) });
      try {
        const w = texture.baseTexture.realWidth, h = texture.baseTexture.realHeight;
        const visible = visiblePixelBounds(app.renderer.extract.pixels(texture), w, h);
        if (!visible) continue;
        const measured = new Rectangle(region.x + (visible.x - 1) * region.width / w,
          region.y + (visible.y - 1) * region.height / h,
          (visible.width + 2) * region.width / w, (visible.height + 2) * region.height / h);
        if (visual) visual.enlarge(measured); else visual = measured;
      } finally { texture.destroy(true); }
    }
    if (animation) pet.state.setAnimation(0, animation, true);
    pet.update(0);
    const bytes=[...textures.values()].reduce((sum,t)=>sum+Math.max(1,t.realWidth||1)*Math.max(1,t.realHeight||1)*4,0);
    return { pet, bounds: visual ?? bounds,key,revision,bytes,dispose };
  } catch (error) { dispose(); throw error; }
}
