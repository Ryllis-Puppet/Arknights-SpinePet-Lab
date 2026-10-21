import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { TextureAtlas } from "@pixi-spine/base";
import {
  AnimationState,
  AnimationStateData,
  AtlasAttachmentLoader,
  Skeleton,
  SkeletonBinary,
  SkeletonJson,
  type SkeletonData,
} from "@pixi-spine/runtime-3.8";
import { BaseTexture } from "pixi.js";
import type { CharacterManifest } from "./types.js";

export interface AnimationMetadata {
  name: string;
  duration: number;
  timelines: number;
}

export interface RuntimeDiagnostics {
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

export async function inspectAndExerciseRuntime(
  manifest: CharacterManifest,
  modelDir: string,
  signal?: AbortSignal,
): Promise<RuntimeDiagnostics> {
  signal?.throwIfAborted();
  const atlasText = await readFile(
    join(modelDir, manifest.atlas),
    signal ? { encoding: "utf8", signal } : "utf8",
  );
  signal?.throwIfAborted();
  const atlas = await makeMetadataAtlas(atlasText);
  signal?.throwIfAborted();
  const skeletonBytes = new Uint8Array(await readFile(
    join(modelDir, manifest.skeleton),
    signal ? { signal } : undefined,
  ));
  signal?.throwIfAborted();
  const attachmentLoader = new AtlasAttachmentLoader(atlas);
  const data = skeletonBytes[0] === 0x7b
    ? new SkeletonJson(attachmentLoader).readSkeletonData(new TextDecoder().decode(skeletonBytes))
    : new SkeletonBinary(attachmentLoader).readSkeletonData(skeletonBytes);

  if (data.version !== manifest.spineVersion) {
    throw new Error(`runtime 解析版本不符: manifest=${manifest.spineVersion}, runtime=${data.version}`);
  }
  if (!data.version?.startsWith("3.8.")) {
    throw new Error(`3.8 runtime 拒绝非 3.8 skeleton: ${data.version ?? "unknown"}`);
  }
  if (!data.animations.length) throw new Error("runtime 解析后 animation list 为空");

  exerciseAllAnimations(data, signal);
  const attachments: Record<string, number> = {};
  let weightedMeshes = 0;
  for (const skin of data.skins) {
    signal?.throwIfAborted();
    for (const entry of skin.getAttachments()) {
      const kind = normalizedTypeName(entry.attachment.constructor.name);
      attachments[kind] = (attachments[kind] ?? 0) + 1;
      if (kind === "MeshAttachment" && "bones" in entry.attachment) {
        const bones = (entry.attachment as { bones?: number[] }).bones;
        if (bones?.length) weightedMeshes++;
      }
    }
  }
  const timelines: Record<string, number> = {};
  for (const animation of data.animations) {
    signal?.throwIfAborted();
    for (const timeline of animation.timelines) {
      const kind = normalizedTypeName(timeline.constructor.name);
      timelines[kind] = (timelines[kind] ?? 0) + 1;
    }
  }

  return {
    runtime: "@pixi-spine/runtime-3.8 4.0.6 + PixiJS 7.4.3 WebGL",
    spineVersion: data.version,
    skeleton: manifest.skeleton,
    texturePages: atlas.pages.map((page) => page.name),
    skins: data.skins.map((skin) => skin.name),
    animations: data.animations.map((animation) => ({
      name: animation.name,
      duration: animation.duration,
      timelines: animation.timelines.length,
    })),
    bones: data.bones.length,
    slots: data.slots.length,
    ikConstraints: data.ikConstraints.length,
    transformConstraints: data.transformConstraints.length,
    pathConstraints: data.pathConstraints.length,
    attachments,
    timelines,
    weightedMeshes,
    warnings: [],
  };
}

function exerciseAllAnimations(data: SkeletonData, signal?: AbortSignal): void {
  for (const animation of data.animations) {
    signal?.throwIfAborted();
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, animation.name, false);
    const duration = Math.max(animation.duration, 0);
    const steps = Math.max(1, Math.ceil(duration * 60));
    for (let index = 0; index <= steps; index++) {
      signal?.throwIfAborted();
      const elapsed = Math.min(duration, index / 60);
      const previous = index === 0 ? 0 : Math.min(duration, (index - 1) / 60);
      state.update(elapsed - previous);
      state.apply(skeleton);
      skeleton.updateWorldTransform();
      for (const bone of skeleton.bones) {
        const values = [
          bone.matrix.a,
          bone.matrix.b,
          bone.matrix.c,
          bone.matrix.d,
          bone.worldX,
          bone.worldY,
        ];
        if (values.some((value) => !Number.isFinite(value))) {
          throw new Error(`animation ${animation.name} 在 ${elapsed.toFixed(3)}s 产生非有限骨骼变换`);
        }
      }
    }
  }
}

function makeMetadataAtlas(atlasText: string): Promise<TextureAtlas> {
  return new Promise((resolve, reject) => {
    try {
      new TextureAtlas(
        atlasText,
        (_pageName, done) => {
          const texture = new BaseTexture();
          // Metadata-only parse: keep the dummy texture larger than any atlas
          // region so Pixi can construct region UVs without decoding the PNG.
          texture.setSize(16_384, 16_384);
          done(texture);
        },
        (atlas) => {
          if (atlas) resolve(atlas);
          else reject(new Error("atlas texture metadata could not be loaded"));
        },
      );
    } catch (error) {
      reject(error);
    }
  });
}

function normalizedTypeName(name: string): string {
  return name.startsWith("_") ? name.slice(1) : name;
}
