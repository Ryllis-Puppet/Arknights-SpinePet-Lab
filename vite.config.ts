import { defineConfig } from "vite";

export default defineConfig({
  root: "src/renderer",
  base: "./",
  build: {
    outDir: "../../dist/renderer",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: "src/renderer/index.html",
        debug: "src/renderer/debug.html",
        desktop: "src/renderer/desktop.html",
        management: "src/renderer/management.html",
        verification: "src/renderer/verification.html",
        audio: "src/renderer/audio.html",
      },
    },
  },
});

