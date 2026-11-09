import { describe, expect, it } from "vitest";
import { ProductStateStore } from "../src/main/product/product-state.js";
import type { InstalledCatalogEntrySummary } from "../src/main/product/installed-catalog.js";
import { activationBusy, operatorMetadata, projectOperators, sameIdentity, detailRenderKey, installTaskSearch, registerOperatorName, registerOperatorCode } from "../src/renderer/management-model.js";

function entry(characterId: string, skinId: string, valid = true): InstalledCatalogEntrySummary {
  return { id: `${characterId}/${skinId}`, identity: { characterId, skinId, modelId: `${skinId}/基建` }, characterName: characterId, skinName: skinId, modelType: "基建", validity: valid ? "VALID" : "INVALID", launchable: valid, errors: valid ? [] : ["校验失败"] };
}
describe("management production projection", () => {
  it("starts a newly selected role with its default model before named outfits", () => {
    const store = new ProductStateStore("legacy");
    const snapshot = store.update(s => ({...s,catalog:{status:"READY",scanErrors:[],entries:[entry("A","时装"),entry("A","默认")]}}));
    expect(projectOperators(snapshot)[0]?.preferred.skinName).toBe("默认");
  });
  it("updates real operator names independently instead of reusing a generic label",()=>{
    registerOperatorName("阿米娅","Amiya");registerOperatorName("维什戴尔","Wiš'adel");
    expect(operatorMetadata("阿米娅").english).toBe("AMIYA");
    registerOperatorCode("凛御银灰","KJ01");registerOperatorCode("维什戴尔","B00W");
    expect(operatorMetadata("凛御银灰").code).toBe("KJ01");
    expect(operatorMetadata("维什戴尔").code).toBe("B00W");
    expect(operatorMetadata("维什戴尔").english).toBe("WIŠ'ADEL");
    expect(operatorMetadata("阿米娅").english).toBe("AMIYA");
  });
  it("does not invalidate the outfit menu for unrelated background download progress", () => {
    const store = new ProductStateStore("legacy");
    const before = store.snapshot();
    const next = store.update(s => ({ ...s, characterInstall: { ...s.characterInstall, bytesReceived: 400 } }));
    expect(detailRenderKey(next)).toBe(detailRenderKey(before));
    const changed = store.update(s => ({ ...s, session: { ...s.session, phase: "ACTIVATING" } }));
    expect(detailRenderKey(changed)).not.toBe(detailRenderKey(before));
  });
  it("keeps a failed task and retry bound to A after the user searches B", () => {
    const store = new ProductStateStore("legacy");
    const snapshot = store.update(s => ({ ...s,
      search: { ...s.search, phase: "SUCCEEDED", searchId: "B", query: "B", result: { characterId: "B", characterName: "B", skins: [] } },
      characterInstall: { ...s.characterInstall, phase: "FAILED", characterId: "A", characterName: "A", searchId: "A-search", items: [{ identity: entry("A", "默认").identity!, skinName: "默认", status: "FAILED", error: "连接失败" }] },
    }));
    const task = installTaskSearch(snapshot);
    expect(task.searchId).toBe("A-search");
    expect(task.result?.characterName).toBe("A");
    expect(task.result?.skins[0]?.models[0]?.identity.characterId).toBe("A");
    expect(snapshot.search.query).toBe("B");
  });
  it("derives one operator per catalog identity and chooses a valid outfit without exposing battle models", () => {
    const store = new ProductStateStore("legacy");
    const snapshot = store.update(s => ({ ...s, catalog: { status: "READY", scanErrors: [], entries: [entry("未知干员", "损坏", false), entry("未知干员", "默认"), { ...entry("战斗", "默认"), modelType: "正面" }] } }));
    const groups = projectOperators(snapshot);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.preferred.skinName).toBe("默认");
    expect(groups[0]?.english).toBe("");
    expect(groups[0]?.portrait).toBe(false);
  });
  it("keeps the actual active outfit selected during a switch or rollback", () => {
    const store = new ProductStateStore("legacy"), first = entry("缪尔赛思", "默认"), second = entry("缪尔赛思", "新枝");
    const snapshot = store.update(s => ({ ...s, app: { ...s.app, phase: "READY" }, catalog: { status: "READY", scanErrors: [], entries: [first, second] }, session: { phase: "ROLLING_BACK", active: { identity: second.identity!, characterName: second.characterName, skinName: second.skinName, modelType: "基建" }, target: first.identity, error: null } }));
    expect(projectOperators(snapshot)[0]?.preferred.id).toBe(second.id);
    expect(projectOperators(snapshot)[0]?.active).toBe(true);
    expect(activationBusy(snapshot)).toBe(true);
    expect(sameIdentity(first.identity, second.identity)).toBe(false);
  });
  it("retains invalid entries with no identity so recovery remains discoverable", () => {
    const store = new ProductStateStore("legacy");
    const snapshot = store.update(s => ({ ...s, catalog: { status: "READY", scanErrors: [], entries: [{ ...entry("损坏角色", "默认", false), identity: null }] } }));
    expect(projectOperators(snapshot)[0]?.preferred.failureReason).toBe("校验失败");
    expect(projectOperators(snapshot)[0]?.preferred.launchable).toBe(false);
    expect(operatorMetadata("予愿安洁莉娜").english).toBe("ANGELINA THE MELLOW WISH");
  });
});
