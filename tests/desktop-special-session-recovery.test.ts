import { describe, expect, it, vi } from "vitest";
import { recoverSpecialSession } from "../src/main/desktop-special-session-recovery.js";

describe("Special Session terminal recovery", () => {
  it.each(["switched", "activation-failed", "rollback-failed"] as const)(
    "treats %s as a handled rebuild terminal state",
    async (terminal) => {
      const result = terminal === "switched"
        ? { switched: true as const }
        : { switched: false as const, reason: terminal, error: new Error(terminal) };
      const report = vi.fn(async () => undefined);
      const controlledFailure = vi.fn(async () => undefined);

      await recoverSpecialSession({
        rebuild: async () => result,
        report,
        controlledFailure,
      });

      expect(report).toHaveBeenCalledWith(result);
      expect(controlledFailure).not.toHaveBeenCalled();
    },
  );

  it("uses the controlled failure exit when rebuild cannot begin", async () => {
    const result = { switched: false as const, reason: "prepare-failed" as const, error: new Error("offline") };
    const report = vi.fn(async () => undefined);
    const controlledFailure = vi.fn(async () => undefined);

    await recoverSpecialSession({
      rebuild: async () => result,
      report,
      controlledFailure,
    });

    expect(report).not.toHaveBeenCalled();
    expect(controlledFailure).toHaveBeenCalledWith(result);
  });

  it("uses the controlled failure exit when rebuild throws", async () => {
    const failure = new Error("unexpected rebuild failure");
    const controlledFailure = vi.fn(async () => undefined);

    await recoverSpecialSession({
      rebuild: async () => { throw failure; },
      report: async () => undefined,
      controlledFailure,
    });

    expect(controlledFailure).toHaveBeenCalledWith(failure);
  });
});
