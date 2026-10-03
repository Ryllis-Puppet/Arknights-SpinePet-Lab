import { Application, Assets, BaseTexture, Rectangle, Texture } from "pixi.js";
import "@pixi/unsafe-eval";
import { Spine } from "@pixi-spine/all-3.8";
import { TextureAtlas } from "@pixi-spine/base";
import {
  AttachmentTimeline,
  ClippingAttachment,
  ColorTimeline,
  DeformTimeline,
  DrawOrderTimeline,
  EventTimeline,
  IkConstraintTimeline,
  MeshAttachment,
  RegionAttachment,
  RotateTimeline,
  ScaleTimeline,
  ShearTimeline,
  TransformConstraintTimeline,
  TranslateTimeline,
  TwoColorTimeline,
  type SkeletonData,
} from "@pixi-spine/runtime-3.8";
import "./debug-style.css";

interface Manifest {
  characterName: string;
  internalId: string;
  skin: string;
  modelType: string;
  skeleton: string;
  atlas: string;
  textures: string[];
  spineVersion: string | null;
}

interface AnimationMetadata {
  name: string;
  duration: number;
  timelines: number;
}

interface RuntimeDiagnostics {
  runtime: string;
  spineVersion: string;
  skeleton: string;
  texturePages: string[];
  skins: string[];
  animations: AnimationMetadata[];
  bones: number;
  slots: number;
  ikConstraints: number;
  transformConstraints: number;
  pathConstraints: number;
  attachments: Record<string, number>;
  timelines: Record<string, number>;
  weightedMeshes: number;
  warnings: string[];
}

interface VerificationResult {
  animations: string[];
  frames: number;
  runtimeErrors: string[];
}

declare global {
  interface Window {
    spineDebugReady: Promise<RuntimeDiagnostics>;
    spineDebug: {
      diagnostics: RuntimeDiagnostics;
      verifyAllAnimations: () => VerificationResult;
    };
  }
}

const query = new URLSearchParams(location.search);
const assetBaseValue = query.get("assetBase");
const runtimeErrors: string[] = [];
const runtimeWarnings: string[] = [];
const logElement = required<HTMLPreElement>("#log");

window.addEventListener("error", (event) => runtimeErrors.push(event.error?.stack ?? event.message));
window.addEventListener("unhandledrejection", (event) => {
  runtimeErrors.push(event.reason instanceof Error ? event.reason.stack ?? event.reason.message : String(event.reason));
});
const originalWarn = console.warn.bind(console);
console.warn = (...values: unknown[]) => {
  const message = values.map(String).join(" ");
  if (/(spine|unsupported|parse|atlas|skeleton)/i.test(message)) runtimeWarnings.push(message);
  originalWarn(...values);
};

function log(message: string): void {
  logElement.textContent += `${message}\n`;
  console.log(message);
}

