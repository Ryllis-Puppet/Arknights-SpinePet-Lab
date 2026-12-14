import { createPrtsSpineTexture } from "./prts-spine-texture";
import { loadSkeleton } from "./load-skeleton";
import { Application, Rectangle, Texture } from "pixi.js";
import { modelViewportFit, containRenderedPose, renderedModelInsideViewport, RENDER_SAFE_PADDING } from "../main/model-viewport-fit";
import "@pixi/unsafe-eval";
import { Spine } from "@pixi-spine/all-3.8";
import { TextureAtlas } from "@pixi-spine/base";
import type { SkeletonData } from "@pixi-spine/runtime-3.8";
import {
  animationForState,
  animationLoopsForState,
  BEHAVIOR_CONFIG,
  DEBUG_BEHAVIOR_CONFIG,
  mapAnimations,
  randomDuration,
  selectAutomaticEvent,
  TransitionRevision,
  transitionPetState,
  type MoveDirection,
  type PetEvent,
  type PetState,
} from "../main/fsm";
import {
  calculateSitGroundCorrection,
} from "../main/pose-ground";
import {
  calculateEffectiveScale,
  groundInset,
  PRODUCTION_SCALE,
  requireUserScale,
  type UserScale,
} from "../main/scale-model";
import {
  containsInteractionPoint,
  interactionPoseForState,
  transformInteractionBounds,
  type InteractionBounds,
  type InteractionPose,
} from "../main/desktop-interaction";
import { DesktopDragLifecycle, type DesktopDragSnapshot } from "../main/desktop-drag";
import { resolveClickPolicy } from "../main/click-policy";
import {
  BehaviorSchedulerV2,
  DEFAULT_BEHAVIOR_PROFILE,
  scaleBehaviorProfile,
  schedulerDecisionToEvent,
  type SchedulerContext,
  type SchedulerDecision,
} from "../main/behavior-scheduler-v2";
import {
  BehaviorSchedulerV21,
  DEBUG_ACCEPTANCE_BEHAVIOR_PROFILE,
  PRODUCTION_BEHAVIOR_PROFILE,
} from "../main/behavior-scheduler-v2-1";
import {
  evaluateDisturbancePolicy,
  type DisturbanceMode,
  type DisturbanceSnapshot,
} from "../main/disturbance-policy";
import {
  evaluateActivityAreaModeChange,
  type ActivityAreaMode,
} from "../main/desktop-activity-area";
import {
  DragVelocityTracker,
  behaviorAfterManualDrag,
  resolvePresentation,
  type PlacementState,
} from "../main/presentation-resolver";
import {
  calculateViewportOverflow,
  type ViewportOverflow,
} from "../main/desktop-window";
import type {
  ScaleChangeAccepted,
  ScaleChangeResult,
  ScaleStateSnapshot,
} from "../main/desktop-scale";
import {
  RendererScaleTransactionGuard,
  RendererSpecialWindowTransaction,
  type RendererScaleTransactionLease,
} from "./scale-special-transaction";
import { AutonomousMoveRequestGate } from "./autonomous-move-request";
import "./desktop-style.css";

interface Manifest {
  characterName: string;
  skin: string;
  modelType: string;
  skeleton: string;
  atlas: string;
  textures: string[];
  spineVersion: string | null;
}

interface DesktopDiagnostics {
  characterName: string;
  skin: string;
  modelType: string;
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
  relaxLocalBounds: InteractionBounds;
  renderBounds: InteractionBounds;
  windowBounds: InteractionBounds;
  interactionBounds: InteractionBounds;
  productionScale: number;
  modelFitScale: number;
  userScale: number;
  effectiveScale: number;
  groundY: number;
  relaxBottom: number;
  sitBottom: number;
  groundDelta: number;
  sitPoseOffsetY: number;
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
  autoMovePlacementAfterClick: PlacementState;
  repeatClick: {
    state: PetState;
    sameTrackEntry: boolean;
    sameCompletionListener: boolean;
    animationRevisionPreserved: boolean;
    timelinePreserved: boolean;
    completionTransitionCount: number;
  };
  sitState: PetState;
  sitAnimation: string;
  sitLoop: boolean;
  sitLoopedState: PetState;
  sitTrackEntryPreserved: boolean;
  sitCompletionListenerAttached: boolean;
  sitDecisionDeadlinePreserved: boolean;
  sitScheduledExitState: PetState;
  sitScheduledExitAnimation: string;
  relaxBeforeSitBottom: number;
  sitStartBottom: number;
  sitEndBottom: number;
  sitTransitionBottomMin: number;
  sitTransitionBottomMax: number;
  relaxAfterSitBottom: number;
  relaxTransitionBottomMin: number;
  relaxTransitionBottomMax: number;
  initialScaleY: number;
  sitScaleY: number;
  sitWakeState: PetState;
  sitInactivityAfterClickMs: number;
  sitPostWakeAutomaticEvent: PetEvent | null;
  sleepState: PetState;
  sleepAnimation: string;
  sleepLoop: boolean;
  sleepWakeState: PetState;
  sleepInactivityAfterClickMs: number;
  sleepPostWakeAutomaticEvent: PetEvent | null;
  sleepWakeScalePreserved: boolean;
  sleepWakeAnchorPreserved: boolean;
  committedDrag: {
    interactStateDuring: PetState;
    interactAnimationDuring: string;
    interactCompletionState: PetState;
    interactCompletionKeptDrag: boolean;
    interactStateAfter: PetState;
    sitStateDuring: PetState;
    sitAnimationDuring: string;
    sitStateAfter: PetState;
    sitAnimationAfter: string;
    sleepStateDuring: PetState;
    sleepAnimationDuring: string;
    sleepStateAfter: PetState;
    sleepAnimationAfter: string;
  };
  specialAvailable: boolean;
  specialUserScale: UserScale | null;
  specialScaleChangeRejected: boolean | null;
  specialSchedulerEvent: PetEvent | null;
  specialState: PetState | null;
  specialAnimation: string | null;
  specialLoop: boolean | null;
  specialDuration: number | null;
  specialProtectedState: PetState | null;
  specialInactivityAfterClickMs: number | null;
  specialDragAllowed: boolean | null;
  specialCompletedState: PetState | null;
  specialWindowCycles: SpecialWindowCycle[];
  completedState: PetState;
  completedAnimation: string;
  animationScaleChecks: AnimationScaleCheck[];
  interactionBounds: {
    initial: InteractionBounds;
    move: InteractionBounds;
    sit: InteractionBounds;
    sleep: InteractionBounds;
    special: InteractionBounds | null;
  };
  runtimeErrors: string[];
}

interface AnimationScaleCheck {
  state: PetState;
  animation: string;
  effectiveScale: number;
  displayScale: number;
  animationRevisionPreserved: boolean;
}

interface DesktopPetBridge {
  voiceEvent?(event: { kind: "state" | "interaction"; behavior: string; dragging: boolean; menuOpen: boolean }): void;
  setInteractionBounds(bounds: InteractionBounds): void;
  setRelaxInteractionBounds(bounds: InteractionBounds): void;
  updatePointer(point: { x: number; y: number }): void;
  clearPointer(): void;
  setMovement(direction: MoveDirection | 0): void;
  requestAutoMove(direction: MoveDirection): Promise<MoveDirection | 0>;
  prepareDrag(
    point: { x: number; y: number },
    interactionBounds: InteractionBounds,
  ): Promise<boolean>;
  startDrag(point: { x: number; y: number }): Promise<DesktopDragSnapshot>;
  updateDrag(point: { x: number; y: number }): Promise<void>;
  endDrag(point: { x: number; y: number }): Promise<DesktopDragSnapshot>;
  cancelDrag(): Promise<DesktopDragSnapshot>;
  setUserScale(userScale: UserScale, transactionId: number): Promise<ScaleChangeResult>;
  completeUserScale(transactionId: number): Promise<{ completed: boolean }>;
  getUserScale(): Promise<ScaleStateSnapshot>;
  getDisturbanceState(): Promise<DisturbanceSnapshot>;
  showContextMenu(): void;
  recordBehaviorTimeline(entry: string): void;
  recordDisturbanceDebug(entry: string): void;
  expandSpecialWindow(
    transactionId: number,
    overflow: ViewportOverflow,
  ): Promise<SpecialWindowSnapshot>;
  restoreSpecialWindow(transactionId: number): Promise<SpecialWindowSnapshot>;
  recoverSpecialWindow(transactionId: number): Promise<SpecialWindowSnapshot>;
  requestSpecialSessionRecovery(
    transactionId: number,
    errors: string[],
  ): Promise<{ scheduled: boolean }>;
  onMovementEnded(listener: () => void): () => void;
  onUserScaleSelected(listener: (userScale: UserScale) => void): () => void;
  onContextMenuVisibilityChanged(listener: (open: boolean) => void): () => void;
  onDisturbanceModeChanged(listener: (mode: DisturbanceMode) => void): () => void;
  onActivityAreaModeChanged(listener: (mode: ActivityAreaMode) => void): () => void;
}

interface UserScaleSnapshot {
  previousUserScale: UserScale;
  userScale: UserScale;
  effectiveScale: number;
  displayScale: number;
  state: PetState;
  animation: string;
  animationRevisionBefore: number;
  animationRevisionAfter: number;
  normalContentBounds: InteractionBounds;
  logicalSize: { width: number; height: number };
  pixelSize: { width: number; height: number };
  desktopAnchorBefore: { x: number; y: number };
  desktopAnchorAfter: { x: number; y: number };
  interactionBoundsBefore: InteractionBounds;
  interactionBoundsAfter: InteractionBounds;
  sitPoseOffsetY: number;
}

interface UserScaleVerification {
  sequence: UserScaleSnapshot[];
  runtimeErrors: string[];
}

interface SpecialWindowSnapshot {
  transactionId: number;
  expanded: boolean;
  normalContentBounds: InteractionBounds;
  contentBounds: InteractionBounds;
  normalWindowBounds: InteractionBounds;
  windowBounds: InteractionBounds;
  offset: { x: number; y: number };
}

interface SpecialWindowCycle {
  overflow: ViewportOverflow;
  renderBounds: InteractionBounds;
  expanded: boolean;
  normalContentBounds: InteractionBounds;
  expandedContentBounds: InteractionBounds;
  restoredContentBounds: InteractionBounds;
  normalWindowBounds: InteractionBounds;
  expandedWindowBounds: InteractionBounds;
  restoredWindowBounds: InteractionBounds;
  expandedLogicalSize: { width: number; height: number };
  restoredLogicalSize: { width: number; height: number };
  expandedPixelSize: { width: number; height: number };
  restoredPixelSize: { width: number; height: number };
  normalDesktopAnchor: { x: number; y: number };
  expandedDesktopAnchor: { x: number; y: number };
  restoredDesktopAnchor: { x: number; y: number };
  scaleBefore: number;
  scaleDuring: number;
  scaleAfter: number;
  interactionBoundsBefore: InteractionBounds;
  interactionBoundsDuring: InteractionBounds;
  interactionBoundsAfter: InteractionBounds;
}

interface InteractionSnapshot {
  state: PetState;
  animation: string;
  loop: boolean;
  bounds: InteractionBounds;
}

