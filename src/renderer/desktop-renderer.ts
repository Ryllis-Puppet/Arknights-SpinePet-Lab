import { Application, Assets, BaseTexture, Rectangle, Texture } from "pixi.js";
import "@pixi/unsafe-eval";
import { Spine } from "@pixi-spine/all-3.8";
import { TextureAtlas } from "@pixi-spine/base";
import type { SkeletonData } from "@pixi-spine/runtime-3.8";
import {
  animationForState,
  BEHAVIOR_CONFIG,
  DEBUG_BEHAVIOR_CONFIG,
  mapAnimations,
  randomDuration,
  selectAutomaticEvent,
  transitionPetState,
  type MoveDirection,
  type PetEvent,
  type PetState,
} from "../main/fsm";
import "./desktop-style.css";

interface Manifest {
  characterName: string;
  skeleton: string;
  atlas: string;
  textures: string[];
  spineVersion: string | null;
}

interface DesktopDiagnostics {
  characterName: string;
  animation: string;
  animations: string[];
  spineVersion: string;
  webgl: true;
  contextAlpha: boolean;
  premultipliedAlpha: boolean;
  devicePixelRatio: number;
  rendererResolution: number;
  logicalSize: { width: number; height: number };
  pixelSize: { width: number; height: number };
  sampledBounds: { x: number; y: number; width: number; height: number };
  renderedBounds: { x: number; y: number; width: number; height: number };
  safePadding: number;
  transparentSurfaces: boolean;
  runtimeErrors: string[];
}

interface DesktopBehaviorVerification {
  initialState: PetState;
  moveState: PetState;
  moveAnimation: string;
  interactFromMoveState: PetState;
  interactAnimation: string;
  interactLoop: boolean;
  inactivityAfterClickMs: number;
  sitState: PetState;
  sitAnimation: string;
  sitLoop: boolean;
  sitCompletedState: PetState;
  interactFromSitState: PetState;
  sleepState: PetState;
  sleepAnimation: string;
  sleepLoop: boolean;
  interactFromSleepState: PetState;
  specialAvailable: boolean;
  specialSchedulerEvent: PetEvent | null;
  completedState: PetState;
  completedAnimation: string;
  runtimeErrors: string[];
}

interface DesktopPetBridge {
  setMovement(direction: MoveDirection | 0): void;
  onMovementEnded(listener: () => void): () => void;
}

interface DesktopTestApi {
  verifyBehavior(): Promise<DesktopBehaviorVerification>;
}

declare global {
  interface Window {
    spineDesktopReady: Promise<DesktopDiagnostics>;
    spineDesktop: DesktopTestApi;
    desktopPet: DesktopPetBridge;
  }
}

const SAFE_PADDING = 24;
const query = new URLSearchParams(location.search);
const assetBaseValue = query.get("assetBase");
const behaviorConfig = query.get("behaviorTiming") === "debug"
  ? DEBUG_BEHAVIOR_CONFIG
  : BEHAVIOR_CONFIG;
const runtimeErrors: string[] = [];

window.addEventListener("error", (event) => {
  runtimeErrors.push(event.error?.stack ?? event.message);
});
window.addEventListener("unhandledrejection", (event) => {
  runtimeErrors.push(event.reason instanceof Error ? event.reason.stack ?? event.reason.message : String(event.reason));
});

