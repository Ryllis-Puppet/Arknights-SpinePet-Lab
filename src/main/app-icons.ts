import { fileURLToPath } from "node:url";

/** Shared by product/CLI windows and both tray entry points. */
export const APP_ICON_PATH = fileURLToPath(new URL("../../assets/app/rhodes-island.ico", import.meta.url));
