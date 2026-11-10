import { describe, expect, it } from "vitest";
import { parseCliOptions, parseStartupOptions } from "../src/main/cli.js";

describe("application startup", () => {
  it("opens the product in packaged builds regardless of shell arguments", () => {
    expect(parseStartupOptions([], true).command).toBe("product");
    expect(parseStartupOptions(["--remote-debugging-port=9222"], true).command).toBe("product");
  });

  it("preserves development CLI commands and defaults", () => {
    expect(parseStartupOptions([], false).command).toBe("desktop");
    expect(parseStartupOptions(["fetch", "塑心"], false)).toMatchObject({ command: "fetch", characterName: "塑心" });
  });
});

describe("skin/model CLI selection", () => {
  it("selects a skin and model without changing the command shape", () => {
    expect(parseCliOptions([
      "desktop",
      "阿米娅(医疗)",
      "--skin",
      "寰宇独奏",
      "--model",
      "基建",
    ])).toEqual({
      command: "desktop",
      characterName: "阿米娅(医疗)",
      skin: "寰宇独奏",
      modelType: "基建",
    });
  });

  it("leaves model type unspecified so discovery can prefer base/build", () => {
    expect(parseCliOptions(["fetch", "塑心", "--skin", "无我唯识"])).toEqual({
      command: "fetch",
      characterName: "塑心",
      skin: "无我唯识",
    });
  });

  it("parses a generic switch acceptance sequence", () => {
    expect(parseCliOptions([
      "verify-switch",
      "initial",
      "--sequence",
      "second/skin-a|third/skin-b",
    ])).toMatchObject({
      switchSequence: "second/skin-a|third/skin-b",
    });
  });

  it("parses the isolated Stage 3 acceptance fault without changing production defaults", () => {
    expect(parseCliOptions([
      "verify-desktop",
      "阿米娅(医疗)",
      "--stage3-fault",
      "restore-before",
    ])).toMatchObject({
      command: "verify-desktop",
      stage3Fault: "restore-before",
    });
    expect(parseCliOptions(["desktop", "阿米娅(医疗)"]).stage3Fault).toBeUndefined();
  });
});