async function boot(): Promise<DesktopDiagnostics> {
  if (!assetBaseValue) throw new Error("Missing assetBase");
  const assetBase = new URL(assetBaseValue);
  const manifestResponse = await fetch(new URL("manifest.json", assetBase).href);
  if (!manifestResponse.ok) throw new Error(`manifest load failed: HTTP ${manifestResponse.status}`);
  const manifest = await manifestResponse.json() as Manifest;
  const stage = required<HTMLElement>("#stage");
  const { atlas } = await loadTextureAtlas(new URL(manifest.atlas, assetBase).href, assetBase);

  const app = new Application({
    resizeTo: stage,
    backgroundAlpha: 0,
    clearBeforeRender: true,
    antialias: true,
    resolution: devicePixelRatio,
    autoDensity: true,
  });
  if (!("gl" in app.renderer)) throw new Error("WebGL renderer unavailable");
  const canvas = app.view as HTMLCanvasElement;
  stage.append(canvas);

  Assets.add({
    alias: "desktop-skeleton",
    src: new URL(manifest.skeleton, assetBase).href,
    data: { spineAtlas: atlas },
  });
  const asset = await Assets.load<{
    spineData: SkeletonData;
    spineAtlas: TextureAtlas;
  }>("desktop-skeleton");
  const pet = new Spine(asset.spineData);
  pet.autoUpdate = false;
  pet.stateData.defaultMix = 0.15;
  app.stage.addChild(pet);

  if (pet.spineData.version !== manifest.spineVersion) {
    throw new Error(`renderer version mismatch: manifest=${manifest.spineVersion}, runtime=${pet.spineData.version}`);
  }
  const loadedPages = asset.spineAtlas.pages.map((page) => page.name);
  if (JSON.stringify(loadedPages) !== JSON.stringify(manifest.textures)) {
    throw new Error(`renderer texture pages mismatch: manifest=${manifest.textures.join(",")}, atlas=${loadedPages.join(",")}`);
  }
  const animations = pet.spineData.animations.map((animation) => ({
    name: animation.name,
    duration: animation.duration,
  }));
  if (!animations.length) throw new Error("Skeleton contains no animations");
  const catalog = mapAnimations(animations.map((animation) => animation.name));
  const stableBounds = sampleAnimationBounds(pet, animations);
  let state: PetState = "IDLE";
  let facing: MoveDirection = 1;
  let stateTimer: number | undefined;
  let lastActivityAt = performance.now();
  let lastSpecialAt = performance.now();

  const fit = (): void => fitCharacter(pet, stableBounds, app.screen.width, app.screen.height, facing);
  new ResizeObserver(fit).observe(stage);
  fit();
  pet.state.clearTracks();
  pet.skeleton.setToSetupPose();

  const clearStateTimer = (): void => {
    if (stateTimer === undefined) return;
    window.clearTimeout(stateTimer);
    stateTimer = undefined;
  };

  const inactivityMs = (): number => Math.max(0, performance.now() - lastActivityAt);

  const scheduleAutomaticBehavior = (): void => {
    clearStateTimer();
    if (state === "IDLE") {
      const ordinaryDelay = randomDuration(behaviorConfig.idleMinMs, behaviorConfig.idleMaxMs);
      const untilSit = Math.max(0, behaviorConfig.sitAfterMs - inactivityMs());
      stateTimer = window.setTimeout(runAutomaticBehavior, Math.min(ordinaryDelay, untilSit));
      return;
    }
    if (state === "SIT") {
      const untilSleep = Math.max(0, behaviorConfig.sleepAfterMs - inactivityMs());
      stateTimer = window.setTimeout(runAutomaticBehavior, untilSleep);
    }
  };

  const runAutomaticBehavior = (): void => {
    stateTimer = undefined;
    const event = selectAutomaticEvent(
      state,
      inactivityMs(),
      Math.max(0, performance.now() - lastSpecialAt),
      catalog.special !== undefined,
      Math.random,
      behaviorConfig,
    );
    if (event) dispatch(event);
    else scheduleAutomaticBehavior();
  };

  const enterState = (nextState: PetState, moveDirection?: MoveDirection): void => {
    state = nextState;
    clearStateTimer();
    const animation = animationForState(state, catalog);
    if (state === "MOVE") {
      facing = moveDirection ?? (Math.random() < 0.5 ? -1 : 1);
      fit();
      pet.state.setAnimation(0, animation, true);
      window.desktopPet.setMovement(facing);
      stateTimer = window.setTimeout(
        () => dispatch("MOVE_FINISHED"),
        randomDuration(behaviorConfig.moveMinMs, behaviorConfig.moveMaxMs),
      );
      return;
    }

    window.desktopPet.setMovement(0);
    if (state === "INTERACT" || state === "SPECIAL") {
      const completionEvent: PetEvent = state === "INTERACT" ? "INTERACT_COMPLETE" : "SPECIAL_COMPLETE";
      const entry = pet.state.setAnimation(0, animation, false);
      entry.listener = {
        complete: () => dispatch(completionEvent),
      };
      if (state === "SPECIAL") lastSpecialAt = performance.now();
      return;
    }

    if (state === "SIT") {
      const entry = pet.state.setAnimation(0, animation, false);
      entry.listener = {
        complete: () => {
          dispatch("SIT_COMPLETE");
          if (state === "SIT") scheduleAutomaticBehavior();
        },
      };
      return;
    }

    pet.state.setAnimation(0, animation, true);
    if (state === "IDLE") scheduleAutomaticBehavior();
  };

  const dispatch = (event: PetEvent, moveDirection?: MoveDirection): boolean => {
    const nextState = transitionPetState(state, event);
    if (nextState === state) return false;
    if (event === "CLICK") lastActivityAt = performance.now();
    enterState(nextState, moveDirection);
    return true;
  };

  window.desktopPet.onMovementEnded(() => dispatch("MOVE_FINISHED"));
  pet.eventMode = "static";
  pet.cursor = "pointer";
  pet.on("pointertap", () => dispatch("CLICK"));
  enterState("IDLE");
  pet.update(0);
  app.render();
  app.ticker.add(() => pet.update(app.ticker.deltaMS / 1000));

  window.spineDesktop = {
    verifyBehavior: async () => {
      const initialState = state;
      dispatch("IDLE_TIMEOUT", 1);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 1_000));
      const moveState = state;
      const moveAnimation = pet.state.getCurrent(0)?.animation.name ?? "";
      dispatch("CLICK");
      const interactFromMoveState = state;
      const interactEntry = pet.state.getCurrent(0);
      const interactAnimation = interactEntry?.animation.name ?? "";
      const interactLoop = interactEntry?.loop ?? true;
      const inactivityAfterClickMs = inactivityMs();
      const duration = animations.find((animation) => animation.name === catalog.interact)?.duration ?? 0;
      pet.update(duration + 0.01);
      app.render();

      enterState("IDLE");
      dispatch("SIT_TIMEOUT");
      const sitState = state;
      const sitEntry = pet.state.getCurrent(0);
      const sitAnimation = sitEntry?.animation.name ?? "";
      const sitLoop = sitEntry?.loop ?? true;
      const sitDuration = animations.find((animation) => animation.name === catalog.sit)?.duration ?? 0;
      pet.update(sitDuration + 0.01);
      const sitCompletedState = state;
      dispatch("CLICK");
      const interactFromSitState = state;

      enterState("SIT");
      dispatch("SLEEP_TIMEOUT");
      const sleepState = state;
      const sleepEntry = pet.state.getCurrent(0);
      const sleepAnimation = sleepEntry?.animation.name ?? "";
      const sleepLoop = sleepEntry?.loop ?? false;
      dispatch("CLICK");
      const interactFromSleepState = state;

      enterState("IDLE");
      const specialAvailable = catalog.special !== undefined;
      const specialSchedulerEvent = selectAutomaticEvent(
        state,
        inactivityMs(),
        Infinity,
        specialAvailable,
        () => 0,
        behaviorConfig,
      );
      app.render();
      return {
        initialState,
        moveState,
        moveAnimation,
        interactFromMoveState,
        interactAnimation,
        interactLoop,
        inactivityAfterClickMs,
        sitState,
        sitAnimation,
        sitLoop,
        sitCompletedState,
        interactFromSitState,
        sleepState,
        sleepAnimation,
        sleepLoop,
        interactFromSleepState,
        specialAvailable,
        specialSchedulerEvent,
        completedState: state,
        completedAnimation: pet.state.getCurrent(0)?.animation.name ?? "",
        runtimeErrors: [...runtimeErrors],
      };
    },
  };

  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const gl = (app.renderer as unknown as { gl: WebGLRenderingContext }).gl;
  const attributes = gl.getContextAttributes();
  if (!attributes?.alpha) throw new Error("WebGL context was created without alpha");
  if (!attributes.premultipliedAlpha) throw new Error("WebGL context was created without premultiplied alpha");
  const renderedBounds = pet.getBounds();
  const surfaces = [document.documentElement, document.body, stage, canvas];
  const transparentSurfaces = surfaces.every((surface) => getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)");
  if (!transparentSurfaces) throw new Error("HTML/body/stage/canvas contains an opaque background");
  if (renderedBounds.x < SAFE_PADDING - 1 || renderedBounds.y < SAFE_PADDING - 1
    || renderedBounds.right > app.screen.width - SAFE_PADDING + 1
    || renderedBounds.bottom > app.screen.height - SAFE_PADDING + 1) {
    throw new Error(`rendered character exceeds safe bounds: ${JSON.stringify(renderedBounds)}`);
  }

  return {
    characterName: manifest.characterName,
    animation: animationForState(state, catalog),
    animations: animations.map((animation) => animation.name),
    spineVersion: pet.spineData.version,
    webgl: true,
    contextAlpha: attributes.alpha,
    premultipliedAlpha: attributes.premultipliedAlpha,
    devicePixelRatio,
    rendererResolution: app.renderer.resolution,
    logicalSize: { width: app.screen.width, height: app.screen.height },
    pixelSize: { width: canvas.width, height: canvas.height },
    sampledBounds: rectangleData(stableBounds),
    renderedBounds: rectangleData(renderedBounds),
    safePadding: SAFE_PADDING,
    transparentSurfaces,
    runtimeErrors: [...runtimeErrors],
  };
}