async function boot(): Promise<RuntimeDiagnostics> {
  if (!assetBaseValue) throw new Error("Missing assetBase");
  const assetBase = new URL(assetBaseValue);
  const manifestResponse = await fetch(new URL("manifest.json", assetBase).href);
  if (!manifestResponse.ok) throw new Error(`manifest load failed: HTTP ${manifestResponse.status}`);
  const manifest = await manifestResponse.json() as Manifest;
  const skeletonUrl = new URL(manifest.skeleton, assetBase).href;
  const atlasUrl = new URL(manifest.atlas, assetBase).href;
  const stage = required<HTMLElement>("#stage");
  const { atlas, adjustments } = await loadTextureAtlas(atlasUrl, assetBase);

  const app = new Application({
    resizeTo: stage,
    backgroundAlpha: 0,
    antialias: true,
    resolution: Math.min(devicePixelRatio, 2),
    autoDensity: true,
  });
  if (!("gl" in app.renderer)) throw new Error("WebGL renderer unavailable");
  stage.prepend(app.view as HTMLCanvasElement);

  Assets.add({
    alias: "debug-skeleton",
    src: skeletonUrl,
    data: { spineAtlas: atlas },
  });
  const asset = await Assets.load<{
    spineData: SkeletonData;
    spineAtlas: TextureAtlas;
  }>("debug-skeleton");
  const pet = new Spine(asset.spineData);
  pet.autoUpdate = false;
  pet.stateData.defaultMix = 0.15;
  app.stage.addChild(pet);

  const animations = pet.spineData.animations.map((animation) => ({
    name: animation.name,
    duration: animation.duration,
    timelines: animation.timelines.length,
  }));
  if (!animations.length) throw new Error("Skeleton contains no animations");
  if (pet.spineData.version !== manifest.spineVersion) {
    throw new Error(`renderer version mismatch: manifest=${manifest.spineVersion}, runtime=${pet.spineData.version}`);
  }
  const loadedPages = asset.spineAtlas.pages.map((page) => page.name);
  if (JSON.stringify(loadedPages) !== JSON.stringify(manifest.textures)) {
    throw new Error(`renderer texture pages mismatch: manifest=${manifest.textures.join(",")}, atlas=${loadedPages.join(",")}`);
  }

  const preferred = ["Relax", "Idle", "Default"].find((name) =>
    animations.some((animation) => animation.name === name),
  ) ?? animations[0]!.name;
  const stableBounds = sampleAnimationBounds(pet, animations);
  let playing = true;
  let currentAnimation = preferred;

  const select = required<HTMLSelectElement>("#animations");
  const play = required<HTMLButtonElement>("#play");
  const replay = required<HTMLButtonElement>("#replay");
  const loop = required<HTMLInputElement>("#loop");
  const mix = required<HTMLInputElement>("#mix");
  const status = required<HTMLElement>("#playback-status");
  const animationList = required<HTMLElement>("#animation-list");
  required<HTMLElement>("#model-name").textContent =
    `${manifest.characterName} · ${manifest.skin}/${manifest.modelType} · Spine ${manifest.spineVersion ?? "?"}`;

  for (const animation of animations) {
    select.add(new Option(
      `${animation.name} (${animation.duration.toFixed(3)}s)`,
      animation.name,
      animation.name === preferred,
      animation.name === preferred,
    ));
    const row = document.createElement("div");
    row.className = "animation-row";
    row.dataset.animation = animation.name;
    const name = document.createElement("span");
    name.textContent = animation.name;
    const duration = document.createElement("span");
    duration.textContent = `${animation.duration.toFixed(3)}s`;
    row.append(name, duration);
    row.addEventListener("click", () => {
      select.value = animation.name;
      playAnimation(animation.name, false);
    });
    animationList.append(row);
  }

  function updateCurrentRow(): void {
    for (const row of animationList.querySelectorAll<HTMLElement>(".animation-row")) {
      row.classList.toggle("current", row.dataset.animation === currentAnimation);
    }
  }

  function playAnimation(name: string, restart: boolean): void {
    if (restart) {
      pet.state.clearTracks();
      pet.skeleton.setToSetupPose();
    }
    currentAnimation = name;
    pet.state.setAnimation(0, name, loop.checked);
    playing = true;
    play.textContent = "暂停";
    select.value = name;
    updateCurrentRow();
  }

  play.addEventListener("click", () => {
    playing = !playing;
    play.textContent = playing ? "暂停" : "继续";
  });
  replay.addEventListener("click", () => playAnimation(select.value, true));
  select.addEventListener("change", () => playAnimation(select.value, false));
  loop.addEventListener("change", () => playAnimation(select.value, true));
  mix.addEventListener("change", () => {
    const value = Number(mix.value);
    pet.stateData.defaultMix = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.15;
    mix.value = pet.stateData.defaultMix.toFixed(2);
  });

  const fit = () => fitCharacter(pet, stableBounds, app.screen.width, app.screen.height);
  new ResizeObserver(fit).observe(stage);
  app.ticker.add(() => {
    if (playing) pet.update(app.ticker.deltaMS / 1000);
    const entry = pet.state.getCurrent(0);
    const duration = animations.find((animation) => animation.name === currentAnimation)?.duration ?? 0;
    const time = duration > 0 ? Math.min(entry?.trackTime ?? 0, duration) : 0;
    status.textContent = `${currentAnimation} · ${time.toFixed(3)} / ${duration.toFixed(3)}s · ${loop.checked ? "loop" : "once"}`;
  });

  playAnimation(preferred, true);
  fit();
  pet.update(0);
  app.render();

  const diagnostics: RuntimeDiagnostics = {
    runtime: "@pixi-spine/all-3.8 4.0.6 + PixiJS 7.4.3 WebGL",
    spineVersion: pet.spineData.version,
    skeleton: manifest.skeleton,
    texturePages: loadedPages,
    skins: pet.spineData.skins.map((skin) => skin.name),
    animations,
    bones: pet.spineData.bones.length,
    slots: pet.spineData.slots.length,
    ikConstraints: pet.spineData.ikConstraints.length,
    transformConstraints: pet.spineData.transformConstraints.length,
    pathConstraints: pet.spineData.pathConstraints.length,
    attachments: countAttachmentTypes(pet.spineData),
    timelines: countTimelineTypes(pet.spineData),
    weightedMeshes: countWeightedMeshes(pet.spineData),
    warnings: [...runtimeWarnings],
  };

  log(`Runtime: ${diagnostics.runtime}`);
  log(`Asset: ${manifest.internalId} / ${manifest.skeleton}`);
  log(`Spine: ${diagnostics.spineVersion}`);
  log(`Texture pages (${diagnostics.texturePages.length}): ${diagnostics.texturePages.join(", ")}`);
  for (const adjustment of adjustments) log(`Texture normalization: ${adjustment}`);
  log(`Skins (${diagnostics.skins.length}): ${diagnostics.skins.join(", ")}`);
  log(`Bones ${diagnostics.bones}; slots ${diagnostics.slots}; IK ${diagnostics.ikConstraints}; transform ${diagnostics.transformConstraints}; path ${diagnostics.pathConstraints}`);
  log(`Attachments: ${formatCounts(diagnostics.attachments)}; weighted meshes ${diagnostics.weightedMeshes}`);
  log(`Timelines: ${formatCounts(diagnostics.timelines)}`);
  log(`Animations (${animations.length}):`);
  for (const animation of animations) log(`  ${animation.name}: ${animation.duration.toFixed(3)}s`);
  log(`Warnings: ${diagnostics.warnings.length ? diagnostics.warnings.join(" | ") : "none"}`);

  window.spineDebug = {
    diagnostics,
    verifyAllAnimations: () => {
      playing = false;
      const verified: string[] = [];
      let frames = 0;
      const gl = (app.renderer as unknown as { gl: WebGLRenderingContext }).gl;
      for (const animation of animations) {
        pet.state.clearTracks();
        pet.skeleton.setToSetupPose();
        pet.state.setAnimation(0, animation.name, false);
        const steps = Math.max(1, Math.ceil(animation.duration * 60));
        for (let frame = 0; frame <= steps; frame++) {
          const target = Math.min(animation.duration, frame / 60);
          const previous = frame === 0 ? 0 : Math.min(animation.duration, (frame - 1) / 60);
          pet.update(target - previous);
          app.render();
          frames++;
          const error = gl.getError();
          if (error !== gl.NO_ERROR) runtimeErrors.push(`${animation.name} frame ${frame}: WebGL error ${error}`);
        }
        verified.push(animation.name);
      }
      playAnimation(preferred, true);
      pet.update(0);
      app.render();
      return { animations: verified, frames, runtimeErrors: [...runtimeErrors] };
    },
  };
  return diagnostics;
}

