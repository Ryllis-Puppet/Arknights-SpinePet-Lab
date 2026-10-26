import { describe, expect, it, vi } from "vitest";
import { claimProductSingleInstance } from "../src/main/product/product-single-instance.js";

describe("product single-instance lock", () => {
  it("continues only for the lock owner", () => {
    const quit = vi.fn();
    expect(claimProductSingleInstance({ requestSingleInstanceLock: () => true, quit })).toBe(true);
    expect(quit).not.toHaveBeenCalled();
  });

  it("quits a repeated product launch before creating an application", () => {
    const quit = vi.fn();
    expect(claimProductSingleInstance({ requestSingleInstanceLock: () => false, quit })).toBe(false);
    expect(quit).toHaveBeenCalledOnce();
  });
});
