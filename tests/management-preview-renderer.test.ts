import { afterEach, expect, it, vi } from "vitest";
const runtime = vi.hoisted(() => ({ canvases: 0, destroyed: 0, scales: [] as number[], ticks: [] as Array<() => void>, textures: [] as unknown[] }));
vi.mock("@pixi/unsafe-eval", () => ({}));
vi.mock("pixi.js", async () => ({
  Rectangle: (await import("@pixi/math")).Rectangle,
  ALPHA_MODES: { PMA: 2 },
  Application: class {
    view = { width:100,height:100,setAttribute() {}, style: {} };
    screen = {width:400,height:400};
    renderer = { resolution:1,resize() {}, generateTexture() { return { baseTexture: {realWidth:100,realHeight:100},destroy(){} }; },
      extract: { pixels() { const p=new Uint8Array(100*100*4); for(let y=40;y<80;y++)for(let x=30;x<50;x++)p[(y*100+x)*4+3]=255;return p; } } };
    stage = { addChild() {},removeChild(){} };
    ticker = { add(fn: () => void) { runtime.ticks.push(fn); } };
    constructor() { runtime.canvases++; }
    render() {}
    destroy() {}
  },
  BaseTexture: class {realWidth:number;realHeight:number;constructor(bitmap:{width:number;height:number},options:unknown){this.realWidth=bitmap.width;this.realHeight=bitmap.height;runtime.textures.push(options);} destroy() {} },
}));
vi.mock("@pixi-spine/all-3.8", () => ({
  Spine: class {
    alpha = 1;
    scale = { set(scale:number) { runtime.scales.push(scale); } };
    position = { set() {} };
    state = { setAnimation() {} };
    update() {}
    getLocalBounds() { const bounds = { x: 0, y: 0, width: 100, height: 100, clone: () => ({ ...bounds }) }; return bounds; }
    destroy() { runtime.destroyed++; }
  },
}));
vi.mock("@pixi-spine/base", () => ({
  TextureAtlas: class { constructor(_text: string, _load: unknown, done: (value: object) => void) { done(this); } },
}));
vi.mock("@pixi-spine/runtime-3.8", () => ({
  AtlasAttachmentLoader: class {},
  SkeletonBinary: class { readSkeletonData() { return { animations: [{ name: "Relax" }], findAnimation() { return {}; } }; } },
  SkeletonJson: class { readSkeletonData() { return { animations: [{ name: "Relax" }], findAnimation() { return {}; } }; } },
}));
import { createManagementPreview } from "../src/renderer/management-preview.js";
import type { ManagementPreviewAssets } from "../src/main/product/management-preview.js";

afterEach(() => { vi.unstubAllGlobals();vi.restoreAllMocks(); runtime.canvases = runtime.destroyed = 0; runtime.ticks = []; runtime.scales=[];runtime.textures=[]; });

it("preserves PRTS premultiplied colors through PNG decode and atlas resize",async()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});vi.stubGlobal('devicePixelRatio',1);
  const source={width:468,height:468,close:vi.fn()},resized={width:700,height:700,close:vi.fn()};
  const decode=vi.fn().mockResolvedValueOnce(source).mockResolvedValueOnce(resized);vi.stubGlobal('createImageBitmap',decode);
  const onState=vi.fn();
  const preview=createManagementPreview({clientWidth:300,clientHeight:300,append(){}} as unknown as HTMLElement,{
    load:async()=>({skeleton:new Uint8Array(),atlas:'\ntexture.png\nsize: 700,700\n',textures:[{name:'texture.png',bytes:new Uint8Array()}],animation:'Relax'}),onState,
  });
  preview.show({characterId:'A',skinId:'outfit',modelId:'base'});
  for(let n=0;n<20;n++)await Promise.resolve();
  expect(onState).toHaveBeenLastCalledWith({phase:'ready',message:''});
  expect(decode.mock.calls[0]?.[1]).toMatchObject({premultiplyAlpha:'none'});
  expect(decode.mock.calls[1]?.[1]).toMatchObject({premultiplyAlpha:'none',resizeWidth:700,resizeHeight:700});
  expect(runtime.textures[0]).toMatchObject({alphaMode:2});
  expect(source.close).toHaveBeenCalledTimes(1);
  expect(resized.close).not.toHaveBeenCalled();
  preview.dispose();
});

