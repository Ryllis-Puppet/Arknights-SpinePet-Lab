import type {
  AnimationCapabilities,
  AnimationDescriptor,
  BehaviorCapability,
} from "./types.js";

const CAPABILITY_CANDIDATES: Record<BehaviorCapability, readonly string[]> = {
  relax: ["Relax", "Idle", "Stand"],
  move: ["Move", "Walk", "Run"],
  interact: ["Interact", "Touch"],
  sit: ["Sit"],
  sleep: ["Sleep"],
  special: ["Special"],
};

export function unknownAnimationCapabilities(): AnimationCapabilities {
  return mapCapabilityStatus("unknown");
}

export function detectAnimationCapabilities(
  animations: readonly Pick<AnimationDescriptor, "name">[] | readonly string[],
): AnimationCapabilities {
  const names = animations.map((animation) =>
    typeof animation === "string" ? animation : animation.name,
  );
  const lookup = new Map(names.map((name) => [name.toLowerCase(), name]));
  return Object.fromEntries(
    Object.entries(CAPABILITY_CANDIDATES).map(([capability, candidates]) => {
      const animation = candidates
        .map((candidate) => lookup.get(candidate.toLowerCase()))
        .find((candidate) => candidate !== undefined) ?? null;
      return [
        capability,
        animation
          ? { status: "available" as const, animation }
          : { status: "unavailable" as const, animation: null },
      ];
    }),
  ) as AnimationCapabilities;
}

function mapCapabilityStatus(status: "unknown" | "unavailable"): AnimationCapabilities {
  return Object.fromEntries(
    Object.keys(CAPABILITY_CANDIDATES).map((capability) => [
      capability,
      { status, animation: null },
    ]),
  ) as AnimationCapabilities;
}
