# 罗德岛应用图标

- 原图：PRTS 收录的《明日方舟》罗德岛标志，保留三角形、城堡及 RHODES ISLAND 字样。
- 来源页面：[文件:Logo 罗德岛.png](https://prts.wiki/w/文件:Logo_罗德岛.png)
- 原图地址：[PRTS 原图](https://media.prts.wiki/4/41/Logo_%E7%BD%97%E5%BE%B7%E5%B2%9B.png)
- 标志版权归《明日方舟》及其权利人所有；本项目不主张该标志的商标或美术权利。

`rhodes-island-source.png` 是原始 510×510 PNG。`rhodes-island.png` 为 512×512 应用预览，添加深色底以便浅色／深色任务栏辨认。`rhodes-island.ico` 包含 16、20、24、32、40、48、64、128、256 像素，用于 Windows 窗口及两种入口的托盘。`spinepet-tray.png` 保留为 32×32 PNG 版本。

在项目根目录运行 `node scripts/build-app-icons.mjs` 重新生成。程序通过 `src/main/app-icons.ts` 统一引用 ICO，避免入口之间图标不一致。

Windows 安装包通过根目录 `electron-builder.json` 配置，使用此 ICO 作为可执行文件及安装向导图标；运行 `npm.cmd run dist:win` 生成。
