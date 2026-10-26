import { describe, expect, it, vi } from "vitest";
import {
  ProductTrayController,
  type ProductTrayHandle,
  type ProductTrayMenuItem,
} from "../src/main/product/product-tray.js";

describe("ProductTrayController", () => {
  it("opens management from click/menu and exits once", async () => {
    let clickListener: (() => void) | undefined;
    let menu: readonly ProductTrayMenuItem[] = [];
    const handle: ProductTrayHandle = {
      setToolTip: vi.fn(),
      setMenu: (items) => { menu = items; },
      onClick: (listener) => { clickListener = listener; },
      destroy: vi.fn(),
    };
    const open = vi.fn();
    const exit = vi.fn();
    const controller = new ProductTrayController(() => handle, open, exit);
    controller.start();

    clickListener?.();
    menu.find((item) => item.label === "打开管理中心")?.click?.();
    menu.find((item) => item.label === "退出 SpinePet")?.click?.();
    menu.find((item) => item.label === "退出 SpinePet")?.click?.();
    await Promise.resolve();

    expect(open).toHaveBeenCalledTimes(2);
    expect(exit).toHaveBeenCalledOnce();
    controller.dispose();
    expect(handle.destroy).toHaveBeenCalledOnce();
  });
});