interface BehaviorPlacementSnapshot extends InteractionSnapshot {
  placement: PlacementState;
}

interface DesktopTestApi {
  getRuntimeHealth(): unknown;
  setVoicePlaybackActive(active: boolean): void;
  expireInactivityForVerification(decide?: boolean): { state: PetState; voicePlaybackActive: boolean; inactivityMs: number };
  setSwitchPreparing(preparing: boolean): {
    accepted: boolean;
    reason?: "drag-active" | "interact-active" | "special-active";
    state: PetState;
    dragging: boolean;
  };
  verifyBehavior(): Promise<DesktopBehaviorVerification>;
  setUserScale(userScale: number): Promise<UserScaleSnapshot>;
  selectUserScale(userScale: number): Promise<ScaleTransitionSnapshot>;
  verifyUserScale(): Promise<UserScaleVerification>;
  verifyStage3Transactions(): Promise<{
    fault: string;
    specialBlockedWhileScalePending: boolean;
    finalScaleBeforeSpecial: UserScale;
    specialStarted: boolean;
    specialScale: number | null;
    completedState: PetState;
    transactionState: string;
    runtimeErrors: string[];
  }>;
  getScaleSnapshot(): {
    userScale: UserScale;
    effectiveScale: number;
    displayScale: number;
    state: PetState;
    animationRevision: number;
    animationSamples: number[];
    logicalSize: { width: number; height: number };
  };
  waitForScaleTransition(): Promise<ScaleTransitionSnapshot>;
  getInteractionSnapshot(): InteractionSnapshot;
  startAutoMoveForVerification(direction: MoveDirection): BehaviorPlacementSnapshot;
  setDisturbanceModeForVerification(mode: DisturbanceMode): BehaviorPlacementSnapshot;
  clickForVerification(): BehaviorPlacementSnapshot;
  completeInteractionForVerification(): InteractionSnapshot;
  verifyPointerDrag(request: {
    startClient: { x: number; y: number };
    startScreen: { x: number; y: number };
    thresholdScreen: { x: number; y: number };
    endScreen: { x: number; y: number };
  }): Promise<{
    stateBefore: PetState;
    stateAfter: PetState;
    stateAfterCooldownProbe: PetState;
    animationAfter: string;
    interactionBoundsBefore: InteractionBounds;
    interactionBoundsAfter: InteractionBounds;
    userScaleBefore: UserScale;
    userScaleAfter: UserScale;
    displayScaleBefore: number;
    displayScaleAfter: number;
    localAnchorBefore: { x: number; y: number };
    localAnchorAfter: { x: number; y: number };
    facingBefore: MoveDirection;
    facingAfter: MoveDirection;
    runtimeErrors: string[];
  }>;
}

interface ScaleTransitionSnapshot {
    userScale: UserScale;
    effectiveScale: number;
    displayScale: number;
    state: PetState;
    animationRevision: number;
    animationSamples: number[];
    logicalSize: { width: number; height: number };
}

declare global {
  interface Window {
    spineDesktopReady: Promise<DesktopDiagnostics>;
    spineDesktop: DesktopTestApi;
    desktopPet: DesktopPetBridge;
  }
}

const SPECIAL_RENDER_PADDING = 2;
const SPECIAL_BOUNDS_SAMPLE_RATE = 60;
const POSE_MIX_SECONDS = 0.15;
const DRAG_IDLE_COOLDOWN_MS = 1_500;
const query = new URLSearchParams(location.search);
const assetBaseValue = query.get("assetBase");
const stage3Fault = query.get("stage3Fault") ?? "";
const schedulerMode = query.get("scheduler") ?? "legacy";
const behaviorConfig = query.get("behaviorTiming") === "debug"
  ? DEBUG_BEHAVIOR_CONFIG
  : BEHAVIOR_CONFIG;
const behaviorProfileV2 = query.get("behaviorTiming") === "debug"
  ? scaleBehaviorProfile(DEFAULT_BEHAVIOR_PROFILE, 0.1)
  : DEFAULT_BEHAVIOR_PROFILE;
const behaviorProfileV21 = query.get("behaviorTiming") === "debug"
  ? DEBUG_ACCEPTANCE_BEHAVIOR_PROFILE
  : PRODUCTION_BEHAVIOR_PROFILE;