it("retains the old preview on errors, retries, ignores stale replies and disposes resources on one canvas", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("devicePixelRatio", 1);
  const container = { clientWidth: 400, clientHeight: 400,
    getBoundingClientRect: () => ({ width: 200, height: 200 }), append: vi.fn() };
  const assets: ManagementPreviewAssets = { skeleton: new Uint8Array(), atlas: "", textures: [], animation: "Relax" };
  const load = vi.fn(async () => assets);
  const onState = vi.fn();
  const preview = createManagementPreview(container as unknown as HTMLElement, { load, onState });
  const identity = { characterId: "a", skinId: "default", modelId: "base" };
  const settle = async () => { for (let n = 0; n < 10; n++) await Promise.resolve(); };
  preview.show(identity);
  await settle();
  expect(onState).toHaveBeenLastCalledWith({ phase: "ready", message: "" });
  expect(runtime.canvases).toBe(1);
  expect(runtime.scales.at(-1)).toBeCloseTo(400*.74/42);
  preview.show({ ...identity });
  expect(load).toHaveBeenCalledTimes(1);
  load.mockRejectedValueOnce(new Error("broken"));
  preview.show({ ...identity, skinId: "second" });
  await settle();
  expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ phase: "error" }));
  expect(runtime.destroyed).toBe(0);
  preview.retry();
  await settle();
  expect(onState).toHaveBeenLastCalledWith({ phase: "ready", message: "" });
  expect(runtime.canvases).toBe(1);
  let finish!: (value: ManagementPreviewAssets) => void;
  load.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  preview.show({ ...identity, skinId: "stale" });
  preview.show(null);
  finish(assets);
  await settle();
  expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ phase: "empty" }));
  expect(runtime.destroyed).toBe(0);
  preview.dispose();
  preview.dispose();
  expect(runtime.destroyed).toBe(2);
});
it("reuses recently viewed graphics and evicts inactive models instead of growing GPU memory",async()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});vi.stubGlobal('devicePixelRatio',1);
  const load=vi.fn(async()=>({skeleton:new Uint8Array(),atlas:'',textures:[],animation:'Relax'}));
  const preview=createManagementPreview({clientWidth:300,clientHeight:300,append(){}} as unknown as HTMLElement,{load,onState(){}});
  const settle=async()=>{for(let n=0;n<20;n++)await Promise.resolve();};
  const identity=(characterId:string)=>({characterId,skinId:'base',modelId:'base'});
  preview.show(identity('A'));await settle();preview.show(null);
  preview.show(identity('A'));await settle();expect(load).toHaveBeenCalledTimes(1);
  preview.show(null);
  for(const id of ['B','C','D']){preview.show(identity(id));await settle();preview.show(null);}
  expect(runtime.destroyed).toBe(1);
  preview.show(identity('A'));await settle();expect(load).toHaveBeenCalledTimes(5);
  preview.dispose();expect(runtime.destroyed).toBe(5);
});
it("captures a completed fade even when a hidden window has paused ticker callbacks",async()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});vi.stubGlobal('devicePixelRatio',1);
  let now=0;vi.spyOn(performance,'now').mockImplementation(()=>now);
  const container={clientWidth:400,clientHeight:400,append(){}};
  const preview=createManagementPreview(container as unknown as HTMLElement,{load:async()=>({skeleton:new Uint8Array(),atlas:'',textures:[],animation:'Relax'}),onState(){}});
  preview.show({characterId:'A',skinId:'base',modelId:'base'});
  for(let n=0;n<10;n++)await Promise.resolve();
  expect(preview.diagnostics()?.alpha).toBe(0);
  now=550;
  expect(preview.diagnostics()?.alpha).toBe(1);
  preview.dispose();
});
it("invalidates warmed previews when package generations change",async()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});vi.stubGlobal('devicePixelRatio',1);
  const load=vi.fn(async()=>({skeleton:new Uint8Array(),atlas:'',textures:[],animation:'Relax'}));
  const preview=createManagementPreview({clientWidth:300,clientHeight:300,append(){}} as unknown as HTMLElement,{load,onState(){}});
  const identity={characterId:'A',skinId:'base',modelId:'base'};
  preview.show(identity);for(let n=0;n<20;n++)await Promise.resolve();preview.show(null);
  preview.invalidate();expect(runtime.destroyed).toBe(1);
  preview.show(identity);for(let n=0;n<20;n++)await Promise.resolve();
  expect(load).toHaveBeenCalledTimes(2);preview.dispose();expect(runtime.destroyed).toBe(2);
});
it("joins an in-flight preload instead of building the selected model twice",async()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});vi.stubGlobal('devicePixelRatio',1);
  let finish!:(assets:ManagementPreviewAssets)=>void;
  const load=vi.fn(()=>new Promise<ManagementPreviewAssets>(resolve=>{finish=resolve;})),onState=vi.fn();
  const preview=createManagementPreview({clientWidth:300,clientHeight:300,append(){}} as unknown as HTMLElement,{load,onState});
  const identity={characterId:'A',skinId:'base',modelId:'base'};
  const warmed=preview.preload(identity);preview.show(identity);
  finish({skeleton:new Uint8Array(),atlas:'',textures:[],animation:'Relax'});await warmed;
  for(let n=0;n<20;n++)await Promise.resolve();
  expect(load).toHaveBeenCalledTimes(1);expect(onState).toHaveBeenLastCalledWith({phase:'ready',message:''});
  preview.dispose();expect(runtime.destroyed).toBe(1);
});
it("releases a texture larger than the inactive GPU budget instead of caching it",async()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});vi.stubGlobal('devicePixelRatio',1);
  vi.stubGlobal('createImageBitmap',vi.fn(async()=>({width:5000,height:5000,close(){}})));
  const preview=createManagementPreview({clientWidth:300,clientHeight:300,append(){}} as unknown as HTMLElement,{
    load:async()=>({skeleton:new Uint8Array(),atlas:'',textures:[{name:'page.png',bytes:new Uint8Array()}],animation:'Relax'}),onState(){},
  });
  preview.show({characterId:'A',skinId:'base',modelId:'base'});for(let n=0;n<20;n++)await Promise.resolve();
  preview.show(null);expect(runtime.destroyed).toBe(1);preview.dispose();expect(runtime.destroyed).toBe(1);
});
