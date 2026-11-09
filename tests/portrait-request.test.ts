import { expect, it, vi } from "vitest";
import { portraitRequest } from "../src/main/product/portrait-request.js";
import { managementErrorMessage, managementRejectionMessage, managementSessionErrorMessage } from "../src/renderer/management-errors.js";
it("recovers transient image connection failures with bounded retries", async () => {
  const operation=vi.fn().mockRejectedValueOnce(new TypeError('fetch failed')).mockRejectedValueOnce(new Error('GET image: HTTP 503')).mockResolvedValue('image');
  expect(await portraitRequest(operation)).toBe('image');
  expect(operation).toHaveBeenCalledTimes(3);
});
it("stops after three failed attempts and allows a later explicit retry", async () => {
  const operation=vi.fn(async()=>{throw new TypeError('fetch failed');});
  await expect(portraitRequest(operation)).rejects.toThrow('fetch failed');
  expect(operation).toHaveBeenCalledTimes(3);
  operation.mockImplementationOnce(async()=> 'image');
  expect(await portraitRequest(operation)).toBe('image');
});
it("does not retry a permanent error or a cancelled installation", async () => {
  const permanent=vi.fn(async()=>{throw new Error('GET image: HTTP 404');});
  await expect(portraitRequest(permanent)).rejects.toThrow('404');expect(permanent).toHaveBeenCalledTimes(1);
  const controller=new AbortController();
  const cancelled=vi.fn(async()=>{controller.abort();throw new TypeError('fetch failed');});
  await expect(portraitRequest(cancelled,controller.signal)).rejects.toMatchObject({name:'AbortError'});
  expect(cancelled).toHaveBeenCalledTimes(1);
});
it("shows actionable copy instead of IPC, DNS and filesystem internals", () => {
  expect(managementErrorMessage(new Error("Error invoking remote method 'product:portrait': TypeError: fetch failed"))).toBe('立绘暂时无法下载，请检查网络后重试。');
  expect(managementErrorMessage(new Error('C:/private/path EPERM'))).toBe('操作未完成，请重试。');
  for(const reason of ['activation-failed','prepare-failed','rollback-failed','busy','exiting']) {
    expect(managementRejectionMessage(reason)).not.toContain(reason);
  }
  expect(managementSessionErrorMessage('SWITCH_FAILED')).toContain('已恢复原干员');
  expect(managementSessionErrorMessage('ACTIVATION_FAILED')).not.toContain('已恢复');
});