const disturbanceDebug = query.get("behaviorTiming") === "debug";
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

  const spineData = await loadSkeleton(new URL(manifest.skeleton, assetBase).href, atlas);
  const pet = new Spine(spineData);
  pet.autoUpdate = false;
  pet.stateData.defaultMix = POSE_MIX_SECONDS;
  app.stage.addChild(pet);

  if (pet.spineData.version !== manifest.spineVersion) {
    throw new Error(`renderer version mismatch: manifest=${manifest.spineVersion}, runtime=${pet.spineData.version}`);
  }
  const loadedPages = atlas.pages.map((page) => page.name);
  if (JSON.stringify(loadedPages) !== JSON.stringify(manifest.textures)) {
    throw new Error(`renderer texture pages mismatch: manifest=${manifest.textures.join(",")}, atlas=${loadedPages.join(",")}`);
  }
  const animations = pet.spineData.animations.map((animation) => ({
    name: animation.name,
    duration: animation.duration,
  }));
  if (!animations.length) throw new Error("Skeleton contains no animations");
  const catalog = mapAnimations(animations.map((animation) => animation.name));
  const relaxAnimation = requiredAnimation(animations, catalog.idle);
  const sitAnimation = requiredAnimation(animations, catalog.sit);
  const specialAnimation = catalog.special
    ? requiredAnimation(animations, catalog.special)
    : undefined;
  function measureNormalPoses(readBounds: BoundsReader) {
    const measure = (animation: typeof relaxAnimation) =>
      measureAnimationBounds(spineData, animation, 12, readBounds);
    const idle = measure(relaxAnimation);
    const poses: Record<InteractionPose, Rectangle> = {
      IDLE: idle,
      MOVE: measure(requiredAnimation(animations, catalog.move)),
      INTERACT: catalog.interact ? measure(requiredAnimation(animations, catalog.interact)) : idle.clone(),
      SIT: measure(sitAnimation),
      SLEEP: measure(requiredAnimation(animations, catalog.sleep)),
    };
    const fit = modelViewportFit(idle, Object.values(poses), app.screen, groundInset());
    return { poses, fit, readBounds };
  }

  let normal = measureNormalPoses(localBounds);
  if (normal.fit < 1) {
    const visible = measureNormalPoses(visibleLocalBounds);
    if (visible.fit > normal.fit) normal = visible;
  }
  const { poses: interactionLocalBoundsByPose, readBounds } = normal;
  const stableBounds = interactionLocalBoundsByPose.IDLE;
  const normalPoseBounds = Object.values(interactionLocalBoundsByPose);
  let modelFitScale = normal.fit;
  const worldBounds = () => readBounds === localBounds ? pet.getBounds() : visibleBounds(pet, false);
  const sitProbe = new Spine(spineData);
  const sitBounds = sampleAnimationEndBounds(sitProbe, sitAnimation, readBounds);
  sitProbe.destroy();
  const effectiveModelScale = (userScale: number): number => calculateEffectiveScale(userScale * modelFitScale);
  const specialLocalBounds = specialAnimation
    ? measureAnimationBounds(spineData, specialAnimation, SPECIAL_BOUNDS_SAMPLE_RATE)
    : undefined;
  let normalViewportSize = { width: app.screen.width, height: app.screen.height };
  const initialScaleState = await window.desktopPet.getUserScale();
  const initialDisturbanceState = await window.desktopPet.getDisturbanceState();
  let disturbanceMode = initialDisturbanceState.effectiveMode;
  let displayUserScale = initialScaleState.committedUserScale as number;
  let scaleTarget: UserScale = initialScaleState.committedUserScale;
  let scaleAnimation: Promise<void> | undefined;
  let scaleTransition: Promise<void> = Promise.resolve();
  let scaleSelectionQueue: Promise<void> = Promise.resolve();
  const scaleTransactions = new RendererScaleTransactionGuard();
  let lastScaleSamples = [displayUserScale];
  let sitGroundCorrection = calculateSitGroundCorrection(
    stableBounds,
    sitBounds,
    displayUserScale * modelFitScale,
  );
  let state: PetState = "IDLE";
  let voicePlaybackActive = false;
  const transitionRevision = new TransitionRevision();
  const autonomousMoveRequests = new AutonomousMoveRequestGate();
  let animationRevision = 0;
  let facing: MoveDirection = 1;
  let placement: PlacementState = "STATIONARY";
  let dragRevision = 0;
  let presentationMoving = false;
  const dragVelocity = new DragVelocityTracker();
  let isDragActive = (): boolean => false;
  let stateTimer: number | undefined;
  let switchPreparing = false;
  const bootStartedAt = performance.now();
  let behaviorEnteredAt = bootStartedAt;
  let previousBehavior: PetState | null = null;
  let previousAutonomousBehavior: SchedulerDecision | null = null;
  let autonomousMoveActive = false;
  let lastActivityAt = bootStartedAt;
  let lastMoveAt: number | null = null;
  let lastSitAt: number | null = null;
  let lastSpecialAt: number | null = bootStartedAt;
  let lastWakeAt: number | null = null;
  let lastDragEndAt: number | null = null;
  let lastInteractionAt: number | null = null;
  let menuOpen = false;
  const behaviorSchedulerV21 = schedulerMode === "v2.1"
    ? new BehaviorSchedulerV21({
      clock: { now: () => performance.now() },
      random: { next: () => Math.random() },
      profile: behaviorProfileV21,
      specialAvailable: catalog.special !== undefined,
    })
    : null;
  behaviorSchedulerV21?.onDisturbanceModeChanged(disturbanceMode);
  const behaviorScheduler = schedulerMode === "v2"
    ? new BehaviorSchedulerV2({
      clock: { now: () => performance.now() },
      random: { next: () => Math.random() },
      profile: behaviorProfileV2,
    })
    : behaviorSchedulerV21;
  let poseOffsetY = 0;
  let sitExitGroundLockSeconds = 0;
  let publishedInteractionBounds: InteractionBounds | undefined;
  let publishedRelaxInteractionBounds: InteractionBounds | undefined;
  let viewportOffset = { x: 0, y: 0 };
  let specialStartPromise: Promise<void> = Promise.resolve();
  let specialCompletionPromise: Promise<void> = Promise.resolve();
  let rendererSessionActive = true;
  const specialTransactions = new RendererSpecialWindowTransaction({
    expand: (transactionId: number, overflow: ViewportOverflow) =>
      window.desktopPet.expandSpecialWindow(transactionId, overflow),
    restore: (transactionId: number) => window.desktopPet.restoreSpecialWindow(transactionId),
    recover: (transactionId: number) => window.desktopPet.recoverSpecialWindow(transactionId),
  });
  let waitForDragIdle: () => Promise<void> = async () => undefined;
  let activeSpecialCycle: SpecialWindowCycle | undefined;
  const specialWindowCycles: SpecialWindowCycle[] = [];

  const currentInteractionLocalBounds = (): Rectangle =>
    interactionLocalBoundsByPose[interactionPoseForState(state)];
  const currentInteractionBounds = (): InteractionBounds => transformInteractionBounds(
    currentInteractionLocalBounds(),
    {
      x: pet.position.x,
      y: pet.position.y,
      scaleX: pet.scale.x,
      scaleY: pet.scale.y,
    },
  );
  const currentRelaxInteractionBounds = (): InteractionBounds => {
    const bounds = transformInteractionBounds(interactionLocalBoundsByPose.IDLE, {
      x: pet.position.x,
      y: pet.position.y,
      scaleX: pet.scale.x,
      scaleY: pet.scale.y,
    });
    return {
      ...bounds,
      x: bounds.x - viewportOffset.x,
      y: bounds.y - viewportOffset.y,
    };
  };
  const publishInteractionBounds = (): void => {
    const localBounds = currentInteractionLocalBounds();
    pet.hitArea = localBounds;
    const relaxBounds = currentRelaxInteractionBounds();
    if (!publishedRelaxInteractionBounds
      || Math.abs(publishedRelaxInteractionBounds.x - relaxBounds.x) >= 0.01
      || Math.abs(publishedRelaxInteractionBounds.y - relaxBounds.y) >= 0.01
      || Math.abs(publishedRelaxInteractionBounds.width - relaxBounds.width) >= 0.01
      || Math.abs(publishedRelaxInteractionBounds.height - relaxBounds.height) >= 0.01) {
      publishedRelaxInteractionBounds = relaxBounds;
      window.desktopPet.setRelaxInteractionBounds(relaxBounds);
    }
    const bounds = currentInteractionBounds();
    if (publishedInteractionBounds
      && Math.abs(publishedInteractionBounds.x - bounds.x) < 0.01
      && Math.abs(publishedInteractionBounds.y - bounds.y) < 0.01
      && Math.abs(publishedInteractionBounds.width - bounds.width) < 0.01
      && Math.abs(publishedInteractionBounds.height - bounds.height) < 0.01) return;
    publishedInteractionBounds = bounds;
    window.desktopPet.setInteractionBounds(bounds);
  };

  const applyPlacement = (): void => {
    let track=pet.state.getCurrent(0);
    let specialPose=false;
    while(track){
      if(track.animation.name===catalog.special){specialPose=true;break;}
      track=track.mixingFrom;
    }
    const protectNormal = state !== "SPECIAL" && viewportOffset.x === 0 && viewportOffset.y === 0
      && !!pet.state.getCurrent(0) && !specialPose;
    const liveBounds = protectNormal ? readBounds(pet) : undefined;
    // Empty frames are legitimate when an animation hides all attachments.
    const visiblePose = liveBounds && liveBounds.width > 0 && liveBounds.height > 0;
    if (visiblePose) {
      const fitted = modelViewportFit(stableBounds, [...normalPoseBounds, liveBounds], normalViewportSize, groundInset());
      if (fitted < modelFitScale) {
        poseOffsetY *= fitted / modelFitScale;
        modelFitScale = fitted;
        sitGroundCorrection = calculateSitGroundCorrection(stableBounds, sitBounds, displayUserScale * modelFitScale);
      }
    }
    placeCharacterAtRelaxGround(
      pet,
      stableBounds,
      normalViewportSize.width,
      normalViewportSize.height,
      facing,
      sitGroundCorrection.effectiveScale,
      groundInset(),
      poseOffsetY,
      viewportOffset,
    );
    if (visiblePose) {
      // Keep the reserved ground inset available to moving/mixing poses. Clamping
      // every frame to the full inset makes the ground anchor follow animation sway.
      const offset = containRenderedPose(worldBounds(), app.screen, RENDER_SAFE_PADDING);
      pet.position.x += offset.x;
      pet.position.y += offset.y;
    }
    publishInteractionBounds();
  };
  const applyResolvedPresentation = (
    timestamp: number,
    refreshPlacement = true,
  ): void => {
    const decision = resolvePresentation({
      behavior: state,
      placement,
      velocity: dragVelocity.velocityAt(timestamp),
      moving: presentationMoving,
      facing,
      catalog,
    });
    const animationChanged = pet.state.getCurrent(0)?.animation.name !== decision.animation;
    const facingChanged = facing !== decision.facing;
    if (animationChanged) {
      pet.state.setAnimation(0, decision.animation, true);
      animationRevision++;
    }
    presentationMoving = decision.moving;
    facing = decision.facing;
    if (refreshPlacement && (animationChanged || facingChanged)) {
      updatePoseGroundLock(0);
      app.render();
    }
  };
  const updatePoseGroundLock = (deltaSeconds: number): void => {
    const groundLocked = state === "SIT" || sitExitGroundLockSeconds > 0;
    poseOffsetY = groundLocked
      ? -(readBounds(pet).bottom - sitGroundCorrection.relaxBottom)
        * sitGroundCorrection.effectiveScale
      : 0;
    if (state !== "SIT") {
      sitExitGroundLockSeconds = Math.max(0, sitExitGroundLockSeconds - Math.max(0, deltaSeconds));
    }
    applyPlacement();
  };
  const advancePet = (deltaSeconds: number): void => {
    pet.update(deltaSeconds);
    if (placement === "DRAGGING") {
      applyResolvedPresentation(performance.now(), false);
    }
    updatePoseGroundLock(deltaSeconds);
  };
  new ResizeObserver(applyPlacement).observe(stage);
  applyPlacement();
  pet.state.clearTracks();
  pet.skeleton.setToSetupPose();

  const clearStateTimer = (): void => {
    if (stateTimer === undefined) return;
    window.clearTimeout(stateTimer);
    stateTimer = undefined;
  };

  const inactivityMs = (): number => Math.max(0, performance.now() - lastActivityAt);

  const schedulerContext = (currentTime = performance.now()): SchedulerContext => ({
    currentBehavior: state,
    currentPlacement: placement,
    currentTime,
    behaviorEnteredAt,
    lastActivityAt,
    previousBehavior,
    previousAutonomousBehavior,
    lastMoveAt,
    lastSitAt,
    lastSpecialAt,
    lastWakeAt,
    lastDragEndAt,
    lastInteractionAt,
    capabilities: {
      move: true,
      sit: true,
      sleep: !voicePlaybackActive,
      special: catalog.special !== undefined && specialTransactions.state === "idle",
    },
    dragging: isDragActive(),
    menuOpen,
    sessionRunning: !switchPreparing,
    disturbanceMode,
    scaleTransactionActive: scaleTransactions.snapshot().blocksSpecial,
  });

  const recordAutonomousDecision = (decision: SchedulerDecision, now: number): void => {
    if (decision === "MOVE") autonomousMoveActive = true;
    if (decision === "SIT") lastSitAt = now;
    if (decision === "SPECIAL") lastSpecialAt = now;
    if (decision === "MOVE" || decision === "SIT" || decision === "SPECIAL") {
      previousAutonomousBehavior = decision;
    }
  };

  const scheduleAutomaticBehavior = (): void => {
    clearStateTimer();
    if (!rendererSessionActive) return;
    if (behaviorScheduler) {
      if (switchPreparing || menuOpen || isDragActive() || placement === "DRAGGING") return;
      const nextDecisionAt = behaviorScheduler.nextDecisionAt;
      if (nextDecisionAt === null) return;
      stateTimer = window.setTimeout(
        runAutomaticBehavior,
        Math.max(0, nextDecisionAt - performance.now()),
      );
      return;
    }
    if (switchPreparing) return;
    if (placement === "DRAGGING" && state !== "SIT") return;
    if (state === "IDLE") {
      const ordinaryDelay = randomDuration(behaviorConfig.idleMinMs, behaviorConfig.idleMaxMs);
      const sitAlreadyTakenForCurrentInactivity = lastSitAt !== null && lastSitAt >= lastActivityAt;
      const untilSit = sitAlreadyTakenForCurrentInactivity
        ? Infinity
        : Math.max(0, behaviorConfig.sitAfterMs - inactivityMs());
      stateTimer = window.setTimeout(runAutomaticBehavior, Math.min(ordinaryDelay, untilSit));
      return;
    }
    if (state === "SIT") {
      const untilMinimumDuration = Math.max(
        0,
        behaviorConfig.sitMinimumDurationMs - (performance.now() - behaviorEnteredAt),
      );
      stateTimer = window.setTimeout(runAutomaticBehavior, untilMinimumDuration);
    }
  };

  const beginPlannedAutoMove = async (
    event: PetEvent,
    now: number,
    recordDecision: boolean,
  ): Promise<void> => {
    const preferredDirection: MoveDirection = Math.random() < 0.5 ? -1 : 1;
    const direction = await autonomousMoveRequests.resolve(
      window.desktopPet.requestAutoMove(preferredDirection),
    );
    if (direction === undefined) {
      scheduleAutomaticBehavior();
      return;
    }
    if (!direction) {
      behaviorScheduler?.onEnterBehavior("IDLE");
      scheduleAutomaticBehavior();
      return;
    }
    if (state !== "IDLE"
      || placement !== "STATIONARY"
      || switchPreparing
      || menuOpen
      || isDragActive()
      || disturbanceMode === "DND") {
      scheduleAutomaticBehavior();
      return;
    }
    if (recordDecision) recordAutonomousDecision("MOVE", now);
    dispatch(event, direction);
  };

  const runAutomaticBehavior = (): void => {
    stateTimer = undefined;
    if (behaviorScheduler) {
      if (scaleTransactions.snapshot().blocksSpecial) {
        stateTimer = window.setTimeout(runAutomaticBehavior, 250);
        return;
      }
      const now = performance.now();
      const specialWasPending = behaviorSchedulerV21?.specialPending ?? false;
      const decision = behaviorScheduler.evaluate(schedulerContext(now));
      if (disturbanceDebug
        && !specialWasPending
        && behaviorSchedulerV21?.specialPending) {
        window.desktopPet.recordDisturbanceDebug("[DND] special pending");
      }
      const event = schedulerDecisionToEvent(decision);
      if (decision === "MOVE" && event === "IDLE_TIMEOUT") {
        void beginPlannedAutoMove(event, now, true).catch((error) => {
          recordRuntimeError(error);
          scheduleAutomaticBehavior();
        });
        return;
      }
      recordAutonomousDecision(decision, now);
      if (event) dispatch(event);
      else scheduleAutomaticBehavior();
      return;
    }
    const event = selectAutomaticEvent(
      state,
      inactivityMs(),
      Math.max(0, performance.now() - (lastSpecialAt ?? performance.now())),
      catalog.special !== undefined && specialTransactions.state === "idle",
      Math.random,
      behaviorConfig,
      Math.max(0, performance.now() - behaviorEnteredAt),
      lastSitAt !== null && lastSitAt >= lastActivityAt,
      voicePlaybackActive,
    );
    if (event === "SPECIAL_TRIGGER" && scaleTransactions.snapshot().blocksSpecial) {
      stateTimer = window.setTimeout(runAutomaticBehavior, 250);
      return;
    }
    if (event === "IDLE_TIMEOUT") {
      void beginPlannedAutoMove(event, performance.now(), false).catch((error) => {
        recordRuntimeError(error);
        scheduleAutomaticBehavior();
      });
    } else if (event) dispatch(event);
    else scheduleAutomaticBehavior();
  };

  const desktopAnchor = (contentBounds: InteractionBounds): { x: number; y: number } => ({
    x: contentBounds.x + pet.position.x,
    y: contentBounds.y + pet.position.y,
  });

  const requestSpecialSessionRecovery = async (
    revision: number,
    errors: unknown[],
  ): Promise<void> => {
    try {
      const response = await window.desktopPet.requestSpecialSessionRecovery(
        revision,
        errors.map((error) => error instanceof Error ? error.message : String(error)),
      );
      if (!response.scheduled) {
        recordRuntimeError(new Error(
          `Special Session recovery was already scheduled for transaction ${revision}`,
        ));
      }
    } catch (error) {
      recordRuntimeError(new Error(
        `Special Session recovery request failed for transaction ${revision}: ${String(error)}`,
      ));
    }
  };

  const beginSpecial = async (revision: number): Promise<void> => {
    if (!specialAnimation || !specialLocalBounds) {
      throw new Error("Special state entered without sampled Special bounds");
    }
    applyPlacement();
    const renderBounds = transformInteractionBounds(specialLocalBounds, {
      x: pet.position.x,
      y: pet.position.y,
      scaleX: pet.scale.x,
      scaleY: pet.scale.y,
    });
    const overflow = calculateViewportOverflow(
      renderBounds,
      normalViewportSize,
      SPECIAL_RENDER_PADDING,
    );
    const scaleBefore = pet.scale.y;
    const interactionBoundsBefore = currentInteractionBounds();
    const expansion = await specialTransactions.begin(
      revision,
      overflow,
      () => rendererSessionActive && transitionRevision.isCurrent(revision),
    );
    for (const error of expansion.errors) recordRuntimeError(error);
    if (expansion.status !== "expanded") {
      activeSpecialCycle = undefined;
      if (expansion.status === "recovery-required") {
        recordRuntimeError(new Error(
          `Special window expand rollback failed for transaction ${revision}; recovery required`,
        ));
        transitionRevision.runIfCurrent(revision, () => dispatch("SPECIAL_COMPLETE"));
        await requestSpecialSessionRecovery(revision, expansion.errors);
        return;
      } else if (expansion.status === "blocked") {
        recordRuntimeError(new Error(
          `Special window transaction ${revision} was blocked by an active window transaction`,
        ));
      }
      if (expansion.status !== "disposed") {
        transitionRevision.runIfCurrent(revision, () => dispatch("SPECIAL_COMPLETE"));
      }
      return;
    }
    const expandedSnapshot = expansion.snapshot;
    viewportOffset = { ...expandedSnapshot.offset };
    app.renderer.resize(
      expandedSnapshot.contentBounds.width,
      expandedSnapshot.contentBounds.height,
    );
    applyPlacement();
    app.render();
    activeSpecialCycle = {
      overflow,
      renderBounds,
      expanded: expandedSnapshot.expanded,
      normalContentBounds: expandedSnapshot.normalContentBounds,
      expandedContentBounds: expandedSnapshot.contentBounds,
      restoredContentBounds: expandedSnapshot.normalContentBounds,
      normalWindowBounds: expandedSnapshot.normalWindowBounds,
      expandedWindowBounds: expandedSnapshot.windowBounds,
      restoredWindowBounds: expandedSnapshot.normalWindowBounds,
      expandedLogicalSize: { width: app.screen.width, height: app.screen.height },
      restoredLogicalSize: { ...normalViewportSize },
      expandedPixelSize: { width: canvas.width, height: canvas.height },
      restoredPixelSize: {
        width: Math.round(normalViewportSize.width * devicePixelRatio),
        height: Math.round(normalViewportSize.height * devicePixelRatio),
      },
      normalDesktopAnchor: {
        x: expandedSnapshot.normalContentBounds.x + pet.position.x - viewportOffset.x,
        y: expandedSnapshot.normalContentBounds.y + pet.position.y - viewportOffset.y,
      },
      expandedDesktopAnchor: desktopAnchor(expandedSnapshot.contentBounds),
      restoredDesktopAnchor: {
        x: expandedSnapshot.normalContentBounds.x + pet.position.x - viewportOffset.x,
        y: expandedSnapshot.normalContentBounds.y + pet.position.y - viewportOffset.y,
      },
      scaleBefore,
      scaleDuring: pet.scale.y,
      scaleAfter: scaleBefore,
      interactionBoundsBefore,
      interactionBoundsDuring: currentInteractionBounds(),
      interactionBoundsAfter: interactionBoundsBefore,
    };
    const entry = pet.state.setAnimation(0, specialAnimation.name, false);
    let completionStarted = false;
    entry.listener = {
      complete: () => {
        if (completionStarted) return;
        completionStarted = true;
        specialCompletionPromise = finishSpecial(revision);
        void specialCompletionPromise.catch(recordRuntimeError);
      },
    };
    lastSpecialAt = performance.now();
  };

  const finishSpecial = async (revision: number): Promise<void> => {
    const restoration = await specialTransactions.finish(
      revision,
      async () => {
        await waitForDragIdle();
        return dragRevision;
      },
      (marker) => marker === dragRevision && !isDragActive(),
    );
    for (const error of restoration.errors) recordRuntimeError(error);
    if (restoration.status !== "restored") {
      activeSpecialCycle = undefined;
      if (restoration.status === "recovery-required") {
        recordRuntimeError(new Error(
          `Special window restore failed for transaction ${revision}; recovery required`,
        ));
        transitionRevision.runIfCurrent(revision, () => dispatch("SPECIAL_COMPLETE"));
        await requestSpecialSessionRecovery(revision, restoration.errors);
        return;
      }
      if (restoration.status !== "disposed") {
        transitionRevision.runIfCurrent(revision, () => dispatch("SPECIAL_COMPLETE"));
      }
      return;
    }
    const restoredSnapshot = restoration.snapshot;
    viewportOffset = { x: 0, y: 0 };
    app.renderer.resize(
      restoredSnapshot.contentBounds.width,
      restoredSnapshot.contentBounds.height,
    );
    applyPlacement();
    app.render();
    // Record the restored normal pose, not the final Special pose before transition.
    transitionRevision.runIfCurrent(revision, () => dispatch("SPECIAL_COMPLETE"));
    if (activeSpecialCycle) {
      activeSpecialCycle.restoredContentBounds = restoredSnapshot.contentBounds;
      activeSpecialCycle.restoredWindowBounds = restoredSnapshot.windowBounds;
      activeSpecialCycle.restoredLogicalSize = {
        width: app.screen.width,
        height: app.screen.height,
      };
      activeSpecialCycle.restoredPixelSize = { width: canvas.width, height: canvas.height };
      activeSpecialCycle.restoredDesktopAnchor = desktopAnchor(restoredSnapshot.contentBounds);
      activeSpecialCycle.scaleAfter = pet.scale.y;
      activeSpecialCycle.interactionBoundsAfter = currentInteractionBounds();
      specialWindowCycles.push(activeSpecialCycle);
      activeSpecialCycle = undefined;
    }
  };

  const recordRuntimeError = (error: unknown): void => {
    runtimeErrors.push(error instanceof Error ? error.stack ?? error.message : String(error));
  };

  const enterState = (nextState: PetState, moveDirection?: MoveDirection): void => {
    const previousState = state;
    autonomousMoveRequests.invalidate();
    state = nextState;
    window.desktopPet.voiceEvent?.({ kind: "state", behavior: state, dragging: placement === "DRAGGING", menuOpen });
    if (schedulerMode === "v2.1") {
      const timelineBehavior = state === "IDLE" ? "Relax" : state[0] + state.slice(1).toLowerCase();
      window.desktopPet.recordBehaviorTimeline(`[behavior-timeline] ${formatTimelineTimestamp(
        performance.now() - bootStartedAt,
      )} ${timelineBehavior}`);
    }
    if (previousState === "MOVE" && state !== "MOVE") autonomousMoveActive = false;
    previousBehavior = previousState;
    behaviorEnteredAt = performance.now();
    if (!behaviorScheduler && state === "SIT") lastSitAt = behaviorEnteredAt;
    behaviorScheduler?.onEnterBehavior(state);
    const revision = transitionRevision.advance();
    animationRevision++;
    presentationMoving = state === "MOVE";
    clearStateTimer();
    if (state === "MOVE") facing = moveDirection ?? (Math.random() < 0.5 ? -1 : 1);
    if (placement !== "DRAGGING") {
      placement = state === "MOVE" ? "AUTO_MOVING" : "STATIONARY";
    }
    sitExitGroundLockSeconds = previousState === "SIT" && state !== "SIT"
      ? POSE_MIX_SECONDS
      : 0;
    const animation = animationForState(state, catalog);
    const leavingSpecial=previousState==="SPECIAL"&&state!=="SPECIAL";
    if(leavingSpecial){
      // Special may leave oversized effect attachments on the last applied pose.
      // Apply the normal setup/animation before measuring against the normal window.
      pet.state.clearTracks();
      pet.skeleton.setToSetupPose();
      pet.state.setAnimation(0,animation,animationLoopsForState(state));
      pet.update(0);
    }
    updatePoseGroundLock(0);
    if (state === "MOVE") {
      pet.state.setAnimation(0, animation, true);
      if (placement !== "DRAGGING") window.desktopPet.setMovement(facing);
      stateTimer = window.setTimeout(
        () => transitionRevision.runIfCurrent(revision, () => dispatch("MOVE_FINISHED")),
        randomDuration(behaviorConfig.moveMinMs, behaviorConfig.moveMaxMs),
      );
      return;
    }

    window.desktopPet.setMovement(0);
    if (state === "SPECIAL") {
      specialStartPromise = beginSpecial(revision);
      void specialStartPromise.catch(recordRuntimeError);
      return;
    }

    if (state === "INTERACT") {
      const entry = pet.state.setAnimation(0, animation, false);
      entry.listener = {
        complete: () => transitionRevision.runIfCurrent(
          revision,
          () => dispatch("INTERACT_COMPLETE"),
        ),
      };
      return;
    }

    if(!leavingSpecial)pet.state.setAnimation(0, animation, animationLoopsForState(state));
    if (state === "IDLE" || state === "SIT") scheduleAutomaticBehavior();
  };

  const dispatch = (event: PetEvent, moveDirection?: MoveDirection): boolean => {
    if (event === "SLEEP_TIMEOUT" && voicePlaybackActive) return false;
    if (event === "SPECIAL_TRIGGER"
      && (scaleTransactions.snapshot().blocksSpecial
        || specialTransactions.state !== "idle")) {
      return false;
    }
    const nextState = transitionPetState(state, event);
    if (nextState === state) return false;
    if (event === "MOVE_FINISHED" && autonomousMoveActive) lastMoveAt = performance.now();
    if (event === "INTERACT_COMPLETE") lastInteractionAt = performance.now();
    enterState(nextState, moveDirection);
    return true;
  };

  const applyDisturbanceMode = (mode: DisturbanceMode): void => {
    if (mode !== "NORMAL" && mode !== "DND") return;
    const previousMode = disturbanceMode;
    if (previousMode !== mode) autonomousMoveRequests.invalidate();
    disturbanceMode = mode;
    window.desktopPet.voiceEvent?.({ kind: "state", behavior: state, dragging: placement === "DRAGGING", menuOpen });
    behaviorSchedulerV21?.onDisturbanceModeChanged(mode);
    if (disturbanceDebug
      && previousMode === "DND"
      && mode === "NORMAL"
      && behaviorSchedulerV21?.specialPending) {
      window.desktopPet.recordDisturbanceDebug("[DND] pending special grace started");
    }
    const policy = evaluateDisturbancePolicy({
      mode,
      behavior: state,
      placement,
      specialPending: behaviorSchedulerV21?.specialPending ?? false,
    });
    if (policy.shouldCancelCurrentAutoMove) {
      if (disturbanceDebug) {
        window.desktopPet.recordDisturbanceDebug("[DND] cancel autonomous move");
      }
      clearStateTimer();
      window.desktopPet.setMovement(0);
      dispatch("RELAX_REQUESTED");
      return;
    }
    if (previousMode !== mode && (state === "IDLE" || state === "SIT")) {
      scheduleAutomaticBehavior();
    }
  };

  const applyActivityAreaMode = (mode: ActivityAreaMode): void => {
    if (mode !== "FREE" && mode !== "NEARBY") return;
    autonomousMoveRequests.invalidate();
    const decision = evaluateActivityAreaModeChange(state, placement);
    if (!decision.shouldCancelAutoMove) return;
    clearStateTimer();
    window.desktopPet.setMovement(0);
    dispatch("RELAX_REQUESTED");
  };

  const handleBodyClick = (): void => {
    const decision = resolveClickPolicy({
      behavior: state,
      placement,
      capabilities: { interact: catalog.interact !== undefined },
    });
    if (decision.recordActivity) {
      const now = performance.now();
      lastActivityAt = now;
      behaviorScheduler?.onUserActivity(state);
      if (decision.action === "WAKE_TO_RELAX") lastWakeAt = now;
    }
    if (decision.action !== "IGNORE") window.desktopPet.voiceEvent?.({ kind: "interaction", behavior: decision.action === "WAKE_TO_RELAX" ? "IDLE" : state, dragging: false, menuOpen });

    if (decision.action === "INTERACT") {
      dispatch("INTERACT_REQUESTED");
      return;
    }
    if (decision.action === "WAKE_TO_RELAX") {
      dispatch("RELAX_REQUESTED");
      return;
    }
    if (decision.action === "CANCEL_AUTO_MOVE_AND_INTERACT") {
      clearStateTimer();
      window.desktopPet.setMovement(0);
      dispatch("INTERACT_REQUESTED");
      return;
    }
    if (decision.action === "CANCEL_AUTO_MOVE_TO_RELAX") {
      clearStateTimer();
      window.desktopPet.setMovement(0);
      dispatch("RELAX_REQUESTED");
      return;
    }
    if (state === "IDLE") scheduleAutomaticBehavior();
  };

  const applyVisualUserScale = (visualScale: number): void => {
    displayUserScale = visualScale;
    sitGroundCorrection = calculateSitGroundCorrection(stableBounds, sitBounds, displayUserScale * modelFitScale);
    updatePoseGroundLock(0);
    app.render();
    lastScaleSamples.push(displayUserScale);
  };

  const nextFrame = (): Promise<number> =>
    new Promise((resolve) => window.setTimeout(() => resolve(performance.now()), 16));

  const animateScale = async (): Promise<void> => {
    let previousFrame = performance.now();
    while (true) {
      const target = scaleTarget;
      const distance = target - displayUserScale;
      if (Math.abs(distance) <= 0.00025) {
        if (displayUserScale !== target) applyVisualUserScale(target);
        if (target === scaleTarget) break;
        continue;
      }

      const timestamp = await nextFrame();
      const deltaSeconds = Math.min(0.05, Math.max(0.001, (timestamp - previousFrame) / 1_000));
      previousFrame = timestamp;
      const blend = 1 - Math.exp(-deltaSeconds / 0.045);
      const visualScale = displayUserScale + (scaleTarget - displayUserScale) * blend;
      applyVisualUserScale(
        Math.abs(scaleTarget - visualScale) <= 0.00025
          ? scaleTarget
          : visualScale,
      );
    }
  };

  const synchronizeCommittedScale = async (
    transaction: RendererScaleTransactionLease,
  ): Promise<void> => {
    const synchronized = await window.desktopPet.getUserScale();
    if (!rendererSessionActive || !transaction.isCurrent()) return;
    scaleTarget = synchronized.committedUserScale;
    applyVisualUserScale(scaleTarget);
  };

  const releaseScaleTransaction = async (
    transaction: RendererScaleTransactionLease,
  ): Promise<void> => {
    try {
      await window.desktopPet.completeUserScale(transaction.revision);
    } catch (error) {
      if (rendererSessionActive) recordRuntimeError(error);
    } finally {
      transaction.finish();
      if (rendererSessionActive && (state === "IDLE" || state === "SIT")) {
        scheduleAutomaticBehavior();
      }
    }
  };

  const requestCommittedScale = async (
    nextScale: UserScale,
    transaction: RendererScaleTransactionLease,
  ): Promise<ScaleChangeAccepted | undefined> => {
    let result: ScaleChangeResult;
    try {
      result = await window.desktopPet.setUserScale(nextScale, transaction.revision);
    } catch (error) {
      try {
        await synchronizeCommittedScale(transaction);
      } catch (synchronizationError) {
        recordRuntimeError(synchronizationError);
      }
      throw error;
    }
    if (!rendererSessionActive || !transaction.isCurrent()) return undefined;
    if (!result.accepted) {
      await synchronizeCommittedScale(transaction);
      throw new Error(`userScale change rejected: ${result.reason}`);
    }
    if (result.transactionId !== transaction.revision) {
      throw new Error(
        `stale userScale response ${result.transactionId}; expected ${transaction.revision}`,
      );
    }
    return result;
  };

  const setUserScale = async (requestedScale: number): Promise<UserScaleSnapshot> => {
    if (state === "SPECIAL" || isDragActive()) {
      throw new Error("userScale cannot change while Special or Drag is active");
    }
    const nextUserScale = requireUserScale(requestedScale);
    const transaction = scaleTransactions.begin();
    const interactionBoundsBefore = currentInteractionBounds();
    const animationRevisionBefore = animationRevision;
    try {
      const windowSnapshot = await requestCommittedScale(nextUserScale, transaction);
      if (!windowSnapshot || !transaction.activateTransition()) {
        throw new Error(`stale userScale request ${transaction.revision}`);
      }

      displayUserScale = windowSnapshot.committedUserScale;
      scaleTarget = windowSnapshot.committedUserScale;
      sitGroundCorrection = calculateSitGroundCorrection(
        stableBounds,
        sitBounds,
        displayUserScale * modelFitScale,
      );
      viewportOffset = { x: 0, y: 0 };
      updatePoseGroundLock(0);
      app.render();
      const desktopAnchorAfter = {
        x: windowSnapshot.contentBounds.x + windowSnapshot.contentBounds.width / 2,
        y: windowSnapshot.contentBounds.y
          + windowSnapshot.contentBounds.height
          - groundInset(),
      };
      return {
        previousUserScale: windowSnapshot.previousUserScale,
        userScale: windowSnapshot.committedUserScale,
        effectiveScale: effectiveModelScale(windowSnapshot.committedUserScale),
        displayScale: pet.scale.y,
        state,
        animation: pet.state.getCurrent(0)?.animation.name ?? "",
        animationRevisionBefore,
        animationRevisionAfter: animationRevision,
        normalContentBounds: { ...windowSnapshot.contentBounds },
        logicalSize: { width: app.screen.width, height: app.screen.height },
        pixelSize: { width: canvas.width, height: canvas.height },
        desktopAnchorBefore: { ...windowSnapshot.desktopAnchor },
        desktopAnchorAfter,
        interactionBoundsBefore,
        interactionBoundsAfter: currentInteractionBounds(),
        sitPoseOffsetY: sitGroundCorrection.poseOffsetY,
      };
    } finally {
      await releaseScaleTransaction(transaction);
    }
  };

  const scaleTransitionSnapshot = (): ScaleTransitionSnapshot => ({
    userScale: scaleTarget,
    effectiveScale: effectiveModelScale(scaleTarget),
    displayScale: pet.scale.y,
    state,
    animationRevision,
    animationSamples: [...lastScaleSamples],
    logicalSize: { width: app.screen.width, height: app.screen.height },
  });

  const acquireScaleSelectionTurn = async (): Promise<() => void> => {
    const previous = scaleSelectionQueue;
    let release!: () => void;
    scaleSelectionQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    return release;
  };

  const selectUserScale = async (requestedScale: number): Promise<ScaleTransitionSnapshot> => {
    if (state === "SPECIAL" || isDragActive()) {
      throw new Error("userScale cannot change while Special or Drag is active");
    }
    const nextScale = requireUserScale(requestedScale);
    if (nextScale === scaleTarget && !scaleAnimation) return scaleTransitionSnapshot();
    const transaction = scaleTransactions.begin();
    const releaseSelectionTurn = await acquireScaleSelectionTurn();
    try {
      if (!transaction.isCurrent()) return scaleTransitionSnapshot();
      const result = await requestCommittedScale(nextScale, transaction);
      if (!result || !transaction.activateTransition()) return scaleTransitionSnapshot();
      scaleTarget = result.committedUserScale;
      if (!scaleAnimation) {
        lastScaleSamples = [displayUserScale];
        scaleAnimation = animateScale()
          .finally(() => {
            scaleAnimation = undefined;
          });
        scaleTransition = scaleAnimation;
      }
      await scaleTransition;
      return scaleTransitionSnapshot();
    } finally {
      await releaseScaleTransaction(transaction);
      releaseSelectionTurn();
    }
  };

  const clientPoint = (event: MouseEvent): { x: number; y: number } => ({
    x: event.clientX,
    y: event.clientY,
  });
  const screenPoint = (event: MouseEvent): { x: number; y: number } => ({
    x: event.screenX,
    y: event.screenY,
  });
  const resumeAfterDrag = (reason: string): void => {
    dragRevision++;
    const completedManualDrag = placement === "DRAGGING";
    dragVelocity.reset();
    if (!completedManualDrag) {
      placement = state === "MOVE" ? "AUTO_MOVING" : "STATIONARY";
      if (state === "MOVE") {
        window.desktopPet.setMovement(facing);
        clearStateTimer();
        const revision = transitionRevision.current;
        stateTimer = window.setTimeout(
          () => transitionRevision.runIfCurrent(revision, () => dispatch("MOVE_FINISHED")),
          randomDuration(behaviorConfig.moveMinMs, behaviorConfig.moveMaxMs),
        );
      } else if (state === "IDLE") {
        scheduleAutomaticBehavior();
      }
      return;
    }

    const dragEndedAt = performance.now();
    lastActivityAt = dragEndedAt;
    lastDragEndAt = dragEndedAt;
    const nextBehavior = behaviorAfterManualDrag(state);
    if (behaviorScheduler && nextBehavior === "SIT") behaviorScheduler.onUserActivity("SIT");
    placement = "STATIONARY";
    window.desktopPet.voiceEvent?.({ kind: "interaction", behavior: state, dragging: false, menuOpen });
    if (nextBehavior === "IDLE") {
      enterState("IDLE");
      if (behaviorScheduler) {
        scheduleAutomaticBehavior();
        return;
      }
      clearStateTimer();
      stateTimer = window.setTimeout(runAutomaticBehavior, DRAG_IDLE_COOLDOWN_MS);
      return;
    }
    if (nextBehavior === "SIT" && reason === "drag-end") scheduleAutomaticBehavior();
  };
  const dragLifecycle = new DesktopDragLifecycle({
    prepare: (point, bounds) => window.desktopPet.prepareDrag(point, bounds),
    start: async (point) => {
      const snapshot = await window.desktopPet.startDrag(point);
      dragRevision++;
      placement = "DRAGGING";
      window.desktopPet.voiceEvent?.({ kind: "state", behavior: state, dragging: true, menuOpen });
      presentationMoving = state === "MOVE";
      applyResolvedPresentation(performance.now());
      return snapshot;
    },
    update: async (point) => {
      await window.desktopPet.updateDrag(point);
      applyResolvedPresentation(performance.now());
    },
    end: (point) => window.desktopPet.endDrag(point),
    cancel: () => window.desktopPet.cancelDrag(),
    pauseAutomatic: () => {
      autonomousMoveRequests.invalidate();
      if (state === "IDLE" || state === "MOVE") clearStateTimer();
      if (state === "MOVE") window.desktopPet.setMovement(0);
    },
    resumeAutomatic: resumeAfterDrag,
    click: handleBodyClick,
    reportError: recordRuntimeError,
  });
  isDragActive = () => dragLifecycle.active || dragLifecycle.dragging;
  waitForDragIdle = async () => {
    while (dragLifecycle.active) await nextFrame();
    await dragLifecycle.settled;
  };
  const cancelGesture = (reason: string): void => {
    void dragLifecycle.cancelGesture(reason).catch(recordRuntimeError);
  };
  const handleMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 || switchPreparing
      || !containsInteractionPoint(currentInteractionBounds(), clientPoint(event))) return;
    dragVelocity.begin(screenPoint(event), performance.now());
    dragLifecycle.press(
      clientPoint(event),
      screenPoint(event),
      currentInteractionBounds(),
    );
  };
  const handleMouseMove = (event: MouseEvent): void => {
    window.desktopPet.updatePointer(clientPoint(event));
    if (dragLifecycle.active && event.buttons === 0) {
      cancelGesture("lost-mouseup");
      return;
    }
    if (dragLifecycle.active) dragVelocity.sample(screenPoint(event), performance.now());
    dragLifecycle.move(clientPoint(event), screenPoint(event));
  };
  const handleMouseUp = (event: MouseEvent): void => {
    if (event.button !== 0 || !dragLifecycle.active) return;
    dragVelocity.sample(screenPoint(event), performance.now());
    void dragLifecycle.release(screenPoint(event)).catch(recordRuntimeError);
  };

  window.desktopPet.onMovementEnded(() => dispatch("MOVE_FINISHED"));
  pet.eventMode = "static";
  pet.cursor = "pointer";
  window.addEventListener("mousedown", handleMouseDown);
  window.addEventListener("mousemove", handleMouseMove, { passive: true });
  window.addEventListener("mouseup", handleMouseUp);
  window.addEventListener("mouseleave", () => {
    window.desktopPet.clearPointer();
    cancelGesture("mouseleave");
  });
  window.addEventListener("blur", () => cancelGesture("blur"));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancelGesture("visibilitychange");
  });
  window.addEventListener("pagehide", () => {
    rendererSessionActive = false;
    autonomousMoveRequests.invalidate();
    transitionRevision.advance();
    scaleTransactions.dispose();
    specialTransactions.dispose();
    cancelGesture("teardown");
  });
  window.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    if (isDragActive()) return;
    window.desktopPet.showContextMenu();
  });
  window.desktopPet.onContextMenuVisibilityChanged((open) => {
    menuOpen = open;
    window.desktopPet.voiceEvent?.({ kind: "state", behavior: state, dragging: placement === "DRAGGING", menuOpen });
    if (open) autonomousMoveRequests.invalidate();
    if (!behaviorScheduler) return;
    if (open) {
      if (state === "IDLE" || state === "SIT") clearStateTimer();
      return;
    }
    scheduleAutomaticBehavior();
  });
  window.desktopPet.onDisturbanceModeChanged(applyDisturbanceMode);
  window.desktopPet.onActivityAreaModeChanged(applyActivityAreaMode);
  window.desktopPet.onUserScaleSelected((nextScale) => {
    void selectUserScale(nextScale)
      .then(() => {
        console.log(`[desktop] userScale=${scaleTarget} (${Math.round(scaleTarget * 100)}%)`);
      })
      .catch(recordRuntimeError);
  });
  enterState("IDLE");
  advancePet(0);
  app.render();
  app.ticker.add(() => advancePet(app.ticker.deltaMS / 1000));

  window.spineDesktop = {
    expireInactivityForVerification: (decide = true) => {
      lastActivityAt = performance.now() - behaviorConfig.sleepAfterMs - 1000;
      lastSitAt = lastActivityAt + 1;
      enterState("IDLE");
      clearStateTimer();
      if (decide) runAutomaticBehavior();
      return { state, voicePlaybackActive, inactivityMs: inactivityMs() };
    },
    setVoicePlaybackActive: active => {
      if (typeof active !== "boolean") throw new Error("Invalid voice playback state");
      const wasActive = voicePlaybackActive;
      voicePlaybackActive = active;
      if (wasActive && !active && rendererSessionActive && (state === "IDLE" || state === "SIT")) scheduleAutomaticBehavior();
    },
    getRuntimeHealth: () => {
      const track = pet.state.getCurrent(0);
      return {state,placement,dragging:isDragActive(),voicePlaybackActive,animation:track?.animation.name,trackTime:track?.trackTime,
        duration:track?.animation.duration,specialPending:!!activeSpecialCycle,modelFitScale,
        bounds:rectangleData(worldBounds()),viewport:{width:app.screen.width,height:app.screen.height},runtimeErrors:[...runtimeErrors]};
    },
    setSwitchPreparing: (preparing) => {
      const dragging = dragLifecycle.active || dragLifecycle.dragging;
      if (preparing) {
        if (dragging) return { accepted: false, reason: "drag-active", state, dragging };
        if (state === "SPECIAL") {
          return { accepted: false, reason: "special-active", state, dragging };
        }
        if (state === "INTERACT") {
          return { accepted: false, reason: "interact-active", state, dragging };
        }
        autonomousMoveRequests.invalidate();
        switchPreparing = true;
        clearStateTimer();
        window.desktopPet.setMovement(0);
        return { accepted: true, state, dragging };
      }
      if (switchPreparing) {
        switchPreparing = false;
        if (state === "MOVE") enterState("IDLE");
        else scheduleAutomaticBehavior();
      }
      return { accepted: true, state, dragging };
    },
    setUserScale,
    selectUserScale,
    getScaleSnapshot: scaleTransitionSnapshot,
    waitForScaleTransition: async () => {
      await scaleTransition;
      return scaleTransitionSnapshot();
    },
    verifyUserScale: async () => {
      const sequence: UserScaleSnapshot[] = [];
      for (const scale of [0.75, 1.25, 1] as const) {
        sequence.push(await setUserScale(scale));
      }
      return { sequence, runtimeErrors: [...runtimeErrors] };
    },
    verifyStage3Transactions: async () => {
      if (!specialAnimation || !specialLocalBounds) {
        throw new Error("Stage 3 transaction acceptance requires a Special-capable model");
      }
      const errorsBefore = runtimeErrors.length;
      let specialBlockedWhileScalePending = false;
      if (stage3Fault === "scale-delay") {
        const scale = selectUserScale(1.25);
        specialBlockedWhileScalePending = !dispatch("SPECIAL_TRIGGER") && state === "IDLE";
        await scale;
      } else {
        await setUserScale(1.25);
      }
      const finalScaleBeforeSpecial = scaleTarget;
      const specialDispatched = dispatch("SPECIAL_TRIGGER");
      await specialStartPromise;
      const specialStarted = specialDispatched && state === "SPECIAL";
      const specialScale = specialStarted ? pet.scale.y : null;
      if (specialStarted) {
        advancePet(specialAnimation.duration + 0.01);
        await specialCompletionPromise;
      }
      const completedState = state;
      const transactionState = specialTransactions.state;
      await setUserScale(1);
      return {
        fault: stage3Fault,
        specialBlockedWhileScalePending,
        finalScaleBeforeSpecial,
        specialStarted,
        specialScale,
        completedState,
        transactionState,
        runtimeErrors: runtimeErrors.slice(errorsBefore),
      };
    },
    verifyBehavior: async () => {
      const animationScaleChecks: AnimationScaleCheck[] = [];
      const verifyCurrentAnimationScale = async (): Promise<void> => {
        const enlarged = await setUserScale(1.25);
        animationScaleChecks.push({
          state,
          animation: pet.state.getCurrent(0)?.animation.name ?? "",
          effectiveScale: enlarged.effectiveScale,
          displayScale: enlarged.displayScale,
          animationRevisionPreserved:
            enlarged.animationRevisionBefore === enlarged.animationRevisionAfter,
        });
        await setUserScale(1);
      };
      const beginVerificationDrag = async (): Promise<{ x: number; y: number }> => {
        const bounds = currentInteractionBounds();
        const point = {
          x: bounds.x + bounds.width / 2,
          y: bounds.y + bounds.height / 2,
        };
        const screen = { x: 1_100, y: 800 };
        const timestamp = performance.now();
        dragVelocity.begin(screen, timestamp);
        dragLifecycle.press(point, screen, bounds);
        dragVelocity.sample({ x: screen.x + 20, y: screen.y }, timestamp + 16);
        dragLifecycle.move(
          { x: point.x + 20, y: point.y },
          { x: screen.x + 20, y: screen.y },
        );
        await dragLifecycle.settled;
        return { x: screen.x + 20, y: screen.y };
      };
      const initialState = state;
      const initialScaleY = pet.scale.y;
      const initialInteractionBounds = currentInteractionBounds();
      await verifyCurrentAnimationScale();
      dispatch("IDLE_TIMEOUT", 1);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 1_000));
      const moveState = state;
      const moveAnimation = pet.state.getCurrent(0)?.animation.name ?? "";
      const moveInteractionBounds = currentInteractionBounds();
      await verifyCurrentAnimationScale();
      handleBodyClick();
      const interactFromMoveState = state;
      const autoMovePlacementAfterClick = placement;
      const interactEntry = pet.state.getCurrent(0);
      const interactAnimation = interactEntry?.animation.name ?? "";
      const interactLoop = interactEntry?.loop ?? true;
      advancePet(Math.min(0.25, interactEntry?.animation.duration ?? 0));
      app.render();
      const repeatTrackEntry = pet.state.getCurrent(0);
      const repeatListener = repeatTrackEntry?.listener;
      const repeatTimelineBefore = repeatTrackEntry?.trackTime ?? 0;
      const repeatAnimationRevisionBefore = animationRevision;
      const repeatTransitionRevisionBefore = transitionRevision.current;
      for (let click = 0; click < 4; click++) handleBodyClick();
      const repeatTrackEntryAfter = pet.state.getCurrent(0);
      const repeatClickState = state;
      const repeatClick = {
        state: repeatClickState,
        sameTrackEntry: repeatTrackEntryAfter === repeatTrackEntry,
        sameCompletionListener: repeatTrackEntryAfter?.listener === repeatListener,
        animationRevisionPreserved: animationRevision === repeatAnimationRevisionBefore,
        timelinePreserved: (repeatTrackEntryAfter?.trackTime ?? 0) >= repeatTimelineBefore,
        completionTransitionCount: 0,
      };
      await verifyCurrentAnimationScale();
      const inactivityAfterClickMs = inactivityMs();
      const duration = animations.find((animation) => animation.name === catalog.interact)?.duration ?? 0;
      advancePet(duration + 0.01);
      app.render();
      repeatClick.completionTransitionCount =
        transitionRevision.current - repeatTransitionRevisionBefore;

      enterState("IDLE");
      advancePet(POSE_MIX_SECONDS);
      app.render();
      const relaxBeforeSitBottom = worldBounds().bottom;
      lastActivityAt = performance.now() - behaviorConfig.sitAfterMs;
      dispatch("SIT_TIMEOUT");
      advancePet(0);
      app.render();
      const sitStartBottom = worldBounds().bottom;
      const sitTransitionBottoms = [sitStartBottom];
      for (let step = 0; step < 6; step++) {
        advancePet(POSE_MIX_SECONDS / 6);
        app.render();
        sitTransitionBottoms.push(worldBounds().bottom);
      }
      const sitState = state;
      const sitEntry = pet.state.getCurrent(0);
      const sitAnimation = sitEntry?.animation.name ?? "";
      const sitLoop = sitEntry?.loop ?? true;
      const sitCompletionListenerAttached = sitEntry?.listener != null;
      const sitDecisionAtBeforeLoop = behaviorScheduler?.nextDecisionAt ?? null;
      const sitScaleY = pet.scale.y;
      const sitDuration = animations.find((animation) => animation.name === catalog.sit)?.duration ?? 0;
      advancePet(Math.max(0, sitDuration - POSE_MIX_SECONDS) + 0.01);
      app.render();
      const sitEndBottom = worldBounds().bottom;
      const sitInteractionBounds = currentInteractionBounds();
      const sitLoopedState = state;
      const sitTrackEntryPreserved = pet.state.getCurrent(0) === sitEntry;
      const sitDecisionDeadlinePreserved = (behaviorScheduler?.nextDecisionAt ?? null)
        === sitDecisionAtBeforeLoop;
      await verifyCurrentAnimationScale();
      const sitScheduledExitAt = behaviorScheduler?.nextDecisionAt ?? null;
      const sitScheduledExitDelayMs = sitScheduledExitAt === null
        ? Math.max(0, behaviorConfig.sitMinimumDurationMs - (performance.now() - behaviorEnteredAt))
        : Math.max(0, sitScheduledExitAt - performance.now());
      await new Promise<void>((resolve) => window.setTimeout(resolve, sitScheduledExitDelayMs + 100));
      const sitScheduledExitState = state;
      const sitScheduledExitAnimation = pet.state.getCurrent(0)?.animation.name ?? "";
      enterState("SIT");
      handleBodyClick();
      const sitWakeState = state;
      const sitInactivityAfterClickMs = inactivityMs();
      const sitPostWakeAutomaticEvent = selectAutomaticEvent(
        state,
        inactivityMs(),
        0,
        false,
        () => 1,
        behaviorConfig,
      );
      const relaxTransitionBottoms = [worldBounds().bottom];
      for (let step = 0; step < 6; step++) {
        advancePet(POSE_MIX_SECONDS / 6);
        app.render();
        relaxTransitionBottoms.push(worldBounds().bottom);
      }
      const relaxAfterSitBottom = worldBounds().bottom;

      enterState("SIT");
      dispatch("SLEEP_TIMEOUT");
      advancePet(POSE_MIX_SECONDS);
      app.render();
      const sleepState = state;
      const sleepEntry = pet.state.getCurrent(0);
      const sleepAnimation = sleepEntry?.animation.name ?? "";
      const sleepLoop = sleepEntry?.loop ?? false;
      const sleepInteractionBounds = currentInteractionBounds();
      await verifyCurrentAnimationScale();
      const sleepWakeScaleBefore = pet.scale.y;
      const sleepWakeAnchorBefore = { x: pet.position.x, y: pet.position.y };
      handleBodyClick();
      const sleepWakeState = state;
      const sleepInactivityAfterClickMs = inactivityMs();
      const sleepPostWakeAutomaticEvent = selectAutomaticEvent(
        state,
        inactivityMs(),
        0,
        false,
        () => 1,
        behaviorConfig,
      );
      const sleepWakeScalePreserved = pet.scale.y === sleepWakeScaleBefore;
      const sleepWakeAnchorPreserved = Math.abs(pet.position.x - sleepWakeAnchorBefore.x) <= 0.01
        && Math.abs(pet.position.y - sleepWakeAnchorBefore.y) <= 0.01;

      enterState("INTERACT");
      const interactDragEnd = await beginVerificationDrag();
      const interactStateDuring = state;
      const interactAnimationDuring = pet.state.getCurrent(0)?.animation.name ?? "";
      advancePet(duration + 0.01);
      app.render();
      const interactCompletionState = state;
      const interactCompletionKeptDrag = dragLifecycle.dragging;
      await dragLifecycle.release(interactDragEnd);
      const interactStateAfter = state;

      enterState("SIT");
      const sitDragEnd = await beginVerificationDrag();
      const sitStateDuring = state;
      const sitAnimationDuring = pet.state.getCurrent(0)?.animation.name ?? "";
      await dragLifecycle.release(sitDragEnd);
      const sitStateAfter = state;
      const sitAnimationAfter = pet.state.getCurrent(0)?.animation.name ?? "";

      enterState("SLEEP");
      const sleepDragEnd = await beginVerificationDrag();
      const sleepStateDuring = state;
      const sleepAnimationDuring = pet.state.getCurrent(0)?.animation.name ?? "";
      await dragLifecycle.release(sleepDragEnd);
      const sleepStateAfter = state;
      const sleepAnimationAfter = pet.state.getCurrent(0)?.animation.name ?? "";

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
      let specialState: PetState | null = null;
      let specialUserScale: UserScale | null = null;
      let specialScaleChangeRejected: boolean | null = null;
      let specialAnimation: string | null = null;
      let specialLoop: boolean | null = null;
      let specialDuration: number | null = null;
      let specialProtectedState: PetState | null = null;
      let specialInactivityAfterClickMs: number | null = null;
      let specialDragAllowed: boolean | null = null;
      let specialCompletedState: PetState | null = null;
      let specialInteractionBounds: InteractionBounds | null = null;
      if (specialAvailable && specialSchedulerEvent === "SPECIAL_TRIGGER") {
        await setUserScale(1.25);
        const specialFitBefore=modelFitScale;
        const verifySpecialFit=()=>{
          for(let frame=0;frame<8;frame++)advancePet(POSE_MIX_SECONDS/6);
          if(Math.abs(modelFitScale-specialFitBefore)>1e-6)throw new Error(`Special changed normal model fit: ${specialFitBefore} -> ${modelFitScale}`);
          if(Math.abs(pet.scale.y-effectiveModelScale(scaleTarget))>1e-6)throw new Error("Special changed the committed display scale");
        };
        specialUserScale = scaleTarget;
        dispatch(specialSchedulerEvent);
        await specialStartPromise;
        advancePet(0);
        specialState = state;
        specialInteractionBounds = currentInteractionBounds();
        applyDisturbanceMode("DND");
        if (state !== "SPECIAL") throw new Error("DND interrupted a committed Special");
        applyDisturbanceMode("NORMAL");
        try {
          await setUserScale(0.75);
          specialScaleChangeRejected = false;
        } catch {
          specialScaleChangeRejected = state === "SPECIAL" && scaleTarget === 1.25;
        }
        const specialEntry = pet.state.getCurrent(0);
        specialAnimation = specialEntry?.animation.name ?? null;
        specialLoop = specialEntry?.loop ?? null;
        specialDuration = animations.find((animation) => animation.name === catalog.special)?.duration ?? null;
        dispatch("IDLE_TIMEOUT");
        dispatch("SIT_TIMEOUT");
        dispatch("SLEEP_TIMEOUT");
        handleBodyClick();
        specialProtectedState = state;
        specialInactivityAfterClickMs = inactivityMs();
        const specialBounds = currentInteractionBounds();
        const specialPoint = {
          x: specialBounds.x + specialBounds.width / 2,
          y: specialBounds.y + specialBounds.height / 2,
        };
        const specialScreenPoint = { x: 1_000, y: 1_000 };
        dragLifecycle.press(specialPoint, specialScreenPoint, specialBounds);
        dragLifecycle.move(
          { x: specialPoint.x + 20, y: specialPoint.y },
          { x: specialScreenPoint.x + 20, y: specialScreenPoint.y },
        );
        await dragLifecycle.settled;
        specialDragAllowed = state === "SPECIAL" && dragLifecycle.dragging;
        await dragLifecycle.release({
          x: specialScreenPoint.x + 20,
          y: specialScreenPoint.y,
        });
        specialDragAllowed = specialDragAllowed
          && state === "SPECIAL"
          && !dragLifecycle.active
          && !dragLifecycle.dragging;
        if (specialDuration !== null) {
          advancePet(specialDuration + 0.01);
          await specialCompletionPromise;
        }
        specialCompletedState = state;
        verifySpecialFit();
        for (let cycle = 1; cycle < 10; cycle++) {
          dispatch("SPECIAL_TRIGGER");
          await specialStartPromise;
          advancePet((specialDuration ?? 0) + 0.01);
          await specialCompletionPromise;
          verifySpecialFit();
        }
        await setUserScale(1);
      }
      app.render();
      return {
        initialState,
        moveState,
        moveAnimation,
        interactFromMoveState,
        interactAnimation,
        interactLoop,
        inactivityAfterClickMs,
        autoMovePlacementAfterClick,
        repeatClick,
        sitState,
        sitAnimation,
        sitLoop,
        sitLoopedState,
        sitTrackEntryPreserved,
        sitCompletionListenerAttached,
        sitDecisionDeadlinePreserved,
        sitScheduledExitState,
        sitScheduledExitAnimation,
        relaxBeforeSitBottom,
        sitStartBottom,
        sitEndBottom,
        sitTransitionBottomMin: Math.min(...sitTransitionBottoms),
        sitTransitionBottomMax: Math.max(...sitTransitionBottoms),
        relaxAfterSitBottom,
        relaxTransitionBottomMin: Math.min(...relaxTransitionBottoms),
        relaxTransitionBottomMax: Math.max(...relaxTransitionBottoms),
        initialScaleY,
        sitScaleY,
        sitWakeState,
        sitInactivityAfterClickMs,
        sitPostWakeAutomaticEvent,
        sleepState,
        sleepAnimation,
        sleepLoop,
        sleepWakeState,
        sleepInactivityAfterClickMs,
        sleepPostWakeAutomaticEvent,
        sleepWakeScalePreserved,
        sleepWakeAnchorPreserved,
        committedDrag: {
          interactStateDuring,
          interactAnimationDuring,
          interactCompletionState,
          interactCompletionKeptDrag,
          interactStateAfter,
          sitStateDuring,
          sitAnimationDuring,
          sitStateAfter,
          sitAnimationAfter,
          sleepStateDuring,
          sleepAnimationDuring,
          sleepStateAfter,
          sleepAnimationAfter,
        },
        specialAvailable,
        specialUserScale,
        specialScaleChangeRejected,
        specialSchedulerEvent,
        specialState,
        specialAnimation,
        specialLoop,
        specialDuration,
        specialProtectedState,
        specialInactivityAfterClickMs,
        specialDragAllowed,
        specialCompletedState,
        specialWindowCycles: [...specialWindowCycles],
        completedState: state,
        completedAnimation: pet.state.getCurrent(0)?.animation.name ?? "",
        animationScaleChecks,
        interactionBounds: {
          initial: initialInteractionBounds,
          move: moveInteractionBounds,
          sit: sitInteractionBounds,
          sleep: sleepInteractionBounds,
          special: specialInteractionBounds,
        },
        runtimeErrors: [...runtimeErrors],
      };
    },
    getInteractionSnapshot: () => ({
      state,
      animation: pet.state.getCurrent(0)?.animation.name ?? "",
      loop: pet.state.getCurrent(0)?.loop ?? false,
      bounds: currentInteractionBounds(),
    }),
    startAutoMoveForVerification: (direction) => {
      if (state !== "IDLE") throw new Error(`Expected IDLE, received ${state}`);
      dispatch("IDLE_TIMEOUT", direction);
      return {
        state,
        placement,
        animation: pet.state.getCurrent(0)?.animation.name ?? "",
        loop: pet.state.getCurrent(0)?.loop ?? false,
        bounds: currentInteractionBounds(),
      };
    },
    setDisturbanceModeForVerification: (mode) => {
      applyDisturbanceMode(mode);
      return {
        state,
        placement,
        animation: pet.state.getCurrent(0)?.animation.name ?? "",
        loop: pet.state.getCurrent(0)?.loop ?? false,
        bounds: currentInteractionBounds(),
      };
    },
    clickForVerification: () => {
      handleBodyClick();
      return {
        state,
        placement,
        animation: pet.state.getCurrent(0)?.animation.name ?? "",
        loop: pet.state.getCurrent(0)?.loop ?? false,
        bounds: currentInteractionBounds(),
      };
    },
    completeInteractionForVerification: () => {
      if (state !== "INTERACT") throw new Error(`Expected INTERACT, received ${state}`);
      const duration = animations.find((animation) => animation.name === catalog.interact)?.duration ?? 0;
      advancePet(duration + 0.01);
      app.render();
      return {
        state,
        animation: pet.state.getCurrent(0)?.animation.name ?? "",
        loop: pet.state.getCurrent(0)?.loop ?? false,
        bounds: currentInteractionBounds(),
      };
    },
    verifyPointerDrag: async (request) => {
      enterState("MOVE", 1);
      advancePet(0);
      app.render();
      const stateBefore = state;
      const interactionBoundsBefore = currentInteractionBounds();
      const userScaleBefore = scaleTarget;
      const displayScaleBefore = pet.scale.y;
      const localAnchorBefore = { x: pet.position.x, y: pet.position.y };
      const facingBefore = facing;
      const eventOptions = {
        bubbles: true,
        button: 0,
        buttons: 1,
      };
      window.dispatchEvent(new MouseEvent("mousedown", {
        ...eventOptions,
        clientX: request.startClient.x,
        clientY: request.startClient.y,
        screenX: request.startScreen.x,
        screenY: request.startScreen.y,
      }));
      window.dispatchEvent(new MouseEvent("mousemove", {
        ...eventOptions,
        clientX: request.startClient.x + 6,
        clientY: request.startClient.y,
        screenX: request.thresholdScreen.x,
        screenY: request.thresholdScreen.y,
      }));
      window.dispatchEvent(new MouseEvent("mousemove", {
        ...eventOptions,
        clientX: request.startClient.x + 6,
        clientY: request.startClient.y,
        screenX: request.endScreen.x,
        screenY: request.endScreen.y,
      }));
      window.dispatchEvent(new MouseEvent("mouseup", {
        ...eventOptions,
        buttons: 0,
        clientX: request.startClient.x + 6,
        clientY: request.startClient.y,
        screenX: request.endScreen.x,
        screenY: request.endScreen.y,
      }));
      await dragLifecycle.settled;
      const stateAfter = state;
      const animationAfter = pet.state.getCurrent(0)?.animation.name ?? "";
      const interactionBoundsAfter = currentInteractionBounds();
      await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
      return {
        stateBefore,
        stateAfter,
        stateAfterCooldownProbe: state,
        animationAfter,
        interactionBoundsBefore,
        interactionBoundsAfter,
        userScaleBefore,
        userScaleAfter: scaleTarget,
        displayScaleBefore,
        displayScaleAfter: pet.scale.y,
        localAnchorBefore,
        localAnchorAfter: { x: pet.position.x, y: pet.position.y },
        facingBefore,
        facingAfter: facing,
        runtimeErrors: [...runtimeErrors],
      };
    },
  };

  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const gl = (app.renderer as unknown as { gl: WebGLRenderingContext }).gl;
  const attributes = gl.getContextAttributes();
  if (!attributes?.alpha) throw new Error("WebGL context was created without alpha");
  if (!attributes.premultipliedAlpha) throw new Error("WebGL context was created without premultiplied alpha");
  const renderedBounds = worldBounds();
  const surfaces = [document.documentElement, document.body, stage, canvas];
  const transparentSurfaces = surfaces.every((surface) => getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)");
  if (!transparentSurfaces) throw new Error("HTML/body/stage/canvas contains an opaque background");
  const currentGroundInset = groundInset(scaleTarget);
  if (!renderedModelInsideViewport(renderedBounds, app.screen)) {
    throw new Error(`rendered character exceeds safe bounds: ${JSON.stringify(renderedBounds)}`);
  }

  return {
    characterName: manifest.characterName,
    skin: manifest.skin,
    modelType: manifest.modelType,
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
    relaxLocalBounds: rectangleData(stableBounds),
    renderBounds: rectangleData(renderedBounds),
    windowBounds: { x: 0, y: 0, width: app.screen.width, height: app.screen.height },
    interactionBounds: currentInteractionBounds(),
    productionScale: PRODUCTION_SCALE,
    modelFitScale,
    userScale: scaleTarget,
    effectiveScale: sitGroundCorrection.effectiveScale,
    groundY: app.screen.height - currentGroundInset,
    relaxBottom: sitGroundCorrection.relaxBottom,
    sitBottom: sitGroundCorrection.sitBottom,
    groundDelta: sitGroundCorrection.groundDelta,
    sitPoseOffsetY: sitGroundCorrection.poseOffsetY,
    safePadding: currentGroundInset,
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
    const baseTexture = await createPrtsSpineTexture(await textureResponse.blob(), page);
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

type BoundsReader = (pet: Spine) => Rectangle;
const localBounds: BoundsReader = pet => pet.getLocalBounds();
const visibleLocalBounds: BoundsReader = pet => visibleBounds(pet, true);

// Pixi includes alpha-zero slots in geometry. Exclude them only during measurement.
function visibleBounds(pet: Spine, local: boolean): Rectangle {
  const hidden = pet.slotContainers.filter(slot => slot.renderable && slot.alpha === 0);
  try {
    for (const slot of hidden) slot.renderable = false;
    return local ? pet.getLocalBounds() : pet.getBounds();
  } finally {
    for (const slot of hidden) slot.renderable = true;
  }
}

function sampleAnimationBounds(
  pet: Spine,
  animations: Array<{ name: string; duration: number }>,
  sampleRate = 12,
  readBounds: BoundsReader = localBounds,
): Rectangle {
  let union: Rectangle | undefined;
  for (const animation of animations) {
    pet.state.clearTracks();
    pet.skeleton.setToSetupPose();
    pet.state.setAnimation(0, animation.name, false);
    const steps = Math.max(1, Math.ceil(animation.duration * sampleRate));
    for (let frame = 0; frame <= steps; frame++) {
      const target = Math.min(animation.duration, frame / sampleRate);
      const previous = frame === 0 ? 0 : Math.min(animation.duration, (frame - 1) / sampleRate);
      pet.update(target - previous);
      const bounds = readBounds(pet);
      if (!Number.isFinite(bounds.x + bounds.y + bounds.width + bounds.height)
        || bounds.width <= 0 || bounds.height <= 0) continue;
      if (!union) union = bounds.clone();
      else union.enlarge(bounds);
    }
  }
  if (!union && readBounds !== localBounds) return sampleAnimationBounds(pet, animations, sampleRate);
  if (!union) throw new Error("无法从所有动画计算有效角色边界");
  return union;
}

function sampleAnimationEndBounds(
  pet: Spine,
  animation: { name: string; duration: number },
  readBounds: BoundsReader,
): Rectangle {
  pet.state.clearTracks();
  pet.skeleton.setToSetupPose();
  pet.state.setAnimation(0, animation.name, false);
  // Advance one render frame beyond completion so Spine clamps the non-looping
  // track to its terminal pose instead of landing on the exact track-end edge.
  pet.update(animation.duration + 1 / 60);
  const bounds = readBounds(pet);
  if (bounds.width === 0 || bounds.height === 0) return pet.getLocalBounds().clone();
  if (!Number.isFinite(bounds.x + bounds.y + bounds.width + bounds.height)
    || bounds.width <= 0 || bounds.height <= 0) {
    throw new Error(`无法从 ${animation.name} 终帧计算有效角色边界`);
  }
  return bounds.clone();
}

function measureAnimationBounds(
  skeletonData: SkeletonData,
  animation: { name: string; duration: number },
  sampleRate = 12,
  readBounds: BoundsReader = localBounds,
): Rectangle {
  const probe = new Spine(skeletonData);
  const bounds = sampleAnimationBounds(probe, [animation], sampleRate, readBounds);
  probe.destroy();
  return bounds;
}

function placeCharacterAtRelaxGround(
  pet: Spine,
  bounds: Rectangle,
  width: number,
  height: number,
  facing: MoveDirection,
  effectiveScale: number,
  groundInsetPixels: number,
  poseOffsetY: number,
  viewportOffset: { x: number; y: number },
): void {
  const scaleX = effectiveScale * facing;
  pet.scale.set(scaleX, effectiveScale);
  pet.position.set(
    width / 2 - (bounds.x + bounds.width / 2) * scaleX + viewportOffset.x,
    height
      - groundInsetPixels
      - bounds.bottom * effectiveScale
      + poseOffsetY
      + viewportOffset.y,
  );
}

function requiredAnimation(
  animations: Array<{ name: string; duration: number }>,
  name: string,
): { name: string; duration: number } {
  const animation = animations.find((candidate) => candidate.name === name);
  if (!animation) throw new Error(`Skeleton is missing required animation ${name}`);
  return animation;
}

function rectangleData(rectangle: Rectangle): { x: number; y: number; width: number; height: number } {
  return {
    x: rectangle.x,
    y: rectangle.y,
    width: rectangle.width,
    height: rectangle.height,
  };
}

function formatTimelineTimestamp(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1_000));
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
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
