import { readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
if (!process.versions.electron) {
  const { default: electron } = await import("electron");
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const result = await promisify(execFile)(electron, [fileURLToPath(import.meta.url)], { cwd: root, env, windowsHide: true, timeout: 30_000 });
  process.stdout.write(result.stdout); process.stderr.write(result.stderr);
} else {
  const { app, BrowserWindow } = await import("electron");
  void app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
    try {
      const source = await readFile(join(root, "assets/app/rhodes-island-source.png"));
      await win.loadURL("data:text/html,<html></html>");
      const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256, 512];
      const rendered = await win.webContents.executeJavaScript(`(async () => {
        const image = new Image(); image.src = ${JSON.stringify(`data:image/png;base64,${source.toString("base64")}`)};
        await image.decode();
        return ${JSON.stringify(sizes)}.map(size => {
          const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#14191c';
          ctx.beginPath(); ctx.roundRect(0, 0, size, size, size / 10); ctx.fill();
          const padding = Math.max(1, size / 32), width = size - 2 * padding;
          ctx.drawImage(image, padding, padding, width, width);
          return canvas.toDataURL('image/png').split(',')[1];
        });
      })()`);
      const frames = rendered.map(value => Buffer.from(value, "base64"));
      await writeFile(join(root, "assets/app/rhodes-island.png"), frames.at(-1));
      await writeFile(join(root, "assets/app/spinepet-tray.png"), frames[sizes.indexOf(32)]);
      const icoFrames = frames.slice(0, -1), header = Buffer.alloc(6 + 16 * icoFrames.length);
      header.writeUInt16LE(1, 2); header.writeUInt16LE(icoFrames.length, 4);
      let offset = header.length;
      icoFrames.forEach((frame, index) => {
        const entry = 6 + index * 16, size = sizes[index];
        header[entry] = header[entry + 1] = size === 256 ? 0 : size;
        header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6);
        header.writeUInt32LE(frame.length, entry + 8); header.writeUInt32LE(offset, entry + 12);
        offset += frame.length;
      });
      await writeFile(join(root, "assets/app/rhodes-island.ico"), Buffer.concat([header, ...icoFrames]));
      console.log("[icons] generated Rhodes Island PNG, multi-size ICO and tray icon");
      win.destroy(); app.quit();
    } catch (error) { console.error(error); win.destroy(); app.exit(1); }
  });
}
