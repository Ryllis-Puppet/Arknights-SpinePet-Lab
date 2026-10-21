import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  desktopPositionKey,
  legacyDesktopPositionKey,
  loadActivityAreaMode,
  loadDesktopHomeAnchor,
  loadDesktopPosition,
  restoreDesktopPosition,
  saveActivityAreaMode,
  saveDesktopPlacement,
  saveDesktopPosition,
} from "../src/main/desktop-position-store.js";
import type { ModelIdentity } from "../src/main/types.js";

const amiyaDefault: ModelIdentity = {
  characterId: "char_1037_amiya3",
  skinId: "默认",
  modelId: "默认/基建",
};

const amiyaDisplay = {
  characterName: "阿米娅(医疗)",
  skinName: "默认",
  modelName: "基建",
};

describe("desktop position persistence", () => {
  it("defaults activity area to FREE and restores the saved global preference", async () => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");

    expect(await loadActivityAreaMode(file)).toBe("FREE");
    await saveDesktopPosition(file, amiyaDefault, { x: 420, y: 180 });
    await saveActivityAreaMode(file, "NEARBY");

    expect(await loadActivityAreaMode(file)).toBe("NEARBY");
    expect(await loadDesktopPosition(file, amiyaDefault)).toEqual({ x: 420, y: 180 });
    expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({ version: 2 });
  });

  it("stores Home Anchors independently by stable ModelIdentity", async () => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");
    const other = { ...amiyaDefault, skinId: "寰宇独奏", modelId: "寰宇独奏/基建" };

    await saveDesktopPlacement(file, amiyaDefault, {
      position: { x: 420, y: 180 },
      homeAnchor: { x: 720, y: 687.5 },
    });

    expect(await loadDesktopHomeAnchor(file, amiyaDefault)).toEqual({ x: 720, y: 687.5 });
    expect(await loadDesktopHomeAnchor(file, other)).toBeUndefined();
    expect(await loadDesktopPosition(file, amiyaDefault)).toEqual({ x: 420, y: 180 });
  });

  it("serializes concurrent preference and placement saves without losing either", async () => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");

    await Promise.all([
      saveActivityAreaMode(file, "NEARBY"),
      saveDesktopPlacement(file, amiyaDefault, {
        position: { x: 420, y: 180 },
        homeAnchor: { x: 720, y: 687.5 },
      }),
    ]);

    expect(await loadActivityAreaMode(file)).toBe("NEARBY");
    expect(await loadDesktopHomeAnchor(file, amiyaDefault)).toEqual({ x: 720, y: 687.5 });
  });

  it("writes schema v2 and reads by stable model identity", async () => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");

    await saveDesktopPosition(file, amiyaDefault, { x: 420, y: 180 });

    expect(await loadDesktopPosition(file, amiyaDefault, amiyaDisplay))
      .toEqual({ x: 420, y: 180 });
    expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({ version: 2 });
  });

  it.each([
    [{ ...amiyaDefault, characterId: "char_other" }, "characterId"],
    [{ ...amiyaDefault, skinId: "skin_other" }, "skinId"],
    [{ ...amiyaDefault, modelId: "model_other" }, "modelId"],
  ] as const)("keeps positions isolated when %s changes", async (otherIdentity) => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");

    await saveDesktopPosition(file, amiyaDefault, { x: 420, y: 180 });

    expect(await loadDesktopPosition(file, otherIdentity, amiyaDisplay)).toBeUndefined();
  });

  it("does not collide when display names match but internal IDs differ", () => {
    expect(desktopPositionKey(amiyaDefault)).not.toBe(desktopPositionKey({
      ...amiyaDefault,
      characterId: "char_same_display_name",
    }));
  });

  it("migrates a valid schema v1 display-name key and preserves the legacy entry", async () => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");
    const legacyKey = legacyDesktopPositionKey(
      amiyaDisplay.characterName,
      amiyaDisplay.skinName,
      amiyaDisplay.modelName,
    );
    await writeFile(file, `${JSON.stringify({
      version: 1,
      positions: { [legacyKey]: { x: 420, y: 180 } },
    })}\n`, "utf8");

    expect(await loadDesktopPosition(file, amiyaDefault, amiyaDisplay))
      .toEqual({ x: 420, y: 180 });
    const migrated = JSON.parse(await readFile(file, "utf8")) as {
      version: number;
      positions: Record<string, unknown>;
      legacyPositions: Record<string, unknown>;
    };
    expect(migrated.version).toBe(2);
    expect(migrated.positions[desktopPositionKey(amiyaDefault)]).toEqual({ x: 420, y: 180 });
    expect(migrated.legacyPositions[legacyKey]).toEqual({ x: 420, y: 180 });

    migrated.legacyPositions[legacyKey] = { x: 999, y: 999 };
    await writeFile(file, `${JSON.stringify(migrated)}\n`, "utf8");
    expect(await loadDesktopPosition(file, amiyaDefault, amiyaDisplay))
      .toEqual({ x: 420, y: 180 });
  });

  it("falls back safely when a schema v1 key is damaged", async () => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");
    const legacyKey = legacyDesktopPositionKey(
      amiyaDisplay.characterName,
      amiyaDisplay.skinName,
      amiyaDisplay.modelName,
    );
    await writeFile(file, `${JSON.stringify({
      version: 1,
      positions: { [legacyKey]: { x: "broken", y: 180 } },
    })}\n`, "utf8");

    expect(await loadDesktopPosition(file, amiyaDefault, amiyaDisplay)).toBeUndefined();
  });

  it("falls back safely when the stored file is invalid", async () => {
    const directory = await mkdtemp(join(tmpdir(), "spinepet-position-"));
    const file = join(directory, "desktop-positions.json");
    await writeFile(file, "not-json", "utf8");

    expect(await loadDesktopPosition(file, amiyaDefault, amiyaDisplay)).toBeUndefined();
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
