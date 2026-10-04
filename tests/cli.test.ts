import { describe, expect, it } from "vitest";
import { parseCliOptions } from "../src/main/cli.js";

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
});
