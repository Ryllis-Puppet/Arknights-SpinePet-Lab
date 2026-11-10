import { expect, it } from "vitest";
import { waitForShared } from "../src/main/abortable.js";

it("observes a shared failure even when its caller was already cancelled", async () => {
  const controller = new AbortController(); controller.abort();
  await expect(waitForShared(Promise.reject(new Error("shared failure")), controller.signal))
    .rejects.toMatchObject({ name: "AbortError" });
  await new Promise(resolve => setTimeout(resolve, 0));
});
