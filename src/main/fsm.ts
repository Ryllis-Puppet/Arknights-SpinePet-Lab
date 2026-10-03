export type PetState = "IDLE" | "MOVE" | "INTERACT" | "SIT" | "SLEEP" | "SPECIAL";

export interface AnimationCatalog {
  idle: string;
  move?: string;
  interact?: string;
  sit?: string;
  sleep?: string;
  special?: string;
}

const CANDIDATES: Record<keyof AnimationCatalog, string[]> = {
  idle: ["Relax", "Idle", "Default", "Stand"],
  move: ["Move", "Walk", "Run"],
  interact: ["Interact", "Touch", "Special"],
  sit: ["Sit", "SitDown"],
  sleep: ["Sleep", "Dormant"],
  special: ["Special", "SpecialIdle"],
};

export function mapAnimations(names: string[]): AnimationCatalog {
  const lookup = new Map(names.map((name) => [name.toLowerCase(), name]));
  const find = (key: keyof AnimationCatalog) =>
    CANDIDATES[key].map((name) => lookup.get(name.toLowerCase())).find(Boolean);
  const move = find("move");
  const interact = find("interact");
  const sit = find("sit");
  const sleep = find("sleep");
  const special = find("special");
  return {
    idle: find("idle") ?? names[0] ?? "",
    ...(move ? { move } : {}),
    ...(interact ? { interact } : {}),
    ...(sit ? { sit } : {}),
    ...(sleep ? { sleep } : {}),
    ...(special ? { special } : {}),
  };
}

export function animationForState(state: PetState, catalog: AnimationCatalog): string {
  const key = state.toLowerCase() as keyof AnimationCatalog;
  return catalog[key] ?? catalog.idle;
}

