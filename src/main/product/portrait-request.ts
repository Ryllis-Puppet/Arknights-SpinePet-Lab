import { setTimeout as delay } from "node:timers/promises";

/** Retry transient PRTS failures, with a fresh deadline for each attempt. */
export async function portraitRequest<T>(operation: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const deadline = AbortSignal.timeout(12_000);
    try { return await operation(signal ? AbortSignal.any([signal, deadline]) : deadline); }
    catch (error) {
      signal?.throwIfAborted();
      const e = error as { name?: string; message?: string; code?: string; cause?: { code?: string } };
      const transient = e?.name === "TimeoutError" || /fetch failed|terminated|HTTP (408|429|5\d\d)/i.test(e?.message ?? "")
        || /^(ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET)$/.test(e?.cause?.code ?? e?.code ?? "");
      if (attempt >= 2 || !transient) throw error;
      await delay(attempt === 0 ? 300 : 900, undefined, { signal });
    }
  }
}