async function loadTextureAtlas(
  atlasUrl: string,
  assetBase: URL,
): Promise<{ atlas: TextureAtlas; adjustments: string[] }> {
  const response = await fetch(atlasUrl);
  if (!response.ok) throw new Error(`atlas load failed: HTTP ${response.status}`);
  const atlasText = await response.text();
  const pages = parseAtlasPageSizes(atlasText);
  if (!pages.length) throw new Error("atlas contains no texture pages");
  const images: Record<string, Texture> = {};
  const adjustments: string[] = [];
  for (const page of pages) {
    const textureResponse = await fetch(new URL(page.name, assetBase).href);
    if (!textureResponse.ok) throw new Error(`texture load failed: ${page.name} HTTP ${textureResponse.status}`);
    const source = await createImageBitmap(await textureResponse.blob());
    const sourceSize = `${source.width}x${source.height}`;
    let bitmap = source;
    if (source.width !== page.width || source.height !== page.height) {
      bitmap = await createImageBitmap(source, {
        resizeWidth: page.width,
        resizeHeight: page.height,
        resizeQuality: "high",
      });
      source.close();
      adjustments.push(`${page.name} ${sourceSize} → atlas ${page.width}×${page.height}`);
    }
    const baseTexture = new BaseTexture(bitmap, {
      resourceOptions: { ownsImageBitmap: true },
    });
    console.log(`[texture] ${page.name}: source ${sourceSize}; bitmap ${bitmap.width}x${bitmap.height}; base ${baseTexture.width}x${baseTexture.height}`);
    images[page.name] = new Texture(baseTexture);
  }
  const atlas = await new Promise<TextureAtlas>((resolve, reject) => {
    new TextureAtlas(
      atlasText,
      (pageName, done) => {
        const texture = images[pageName];
        if (!texture) {
          reject(new Error(`atlas requested undeclared texture page ${pageName}`));
          return;
        }
        done(texture.baseTexture);
      },
      (loaded) => {
        if (loaded) resolve(loaded);
        else reject(new Error("atlas could not bind texture pages"));
      },
    );
  });
  return { atlas, adjustments };
}

