const { app, BrowserWindow } = require("electron");
const { join } = require("node:path");
const { writeFileSync } = require("node:fs");
const evidence = process.argv[2];
app.setPath("userData", join(evidence, "user-data"));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, sandbox: true } });
  let code = 1;
  try {
    await win.loadFile(join(evidence, "web/index.html"));
    const results = await win.webContents.executeJavaScript("window.verifyTextureAlpha()");
    writeFileSync(join(evidence, "report.json"), JSON.stringify(results, null, 2));
    if (results.length !== 6 || results.some(row => !row.passed)) throw Error("Premultiplied texture pixel regression");
    console.log("Texture alpha: 6 GPU pixel checks passed");
    code = 0;
  } catch (error) {
    console.error(error);
  } finally {
    win.destroy(); app.exit(code);
  }
});
