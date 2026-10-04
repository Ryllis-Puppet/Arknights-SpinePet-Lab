import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  desktopPositionKey,
  loadDesktopPosition,
  restoreDesktopPosition,
  saveDesktopPosition,
} from "../src/main/desktop-position-store.js";

describe("desktop position persistence", () => {
  it("saves and reads the last position for the same pet", async () => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");
    const key = desktopPositionKey("阿米娅(医疗)", "默认", "基建");

    await saveDesktopPosition(file, key, { x: 420, y: 180 });

    expect(await loadDesktopPosition(file, key)).toEqual({ x: 420, y: 180 });
    expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({ version: 1 });
  });

  it("keeps positions isolated by character, skin, and model", async () => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");
    const defaultKey = desktopPositionKey("阿米娅(医疗)", "默认", "基建");
    const skinKey = desktopPositionKey("阿米娅(医疗)", "寰宇独奏", "基建");

    await saveDesktopPosition(file, defaultKey, { x: 420, y: 180 });

    expect(await loadDesktopPosition(file, skinKey)).toBeUndefined();
  });

  it("falls back safely when the stored file is invalid", async () => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");
    await writeFile(file, "not-json", "utf8");

    expect(await loadDesktopPosition(file, "pet")).toBeUndefined();
  });

  it("clamps an out-of-range saved position back into the current workArea", () => {
    expect(restoreDesktopPosition(
      { x: 2_400, y: -300 },
      { width: 600, height: 650 },
      { x: 0, y: 0, width: 1_920, height: 1_040 },
    )).toEqual({ x: 1_320, y: 0 });
  });

  it("uses the normal visible placement for an invalid saved position", () => {
    expect(restoreDesktopPosition(
      { x: Number.NaN, y: 200 },
      { width: 600, height: 650 },
      { x: 100, y: 20, width: 1_200, height: 800 },
    )).toEqual({ x: 400, y: 170 });
  });

  it("restores an edge placement while keeping the character bounds visible", () => {
    const interactionBounds = { x: 230, y: 389, width: 140, height: 237 };
    expect(restoreDesktopPosition(
      { x: 1_550, y: -389 },
      { width: 600, height: 650 },
      { x: 0, y: 0, width: 1_920, height: 1_040 },
      interactionBounds,
    )).toEqual({ x: 1_550, y: -389 });
    expect(restoreDesktopPosition(
      { x: 3_000, y: -900 },
      { width: 600, height: 650 },
      { x: 0, y: 0, width: 1_920, height: 1_040 },
      interactionBounds,
    )).toEqual({ x: 1_550, y: -389 });
  });
});
