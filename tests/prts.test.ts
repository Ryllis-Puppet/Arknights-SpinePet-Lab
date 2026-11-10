import { describe, expect, it } from "vitest";
import { parseCharacterPage, validateMeta } from "../src/main/prts.js";

describe("PRTS metadata parsing", () => {
  it.each(["圣约送葬人", "Executor the Ex Foedere"])("uses canonical metadata instead of a custom display title when requested as %s", requested => {
    const html = `<script>RLCONF={"wgTitle":"圣约送葬人","wgIsRedirect":false};</script>
      <h1 id="firstHeading"><span>Executor the Ex Foedere</span></h1>
      <div id="spine-root" data-id="char_1032_excu2"></div>`;
    expect(parseCharacterPage(html, requested)).toEqual({ title: "圣约送葬人", internalId: "char_1032_excu2" });
  });

  it("decodes canonical JSON names safely even when other fields contain braces or escaped strings", () => {
    const config = { unrelated: 'text }; with "quotes"', nested: { ignored: true }, wgTitle: "维什戴尔" };
    const html = `<script>RLCONF = ${JSON.stringify(config)};</script><h1 id="firstHeading">Wiš'adel</h1><div id="spine-root" data-id="char_1035_wisdel"></div>`;
    expect(parseCharacterPage(html, "Wiš'adel").title).toBe("维什戴尔");
  });

  it.each(["", 123, null, "invalid\u0000name"])("rejects invalid canonical names instead of silently installing under a display alias: %j", wgTitle => {
    const html = `<script>RLCONF=${JSON.stringify({ wgTitle })};</script><h1 id="firstHeading">Display alias</h1><div id="spine-root" data-id="char_test"></div>`;
    expect(() => parseCharacterPage(html, "test")).toThrow(/规范名称/);
  });

  it.each(['RLCONF={"wgTitle":"truncated"', 'RLCONF={wgTitle:"JavaScript is not JSON"};'])("rejects broken page configuration without falling back to an alias", config => {
    const html = `<script>${config}</script><h1 id="firstHeading">Display alias</h1><div id="spine-root" data-id="char_test"></div>`;
    expect(() => parseCharacterPage(html, "test")).toThrow(/规范名称/);
  });

  it.each(["null", "[]", '"invalid configuration"'])("rejects a non-object page configuration: %s", value => {
    const html = `<script>RLCONF=${value};</script><h1 id="firstHeading">Executor the Ex Foedere</h1><div id="spine-root" data-id="char_1032_excu2"></div>`;
    expect(() => parseCharacterPage(html, "圣约送葬人")).toThrow(/规范名称/);
  });

  it("extracts the page-provided model id", () => {
    const html = `<h1 id="firstHeading">阿米娅(医疗)</h1><div id="spine-root" data-id="char_1037_amiya3"></div>`;
    expect(parseCharacterPage(html, "阿米娅(医疗)")).toEqual({
      title: "阿米娅(医疗)",
      internalId: "char_1037_amiya3",
    });
  });

  it("rejects asset hosts outside PRTS", () => {
    expect(() =>
      validateMeta({ prefix: "https://example.com/assets/", name: "x", skin: {} }),
    ).toThrow(/非 PRTS/);
  });
});

