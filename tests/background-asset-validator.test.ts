import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { BackgroundAssetValidator } from "../src/main/asset-validation/background-validator.js";

class Transport extends EventEmitter {
  messages: any[] = [];
  killed = false;
  postMessage(message: unknown) { this.messages.push(message); }
  kill() { this.killed = true; return true; }
  reply(value: unknown) { this.emit("message", { id: this.messages.at(-1).id, value }); }
}

describe("background model validation queue", () => {
  it("terminates a child cancelled before its native spawn completes", async () => {
    const child = new Transport();
    const kill = vi.spyOn(child, "kill").mockReturnValueOnce(false);
    const validator = new BackgroundAssetValidator(() => child);
    const pending = validator.inspectPackage("first");
    const failure = expect(pending).rejects.toThrow(/disposed/);
    validator.dispose(); await failure;
    child.emit("spawn");
    expect(kill).toHaveBeenCalledTimes(2);
  });
  it("starts lazily and runs one validation at a time", async () => {
    const child = new Transport(), spawn = vi.fn(() => child);
    const validator = new BackgroundAssetValidator(spawn);
    expect(spawn).not.toHaveBeenCalled();
    const first = validator.inspectPackage("first"), second = validator.inspectPackage("second");
    expect(child.messages.map(m => m.manifestPath)).toEqual(["first"]);
    child.reply({ manifest: {}, errors: [] }); await first;
    expect(child.messages.map(m => m.manifestPath)).toEqual(["first", "second"]);
    child.reply({ manifest: {}, errors: ["bad hash"] });
    await expect(second).resolves.toMatchObject({ errors: ["bad hash"] });
    validator.dispose(); expect(child.killed).toBe(true);
  });

  it("removes cancelled queued work and kills active work without accepting late replies", async () => {
    const children: Transport[] = [];
    const validator = new BackgroundAssetValidator(() => { const c = new Transport(); children.push(c); return c; });
    const active = new AbortController(), queued = new AbortController();
    const first = validator.inspectPackage("first", active.signal);
    const dropped = validator.inspectPackage("dropped", queued.signal);
    const next = validator.inspectPackage("next");
    const failFirst = expect(first).rejects.toMatchObject({ name: "AbortError" });
    const failDropped = expect(dropped).rejects.toMatchObject({ name: "AbortError" });
    queued.abort(); active.abort();
    await failFirst; await failDropped;
    expect(children[0]!.killed).toBe(true);
    children[0]!.reply({ errors: ["stale"] });
    expect(children[1]!.messages[0].manifestPath).toBe("next");
    children[1]!.reply({ errors: [] }); await expect(next).resolves.toEqual({ errors: [] });
    validator.dispose();
  });

  it("rejects crashes and deadlines, recreates on the next request, and disposes all pending tasks", async () => {
    vi.useFakeTimers();
    const children: Transport[] = [];
    const validator = new BackgroundAssetValidator(() => { const c = new Transport(); children.push(c); return c; }, 100);
    try {
      const crashed = validator.inspectPackage("crash");
      const crashFailure = expect(crashed).rejects.toThrow(/exited/);
      children[0]!.emit("exit", 1); await crashFailure;
      const timed = validator.inspectPackage("timeout");
      const timeoutFailure = expect(timed).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(100); await timeoutFailure;
      expect(children[1]!.killed).toBe(true);
      const active = validator.inspectPackage("active"), queued = validator.inspectPackage("queued");
      const a = expect(active).rejects.toThrow(/disposed/), b = expect(queued).rejects.toThrow(/disposed/);
      validator.dispose(); await a; await b;
      expect(children[2]!.killed).toBe(true);
      await expect(validator.inspectPackage("after")).rejects.toThrow(/disposed/);
    } finally { validator.dispose(); vi.useRealTimers(); }
  });
});
