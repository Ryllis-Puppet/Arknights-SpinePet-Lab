# PRTS Spine 资源发现、Spine 3.8 运行时与 Windows 透明窗口调研

调研日期：2026-10-03（Asia/Shanghai）

范围：只使用 PRTS 页面/API/已部署前端源码、Esoteric Software 官方文档与源码、Electron 官方文档。本文不是法律意见；许可部分只记录官方条款及其对实现的直接影响。

## 结论摘要

1. **PRTS 当前的自动发现链路是确定的，不需要猜资源文件名**：规范化角色页标题后，通过 Cargo 表 `chara` 取 `charId`；PRTS 的 `spineId` 模板也正是这样做。当前 SpineViewer 再请求 `https://torappu.prts.wiki/assets/char_spine/{charId}/meta.json`，从元数据读取 `prefix`、皮肤、模型类型和 `file`。骨骼与 atlas 分别是 `prefix + file + ".skel"` 和 `prefix + file + ".atlas"`；纹理页必须从 atlas 内容逐页解析并相对 atlas 目录下载。[`spineId` 模板源码](https://prts.wiki/api.php?action=query&prop=revisions&titles=%E6%A8%A1%E6%9D%BF%3ASpineId&rvprop=content&rvslots=main&format=json&formatversion=2) · [当前 SpineViewer 部署脚本](https://static.prts.wiki/widgets/production/SpineViewer.DnBw67oF.js) · [对应 source map](https://static.prts.wiki/widgets/production/SpineViewer.DnBw67oF.js.map)
2. **阿米娅（医疗）的真实 PRTS ID 是 `char_1037_amiya3`**，默认皮肤的基建模型路径由 PRTS 元数据直接给出为 `defaultskin/build/build_char_1037_amiya3`，不是普通阿米娅 `char_002_amiya` 的旧模型。[Cargo 查询](https://prts.wiki/api.php?action=cargoquery&tables=chara&fields=charId&where=_pageName%3D%27%E9%98%BF%E7%B1%B3%E5%A8%85%28%E5%8C%BB%E7%96%97%29%27&format=json) · [角色页](https://prts.wiki/w/%E9%98%BF%E7%B1%B3%E5%A8%85%28%E5%8C%BB%E7%96%97%29) · [模型元数据](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/meta.json)
3. **该默认基建 `.skel` 的导出版本是 Spine `3.8.99`**。2026-10-03 实测三个资源均返回 HTTP 200；atlas 只有一个纹理页 `build_char_1037_amiya3.png`。版本来自二进制头中的第二个字符串；Spine 官方格式说明该字段就是导出该数据的 Spine 版本。[`.skel`](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/defaultskin/build/build_char_1037_amiya3.skel) · [`.atlas`](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/defaultskin/build/build_char_1037_amiya3.atlas) · [纹理 PNG](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/defaultskin/build/build_char_1037_amiya3.png) · [Spine 官方二进制格式](https://esotericsoftware.com/spine-binary-format)
4. **最稳妥的实时播放路线是 Electron + 官方 `spine-ts` 3.8 WebGL 后端**。官方 3.8 README 明确写明它读取 `3.8.xx`，且 WebGL/Player 支持全部 Spine 特性；Canvas 后端明确缺少 mesh、clipping、完整 tint 等能力，不能作为本项目的正确性基线。[官方 3.8 `spine-ts` README](https://github.com/EsotericSoftware/spine-runtimes/blob/3.8/spine-ts/README.md) · [官方 3.8 WebGL 构建产物](https://github.com/EsotericSoftware/spine-runtimes/blob/3.8/spine-ts/build/spine-webgl.js)
5. **Windows 透明桌宠可直接用 Electron `BrowserWindow`**：`frame: false`、`transparent: true`，网页根元素/Canvas 保持 alpha 透明；Windows 上透明窗口必须无边框。透明窗口官方还注明不应依赖可调整大小，DevTools 打开时也不会透明。需要整窗鼠标穿透时使用 `setIgnoreMouseEvents`，Windows 支持 `forward: true` 转发鼠标移动。[Electron 透明/无边框窗口](https://www.electronjs.org/docs/latest/tutorial/custom-window-styles) · [`BaseWindowConstructorOptions`](https://www.electronjs.org/docs/latest/api/structures/base-window-options) · [点击穿透](https://www.electronjs.org/docs/latest/tutorial/custom-window-interactions)

## 1. PRTS 自动发现链路

### 1.1 角色名解析

推荐先使用 MediaWiki API 解析标题，而不是直接拼 HTML URL：

```text
GET https://prts.wiki/api.php
  ?action=query
  &titles=<用户输入>
  &redirects=1
  &format=json
  &formatversion=2
```

以 API 返回的页面 `title` 作为规范标题；若页面带 `missing: true` 则停止。`redirects=1` 会将重定向落到目标页。PRTS 本身是 MediaWiki 站点，其 API 入口可直接查看支持的模块。[PRTS API 帮助](https://prts.wiki/api.php)

对规范标题执行 Cargo 查询：

```text
GET https://prts.wiki/api.php
  ?action=cargoquery
  &tables=chara
  &fields=charId
  &where=_pageName='<规范标题>'
  &format=json
```

阿米娅（医疗）的实际响应是：

```json
{"cargoquery":[{"title":{"charId":"char_1037_amiya3"}}]}
```

直接可复现请求：[阿米娅（医疗）Cargo 查询](https://prts.wiki/api.php?action=cargoquery&tables=chara&fields=charId&where=_pageName%3D%27%E9%98%BF%E7%B1%B3%E5%A8%85%28%E5%8C%BB%E7%96%97%29%27&format=json)。角色页 wikitext 中也有 `|干员id=char_1037_amiya3`，可作为 Cargo 失败时的同源后备证据。[角色页 wikitext API](https://prts.wiki/api.php?action=query&prop=revisions&titles=%E9%98%BF%E7%B1%B3%E5%A8%85%28%E5%8C%BB%E7%96%97%29&rvprop=content&rvslots=main&format=json&formatversion=2)

这和 PRTS 自己的模板逻辑一致：`{{spineId}}` 以当前 `_pageName` 查询 Cargo 表 `chara` 的 `charId`，再把它作为 `SpineViewer` 的 `id`。[`模板:SpineId` 源码](https://prts.wiki/api.php?action=query&prop=revisions&titles=%E6%A8%A1%E6%9D%BF%3ASpineId&rvprop=content&rvslots=main&format=json&formatversion=2)

### 1.2 由 `charId` 取得模型元数据

当前 PRTS SpineViewer 的源码在有 `id` 时请求：

```text
https://torappu.prts.wiki/assets/char_spine/{charId}/meta.json
```

该基址来自 PRTS 已部署公共脚本的 `TORAPPU_ENDPOINT`，加载逻辑见 SpineViewer 的部署脚本/source map；这不是本项目推测出的目录。[当前 SpineViewer 部署脚本](https://static.prts.wiki/widgets/production/SpineViewer.DnBw67oF.js) · [公共脚本（包含 `https://torappu.prts.wiki` 常量）](https://static.prts.wiki/widgets/production/common.DRw64vPv.js) · [source map](https://static.prts.wiki/widgets/production/SpineViewer.DnBw67oF.js.map)

元数据结构是：

```json
{
  "prefix": ".../char_spine/<charId>/",
  "name": "...",
  "skin": {
    "<皮肤>": {
      "<模型类型>": {
        "file": "<不含扩展名的相对路径>",
        "skin": "<可选的 Spine skin 名>"
      }
    }
  }
}
```

本项目应保留元数据中的原始标签，第一阶段按优先级选择 `默认` + `基建`；如果键不存在，应明确报缺失，不应猜相似名称。

### 1.3 由元数据取得资源

PRTS 当前播放器的 `Stage.load` 直接加载：

```text
path = meta.prefix + selected.file
skeleton = path + ".skel"
atlas    = path + ".atlas"
```

然后由 atlas loader 读取 atlas 声明的纹理页。项目下载器应独立解析 atlas：每个 page block 的第一行是纹理文件名，纹理 URL 为 `atlas 所在目录 + pageName`。不能固定写成 `<stem>.png`，也不能假设永远只有一页；Spine 官方也说明一次 atlas 可包含一个或多个纹理页。[PRTS SpineViewer `Stage.load` 源码所在 source map](https://static.prts.wiki/widgets/production/SpineViewer.DnBw67oF.js.map) · [Spine 官方 atlas 格式](https://esotericsoftware.com/spine-atlas-format)

还要按 PRTS 现有播放器做内容嗅探：`.skel` 首字节若是 `{`（`0x7b`），按 UTF-8 JSON 交给 `SkeletonJson`；否则交给 `SkeletonBinary`。扩展名不能被当作“必为二进制”的保证。[PRTS SpineViewer source map](https://static.prts.wiki/widgets/production/SpineViewer.DnBw67oF.js.map)

### 1.4 旧页面降级路径

一些 PRTS `/spine` 子页面直接保存 JSON 配置，例如普通阿米娅页面给出了 `prefix` 和各皮肤/模型的 `file`。[`阿米娅/spine`](https://prts.wiki/w/%E9%98%BF%E7%B1%B3%E5%A8%85/spine) · [该页 wikitext API](https://prts.wiki/api.php?action=query&prop=revisions&titles=%E9%98%BF%E7%B1%B3%E5%A8%85%2Fspine&rvprop=content&rvslots=main&format=json&formatversion=2)

PRTS 部署脚本对这类旧配置还会把：

```text
https://static.prts.wiki/spine/
```

替换为：

```text
https://static.prts.wiki/spine38/
```

因此推荐降级顺序是：

1. Cargo `charId` + `torappu.../meta.json`；
2. 规范标题的 `<title>/spine` 页面 JSON；
3. 最后才解析角色页 wikitext/HTML 中的 `干员id` 或 `#spine-root[data-id]`。

第二条若遇到旧 `static.../spine/` 前缀，应复刻 PRTS 当前部署脚本的 `/spine38/` 替换；不要自行发明其他目录规则。[PRTS SpineViewer 入口源码所在 source map](https://static.prts.wiki/widgets/production/SpineViewer.DnBw67oF.js.map)

## 2. 阿米娅（医疗）默认基建模型的真实资源

PRTS 元数据原文：[https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/meta.json](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/meta.json)

其中：

```json
{
  "prefix": "https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/",
  "skin": {
    "默认": {
      "基建": {
        "file": "defaultskin/build/build_char_1037_amiya3"
      }
    }
  }
}
```

所以真实资源为：

| 类型 | URL | 2026-10-03 验证 | SHA-256 |
|---|---|---:|---|
| Metadata | [meta.json](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/meta.json) | HTTP 200，533 bytes | `f8f252ae4afb7a8818a6d96e839d0c418ad6593d439b2077250f8a8ee7a0be26` |
| Skeleton | [build_char_1037_amiya3.skel](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/defaultskin/build/build_char_1037_amiya3.skel) | HTTP 200，278,470 bytes | `18b094ab3989235872b208f689a1d7a0f442fc15e08b24faf033f6af7d3a55e9` |
| Atlas | [build_char_1037_amiya3.atlas](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/defaultskin/build/build_char_1037_amiya3.atlas) | HTTP 200，10,690 bytes | `3c48179319f43c6ba13ea0b0174e0d11082ed921d0ad5fef71d683f0399917cf` |
| Texture page | [build_char_1037_amiya3.png](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/defaultskin/build/build_char_1037_amiya3.png) | HTTP 200，171,025 bytes | `20b82fe001c3e902c72b90cf3802c21acd735f130a09f8a075650948c7e38472` |

这些哈希是该日的可复现快照，不应硬编码成永久允许值；PRTS 上游更新后内容变化是正常情况。下载器应把首次可信下载的大小、哈希、ETag/Last-Modified（若有）写入本地 manifest，用于缓存校验与变更提示。

atlas 第一页声明为 `build_char_1037_amiya3.png`，当前文件仅有这一页；下载器仍应使用通用多页解析器。[atlas 原文](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/defaultskin/build/build_char_1037_amiya3.atlas)

`.skel` 开头依 Spine 官方格式依次为 `hash` 字符串、`version` 字符串；该文件的版本字符串是 **`3.8.99`**。主版本和次版本必须与运行时匹配，因此必须使用 Spine Runtime `3.8`，不能用当前 4.x 运行时直接读。[骨骼文件](https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/defaultskin/build/build_char_1037_amiya3.skel) · [官方二进制格式](https://esotericsoftware.com/spine-binary-format) · [官方版本兼容规则](https://esotericsoftware.com/spine-versioning)

## 3. Spine 3.8 实时运行时路线

### 3.1 推荐：官方 `spine-ts` 3.8 WebGL + Electron

官方 3.8 分支仍存在，并且 `spine-ts` README 明确声明：

- 读取 Spine `3.8.xx` 数据；
- WebGL 和 Player 后端支持全部 Spine 特性；
- Canvas 后端不支持或不完整支持 whitespace-stripped atlas、颜色 tint、mesh attachment、clipping，实验 mesh 还可能慢并产生伪影；
- THREE.js 后端缺少 two-color tint 与 blend modes。

这些约束直接排除了 Canvas 和 THREE.js 作为“尽量与 PRTS 一致”的主路线。[官方 `spine-ts` 3.8 README](https://github.com/EsotericSoftware/spine-runtimes/blob/3.8/spine-ts/README.md)

建议固定到经过验证的 3.8 commit，而不是跟随分支头浮动；调研时 3.8 分支头为 `8b4844bd4b193ba9e54487ed397a777993cbad56`。[官方 commit](https://github.com/EsotericSoftware/spine-runtimes/commit/8b4844bd4b193ba9e54487ed397a777993cbad56) · [该 commit 的 `spine-webgl.js`](https://raw.githubusercontent.com/EsotericSoftware/spine-runtimes/8b4844bd4b193ba9e54487ed397a777993cbad56/spine-ts/build/spine-webgl.js)

这条路线的结构可以保持很薄：

```text
Electron main process
  └─ transparent frameless BrowserWindow
       └─ local renderer page
            ├─ WebGL canvas (alpha: true)
            ├─ official spine-webgl 3.8
            └─ local cached .skel/.atlas/.png
```

PRTS 自身当前播放器也是 WebGL Canvas，并创建 alpha 上下文、two-color textured shader、PolygonBatcher 与 SkeletonRenderer，这进一步说明 WebGL 能覆盖该站实际资源所需的渲染路径；但 PRTS 的打包脚本不是本项目应复制或再分发的运行时来源，应从 Esoteric Software 官方 3.8 分支取得运行时。[PRTS SpineViewer source map](https://static.prts.wiki/widgets/production/SpineViewer.DnBw67oF.js.map) · [Esoteric Software 官方运行时列表](https://esotericsoftware.com/spine-runtimes)

### 3.2 Python/PySide6 路线的判断

Esoteric Software 官方列出的通用运行时包括 C、C++、C#、Haxe、TypeScript，没有官方 Python 运行时。[官方运行时列表](https://esotericsoftware.com/spine-runtimes)

因此：

- PySide6 + 自写 Python 解析/渲染会把 meshes、weighted meshes、deform、IK/transform/path constraints、clipping、two-color tint、blend modes 等大量兼容责任转移到本项目，不适合第一阶段。
- PySide6 + 官方 spine-cpp 3.8 + 自建 Python 绑定在技术上可行，但仍要自己实现完整 OpenGL renderer、二进制绑定、打包和 ABI；许可义务不会因为绑定层而消失。
- PySide6 + WebEngine + 官方 spine-ts 3.8 能工作，但 Chromium WebGL 已由 Electron 原生承载；在没有强制 Python GUI 需求时，Electron 依赖面更直接。

结论是先用 Electron + spine-ts 3.8 WebGL 建立正确性基线；只有实测 Electron 透明/DPI/桌面行为不能满足要求时，再评估 Qt WebEngine 或 spine-cpp 绑定。

## 4. Spine Runtime 许可边界

官方当前条款（2025-04-05）规定：

- 产品必须给 Spine Runtimes 增加显著且主要的功能；
- 将 Runtime 集成进每个产品时，集成者须持有有效 Spine Editor 许可；
- 分发产品时须随产品包含 Spine Runtimes License Agreement；
- 第三方若要修改、适配、开发或创建包含 Runtime 的衍生产品，须先取得自己的 Spine Editor 许可；
- 若不依据 Editor License 第 2 节集成，则每个产品用户都必须取得自己的 Spine Editor 许可，并且再分发必须附带 license/copyright notice。[Spine Editor License Agreement 第 2 节](https://esotericsoftware.com/spine-editor-license#s2) · [当前 Spine Runtimes License](https://github.com/EsotericSoftware/spine-runtimes/blob/4.3/LICENSE)

官方 3.8 分支自身也包含 Runtimes License；使用旧分支不等于 MIT/BSD 开源代码。[3.8 分支 LICENSE](https://github.com/EsotericSoftware/spine-runtimes/blob/3.8/LICENSE)

对本项目的实际约束：

1. 在确认项目所有者拥有满足条款的有效 Spine Editor 许可前，不应把官方 Runtime 文件提交进一个允许任何人自由修改并衍生发布的公共仓库。
2. 若满足官方许可，分发产物和相关材料必须带上规定的 Runtimes License/copyright notice；公共源码贡献者/下游修改者是否各自需要许可，应按官方第 2.3、2.4 节处理。
3. 最保守的公共仓库形态是只提交本项目的适配代码与安装校验，Runtime 作为受单独条款约束的本地依赖；但“自动下载 Runtime”是否适用于具体发布方式仍应由项目所有者按其许可状态确认，必要时直接向 `contact@esotericsoftware.com` 询问。
4. PRTS 提供素材 URL 不自动授予重新分发游戏素材的权利。角色 `.skel/.atlas/.png` 应只进本地缓存并保持 Git 忽略；素材版权与 Runtime 许可是两件独立事项。PRTS 页面页脚也声明游戏图片、动画、音频、文本原文版权属于上海鹰角网络科技有限公司及关联公司。[PRTS 角色页](https://prts.wiki/w/%E9%98%BF%E7%B1%B3%E5%A8%85%28%E5%8C%BB%E7%96%97%29)

## 5. Windows 透明窗口路线

Electron 官方给出的最小透明窗口组合是：

```js
const win = new BrowserWindow({
  width: 500,
  height: 500,
  frame: false,
  transparent: true,
  resizable: false,
  backgroundColor: '#00000000',
  webPreferences: {
    contextIsolation: true,
    nodeIntegration: false,
  },
})
```

并在 renderer 中保持：

```css
html, body, canvas {
  margin: 0;
  background: transparent;
}
```

Windows 上 `transparent: true` 只有在无边框窗口上才工作；透明窗口官方建议不要依赖可调整大小，打开 DevTools 时也不会透明。[Electron 自定义窗口样式](https://www.electronjs.org/docs/latest/tutorial/custom-window-styles) · [`BaseWindowConstructorOptions.transparent`](https://www.electronjs.org/docs/latest/api/structures/base-window-options)

WebGL Canvas 必须以 alpha 上下文创建，并每帧以 `(0,0,0,0)` 清屏；PRTS 自身播放器也采用 `ManagedWebGLRenderingContext(canvas, { alpha: true })` 与透明清屏。[PRTS SpineViewer source map](https://static.prts.wiki/widgets/production/SpineViewer.DnBw67oF.js.map)

交互建议：

- 默认窗口接收鼠标，Canvas 内对角色做像素/几何命中测试；
- 需要整窗穿透时从主进程调用 `win.setIgnoreMouseEvents(true, { forward: true })`；Windows 支持 `forward` 以继续收到鼠标移动，从而有机会在适当时机恢复交互；
- 不要把“透明像素天然穿透”当作 Electron 的保证，官方透明窗口文档明确列出透明区域不能直接 click-through 的限制。[Electron 点击穿透](https://www.electronjs.org/docs/latest/tutorial/custom-window-interactions) · [Electron 透明窗口限制](https://www.electronjs.org/docs/latest/tutorial/custom-window-styles)

## 6. 可直接转成实现/测试的验收点

1. `resolve_title("阿米娅(医疗)")` 返回规范标题且页面存在。
2. Cargo 查询返回且只返回 `char_1037_amiya3`。
3. 元数据选择 `默认/基建` 后，生成的 stem 必须精确等于 `https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/defaultskin/build/build_char_1037_amiya3`。
4. `.skel`、`.atlas`、atlas 枚举出的全部纹理页逐个下载并校验 HTTP、非空、哈希；不把素材提交 Git。
5. 版本探测得到 `3.8.99`，运行时选择 3.8；major/minor 不匹配立即报错。
6. loader 同时支持二进制与首字节 `{` 的 JSON skeleton。
7. 调试播放器必须枚举资源内动画，并使用 WebGL 渲染；Canvas 后端不得作为“全特性已验证”的证据。
8. Electron 透明窗口在关闭 DevTools 的实际 Windows 环境验证 alpha、白边、DPI、鼠标交互；不要只靠截图或离屏渲染推断。

## 7. 2026-10-04 调试播放器实证与最终选择

本轮在现有 Electron + PixiJS 技术栈中对两条路线重新比较后，最终固定为：

```text
Electron 44 普通 BrowserWindow
  → PixiJS 7.4.3 WebGL
  → @pixi-spine/all-3.8 4.0.6
  → @pixi-spine/runtime-3.8
```

`@pixi-spine/runtime-3.8` 是 PixiJS 社区维护的 Spine 3.8 runtime/renderer 集成，不是 Esoteric Software 当前官方 npm 包；其 3.8 runtime 源自官方 `spine-ts` 3.8 代码，并随包声明 `SEE SPINE-LICENSE`。选择它的依据不是新旧程度，而是：它与仓库既有 PixiJS 7 完整对接、明确区分 3.8 runtime，并已通过本项目真实 `3.8.99` 二进制和 WebGL 渲染验证。Spine 官方版本规则也要求导出数据的 major/minor 与 runtime 一致，因此不能用 4.x runtime 直接替代 3.8。[Spine 官方版本规则](https://en.esotericsoftware.com/spine-versioning) · [pixi-spine 版本兼容说明](https://github.com/pixijs-userland/spine/blob/master/README.md)

阿米娅(医疗)默认/基建模型的实际解析结果：

| 项目 | 结果 |
|---|---:|
| Spine version | 3.8.99 |
| Texture pages | 1 |
| Skins | 1 (`default`) |
| Bones / slots | 259 / 116 |
| Region attachments | 31 |
| Mesh attachments | 83（其中 weighted 64） |
| Clipping attachments | 2 |
| IK / transform / path constraints | 8 / 18 / 0 |
| Deform / draw-order timelines | 510 / 6 |
| Two-color slots | 0 |
| Blend modes | 116 个 slot 均为 normal |

Skeleton 自动枚举出 6 个动画：`Default` (0s)、`Interact` (4s)、`Move` (3s)、`Relax` (4s)、`Sit` (4.6667s)、`Sleep` (4.6667s)。Node 侧 runtime 验证对每个动画执行完整周期并检查所有骨骼矩阵为有限值；Electron 侧使用真实纹理和 WebGL 对 6 个动画逐帧渲染共 1,227 帧，并逐帧检查 `gl.getError()`，结果为 0 runtime exception、0 WebGL error、无 parser/unsupported warning。

### 7.1 PRTS atlas 与 PNG 尺寸适配

真实缓存暴露了一个不能忽略的资源差异：阿米娅 atlas 声明 `672×672`，PNG 物理尺寸为 `448×448`；另外两份已验证角色包也呈现约 2/3 的 PNG/atlas 尺寸比例。直接交给 Pixi atlas loader 会因 region 坐标超出 BaseTexture 而失败，这解释了“资源校验通过但 renderer 不能加载”的差异。

调试播放器以 atlas 的 page `size` 为坐标真值：先把每个 PNG 解码并规范化到对应 page 声明尺寸，再将得到的 BaseTexture 显式绑定给 `TextureAtlas`。之后 region、rotation、mesh UV、clipping 与 attachment switching 仍全部由成熟 runtime 执行；没有隐藏部件、删除动画或改用预渲染帧。

### 7.2 当前兼容性边界

本轮首要参考模型不使用 two-color tint 或非 normal blend，因此 Pixi 3.8 路线对该模型没有已知严重 unsupported feature。未来角色若实际包含 two-color tint、特殊 blend 或本模型未覆盖的 path constraint，必须重新做真实资产 WebGL 验证，不能从本轮结果外推。Runtime 及其衍生包仍受 Spine Runtimes License 约束，分发前必须按第 4 节确认许可。

