import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Rectangle } from "electron";
import { clampContentPosition } from "./desktop-drag.js";
import { initialDesktopPosition } from "./desktop-window.js";
import type { Point } from "./desktop-interaction.js";
import type { ModelDisplayIdentity, ModelIdentity } from "./types.js";

interface DesktopPositionConfigV1 {
  version: 1;
  positions: Record<string, Point>;
}

interface DesktopPositionConfigV2 {
  version: 2;
  positions: Record<string, Point>;
  legacyPositions: Record<string, Point>;
}

export function desktopPositionKey(identity: ModelIdentity): string {
  return JSON.stringify([identity.characterId, identity.skinId, identity.modelId]);
}

export function legacyDesktopPositionKey(character: string, skin: string, model: string): string {
  return JSON.stringify([character, skin, model]);
}

export async function loadDesktopPosition(
  file: string,
  identity: ModelIdentity,
  legacyIdentity?: ModelDisplayIdentity,
): Promise<Point | undefined> {
  const config = await readConfig(file);
  const key = desktopPositionKey(identity);
  const position = config.positions[key];
  if (isPosition(position)) return { ...position };

  if (legacyIdentity) {
    const legacyKey = legacyDesktopPositionKey(
      legacyIdentity.characterName,
      legacyIdentity.skinName,
      legacyIdentity.modelName,
    );
    const legacyPosition = config.legacyPositions[legacyKey];
    if (isPosition(legacyPosition)) {
      const migrated = { ...legacyPosition };
      await writeConfig(file, {
        ...config,
        positions: { ...config.positions, [key]: migrated },
      });
      return migrated;
    }
  }
  return undefined;
}

export async function saveDesktopPosition(
  file: string,
  identity: ModelIdentity,
  position: Point,
): Promise<void> {
  if (!isPosition(position)) throw new Error("Desktop position must contain finite x/y coordinates");
  const existing = await readConfig(file);
  await writeConfig(file, {
    ...existing,
    positions: {
      ...existing.positions,
      [desktopPositionKey(identity)]: { ...position },
    },
  });
}

export function restoreDesktopPosition(
  saved: Point | undefined,
  windowSize: { width: number; height: number },
  workArea: Rectangle,
  visibleBounds?: Rectangle,
): Point {
  return isPosition(saved)
    ? clampContentPosition(saved, windowSize, workArea, visibleBounds)
    : initialDesktopPosition(windowSize, workArea);
}

async function readConfig(file: string): Promise<DesktopPositionConfigV2> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as
      | Partial<DesktopPositionConfigV1>
      | Partial<DesktopPositionConfigV2>;
    if (parsed.version === 2 && isPositionMap(parsed.positions)) {
      return {
        version: 2,
        positions: parsed.positions,
        legacyPositions: isPositionMap(parsed.legacyPositions) ? parsed.legacyPositions : {},
      };
    }
    if (parsed.version === 1 && isPositionMap(parsed.positions)) {
      return { version: 2, positions: {}, legacyPositions: parsed.positions };
    }
  } catch {
    // Missing or invalid local settings are replaced on the next successful drag.
  }
  return { version: 2, positions: {}, legacyPositions: {} };
}

async function writeConfig(file: string, config: DesktopPositionConfigV2): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temporaryFile = `${file}.tmp`;
  await writeFile(temporaryFile, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  await rename(temporaryFile, file);
}

function isPositionMap(value: unknown): value is Record<string, Point> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPosition(value: unknown): value is Point {
  if (!value || typeof value !== "object") return false;
  const point = value as Partial<Point>;
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}
