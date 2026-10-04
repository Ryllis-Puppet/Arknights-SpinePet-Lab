import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Rectangle } from "electron";
import { clampContentPosition } from "./desktop-drag.js";
import { initialDesktopPosition } from "./desktop-window.js";
import type { Point } from "./desktop-interaction.js";

interface DesktopPositionConfig {
  version: 1;
  positions: Record<string, Point>;
}

export function desktopPositionKey(character: string, skin: string, model: string): string {
  return JSON.stringify([character, skin, model]);
}

export async function loadDesktopPosition(file: string, key: string): Promise<Point | undefined> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as Partial<DesktopPositionConfig>;
    const position = parsed.version === 1 && parsed.positions && parsed.positions[key];
    return isPosition(position) ? { ...position } : undefined;
  } catch {
    return undefined;
  }
}

export async function saveDesktopPosition(file: string, key: string, position: Point): Promise<void> {
  if (!isPosition(position)) throw new Error("Desktop position must contain finite x/y coordinates");
  const existing = await readConfig(file);
  const config: DesktopPositionConfig = {
    version: 1,
    positions: { ...existing.positions, [key]: { ...position } },
  };
  await mkdir(dirname(file), { recursive: true });
  const temporaryFile = `${file}.tmp`;
  await writeFile(temporaryFile, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  await rename(temporaryFile, file);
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

async function readConfig(file: string): Promise<DesktopPositionConfig> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as Partial<DesktopPositionConfig>;
    if (parsed.version === 1 && parsed.positions && typeof parsed.positions === "object") {
      return { version: 1, positions: parsed.positions };
    }
  } catch {
    // Missing or invalid local settings are replaced on the next successful drag.
  }
  return { version: 1, positions: {} };
}

function isPosition(value: unknown): value is Point {
  if (!value || typeof value !== "object") return false;
  const point = value as Partial<Point>;
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}
