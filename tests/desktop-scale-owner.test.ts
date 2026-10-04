import { describe, expect, it } from "vitest";
import { CommittedUserScale } from "../src/main/desktop-scale.js";
import { desktopContextMenuTemplate } from "../src/main/desktop-menu.js";

describe("committed desktop user scale owner", () => {
  it.each([0.75, 1, 1.25] as const)("commits the supported %s scale", (userScale) => {
    const owner = new CommittedUserScale();

    expect(owner.request({ userScale }, true)).toEqual({
      accepted: true,
      previousUserScale: 1,
      committedUserScale: userScale,
    });
    expect(owner.snapshot()).toEqual({ committedUserScale: userScale });
  });

  it("keeps the committed value unchanged when Special rejects a scale change", () => {
    const owner = new CommittedUserScale();
    owner.request({ userScale: 1.25 }, true);

    expect(owner.request({ userScale: 0.75 }, false)).toEqual({
      accepted: false,
      previousUserScale: 1.25,
      committedUserScale: 1.25,
      reason: "special-active",
    });
    expect(owner.current).toBe(1.25);
  });

  it("uses the committed value for the native menu checked state", () => {
    const owner = new CommittedUserScale();
    owner.request({ userScale: 1.25 }, true);

    const submenu = desktopContextMenuTemplate({
      currentScale: owner.current,
      switchAllowed: true,
      skins: [],
      onChangeCharacter: () => {},
      onSelectScale: () => {},
      onExit: () => {},
    })[2]?.submenu;

    expect(Array.isArray(submenu) && submenu.find((item) => item.checked)?.label)
      .toBe("大（125%）");
  });

  it("lets a renderer reload resynchronize from the main committed value", () => {
    const owner = new CommittedUserScale();
    owner.request({ userScale: 0.75 }, true);

    expect(owner.snapshot().committedUserScale).toBe(0.75);
  });

  it("retains a single authoritative value if an accepted IPC response is lost", () => {
    const owner = new CommittedUserScale();
    owner.request({ userScale: 1.25 }, true);

    const resynchronized = owner.snapshot();

    expect(resynchronized.committedUserScale).toBe(1.25);
  });
});