function parseAtlasPageSizes(atlas: string): Array<{ name: string; width: number; height: number }> {
  const lines = atlas.replace(/\r\n?/g, "\n").split("\n");
  const pages: Array<{ name: string; width: number; height: number }> = [];
  let expectPage = true;
  let current: { name: string; width: number; height: number } | undefined;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      expectPage = true;
      current = undefined;
      continue;
    }
    if (expectPage && !line.includes(":")) {
      current = { name: line, width: 0, height: 0 };
      pages.push(current);
      expectPage = false;
      continue;
    }
    const size = current ? line.match(/^size:\s*(\d+)\s*,\s*(\d+)$/i) : null;
    if (size && current!.width === 0 && current!.height === 0) {
      current!.width = Number(size[1]);
      current!.height = Number(size[2]);
    }
  }
  for (const page of pages) {
    if (!page.width || !page.height) throw new Error(`atlas page ${page.name} has no valid size`);
  }
  return pages;
}

function sampleAnimationBounds(pet: Spine, animations: AnimationMetadata[]): Rectangle {
  let union: Rectangle | undefined;
  for (const animation of animations) {
    pet.state.clearTracks();
    pet.skeleton.setToSetupPose();
    pet.state.setAnimation(0, animation.name, false);
    const steps = Math.max(1, Math.ceil(animation.duration * 12));
    for (let frame = 0; frame <= steps; frame++) {
      const target = Math.min(animation.duration, frame / 12);
      const previous = frame === 0 ? 0 : Math.min(animation.duration, (frame - 1) / 12);
      pet.update(target - previous);
      const bounds = pet.getLocalBounds();
      if (!Number.isFinite(bounds.x + bounds.y + bounds.width + bounds.height) || bounds.width <= 0 || bounds.height <= 0) continue;
      if (!union) union = bounds.clone();
      else union.enlarge(bounds);
    }
  }
  if (!union) throw new Error("无法从所有动画计算有效角色边界");
  return union;
}

function fitCharacter(pet: Spine, bounds: Rectangle, width: number, height: number): void {
  const scale = Math.min((width * 0.88) / bounds.width, (height * 0.88) / bounds.height);
  pet.scale.set(scale);
  pet.position.set(
    width / 2 - (bounds.x + bounds.width / 2) * scale,
    height / 2 - (bounds.y + bounds.height / 2) * scale,
  );
}

function countAttachmentTypes(data: SkeletonData): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      const name = attachmentTypeName(entry.attachment);
      counts[name] = (counts[name] ?? 0) + 1;
    }
  }
  return counts;
}

function countWeightedMeshes(data: SkeletonData): number {
  let count = 0;
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      if (!(entry.attachment instanceof MeshAttachment)) continue;
      const bones = entry.attachment.bones;
      if (bones?.length) count++;
    }
  }
  return count;
}

function countTimelineTypes(data: SkeletonData): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const animation of data.animations) {
    for (const timeline of animation.timelines) {
      const name = timelineTypeName(timeline);
      counts[name] = (counts[name] ?? 0) + 1;
    }
  }
  return counts;
}

function attachmentTypeName(attachment: unknown): string {
  if (attachment instanceof MeshAttachment) return "MeshAttachment";
  if (attachment instanceof RegionAttachment) return "RegionAttachment";
  if (attachment instanceof ClippingAttachment) return "ClippingAttachment";
  return "OtherAttachment";
}

function timelineTypeName(timeline: unknown): string {
  if (timeline instanceof AttachmentTimeline) return "AttachmentTimeline";
  if (timeline instanceof TwoColorTimeline) return "TwoColorTimeline";
  if (timeline instanceof ColorTimeline) return "ColorTimeline";
  if (timeline instanceof DeformTimeline) return "DeformTimeline";
  if (timeline instanceof DrawOrderTimeline) return "DrawOrderTimeline";
  if (timeline instanceof EventTimeline) return "EventTimeline";
  if (timeline instanceof IkConstraintTimeline) return "IkConstraintTimeline";
  if (timeline instanceof TransformConstraintTimeline) return "TransformConstraintTimeline";
  if (timeline instanceof RotateTimeline) return "RotateTimeline";
  if (timeline instanceof ScaleTimeline) return "ScaleTimeline";
  if (timeline instanceof ShearTimeline) return "ShearTimeline";
  if (timeline instanceof TranslateTimeline) return "TranslateTimeline";
  return "OtherTimeline";
}

function formatCounts(counts: Record<string, number>): string {
  return Object.entries(counts).map(([name, count]) => `${name}=${count}`).join(", ");
}

function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing UI element ${selector}`);
  return element;
}

window.spineDebugReady = boot();
window.spineDebugReady.catch((error: unknown) => {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  runtimeErrors.push(message);
  log(message);
  const stageError = required<HTMLElement>("#stage-error");
  stageError.hidden = false;
  stageError.textContent = message;
  document.body.classList.add("failed");
});