async function loadTextureAtlas(
  atlasUrl: string,
  assetBase: URL,
): Promise<{ atlas: TextureAtlas }> {
  const response = await fetch(atlasUrl);
  if (!response.ok) throw new Error(`atlas load failed: HTTP ${response.status}`);
  const atlasText = await response.text();
  const pages = parseAtlasPageSizes(atlasText);
  if (!pages.length) throw new Error("atlas contains no texture pages");
  const images: Record<string, Texture> = {};
  for (const page of pages) {
    const textureResponse = await fetch(new URL(page.name, assetBase).href);
    if (!textureResponse.ok) throw new Error(`texture load failed: ${page.name} HTTP ${textureResponse.status}`);
    const source = await createImageBitmap(await textureResponse.blob());
    let bitmap = source;
    if (source.width !== page.width || source.height !== page.height) {
      bitmap = await createImageBitmap(source, {
        resizeWidth: page.width,
        resizeHeight: page.height,
        resizeQuality: "high",
      });
      source.close();
    }
    const baseTexture = new BaseTexture(bitmap, {
      resourceOptions: { ownsImageBitmap: true },
    });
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
  return { atlas };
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

function sampleAnimationBounds(
  pet: Spine,
  animations: Array<{ name: string; duration: number }>,
): Rectangle {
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
      if (!Number.isFinite(bounds.x + bounds.y + bounds.width + bounds.height)
        || bounds.width <= 0 || bounds.height <= 0) continue;
      if (!union) union = bounds.clone();
      else union.enlarge(bounds);
    }
  }
  if (!union) throw new Error("无法从所有动画计算有效角色边界");
  return union;
}

function fitCharacter(
  pet: Spine,
  bounds: Rectangle,
  width: number,
  height: number,
  facing: MoveDirection,
): void {
  const availableWidth = Math.max(1, width - SAFE_PADDING * 2);
  const availableHeight = Math.max(1, height - SAFE_PADDING * 2);
  const scale = Math.min(availableWidth / bounds.width, availableHeight / bounds.height);
  const scaleX = scale * facing;
  pet.scale.set(scaleX, scale);
  pet.position.set(
    width / 2 - (bounds.x + bounds.width / 2) * scaleX,
    height / 2 - (bounds.y + bounds.height / 2) * scale,
  );
}

function rectangleData(rectangle: Rectangle): { x: number; y: number; width: number; height: number } {
  return {
    x: rectangle.x,
    y: rectangle.y,
    width: rectangle.width,
    height: rectangle.height,
  };
}

function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector}`);
  return element;
}

window.spineDesktopReady = boot();
window.spineDesktopReady.catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
});
