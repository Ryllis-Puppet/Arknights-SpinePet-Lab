# Arknights SpinePet Lab

Windows 透明 Spine 桌宠实验：输入 PRTS 角色名，程序从角色页读取模型 ID，从 PRTS 官方子域获取模型元数据，下载并缓存原始 `.skel` / `.atlas` / atlas 中声明的全部纹理页，再用 Spine 3.8 WebGL runtime 实时播放。

> 本项目不包含、也不会提交游戏素材。下载的素材只进入本地 `assets/characters/`，该目录已被 Git 忽略。角色素材版权归其权利人所有。

## 当前使用

```powershell
npm.cmd install
npm.cmd run spinepet -- fetch "阿米娅(医疗)"
npm.cmd run spinepet -- debug "阿米娅(医疗)"
npm.cmd run spinepet -- desktop "阿米娅(医疗)"
npm.cmd run test:player
npm.cmd run test:desktop
```

以上命令应在项目目录执行。若当前 PowerShell 位于其他目录，或系统执行策略禁止运行 `npm.ps1`，可直接使用不修改系统策略的完整命令：

```powershell
npm.cmd --prefix "C:\Users\67554\Documents\ChatGPT\Arknights-SpinePet-Lab" run spinepet -- desktop "阿米娅(医疗)"
```

- `fetch`：解析角色页、下载默认皮肤的基建模型、生成 `manifest.json`。
- `validate`：不访问网络，按 manifest 复核本地文件大小、SHA-256、atlas texture pages 与 Spine 版本。
- `debug`：打开有边框调试播放器，可枚举并切换全部动画。
- `desktop`：只读取现有本地角色包，打开透明、无边框、置顶的桌宠窗口；短空闲时在 `Relax` / `Move` 间克制切换，较长无操作进入 `Sit`，更长无操作进入循环 `Sleep`。点击可从 `Relax` / `Move` / `Sit` / `Sleep` 进入一次完整 `Interact`，完成后回到 `Relax`。只有当前皮肤/模型实际包含 `Special` 时才会低概率播放；播放期间忽略点击和自动行为。`run` 保留为同义入口。
- `test:player`：使用本地阿米娅包启动隐藏 Electron/WebGL，逐帧渲染全部原始动画并检查 runtime/WebGL exception；截图写入 `.cache/amiya-debug-smoke.png`。
- `test:desktop`：启动隐藏透明窗口，验证窗口配置、WebGL alpha、DOM/Canvas 透明、DPI 像素密度、固定安全边界、当前模型的五种可用行为、可选 Special capability、点击唤醒、completion、inactivity 重置、真实窗口位移及 content size 稳定；截图写入 `.cache/amiya-desktop-smoke.png`。

人工验收时可只对当前进程启用缩短计时；不设置环境变量时始终使用自然默认值：

```powershell
$env:SPINEPET_DEBUG_TIMING='1'; npm.cmd run spinepet -- desktop "阿米娅(医疗)"
```

`debug` 和 `desktop` 都只读取并验证现有本地角色包，不会重新下载资源；本地包不存在时请先执行一次 `fetch`。

## 数据与许可边界

- 角色页面和资源只允许 `prts.wiki` 及其子域；下载器在每一次请求前强制校验主机，并做串行限速和本地缓存。
- `.atlas` 会被解析以发现真实 texture page，不假定只有一个 PNG。
- 二次下载会先用旧 manifest 校验缓存；哈希匹配则复用，损坏时仅重新下载对应文件。
- Spine runtime 的使用受 Esoteric Software Spine Runtimes License 约束。运行或分发本程序前，使用者必须确认自己拥有相应授权；本仓库不重新分发 runtime 源码。

## 开发

```powershell
npm.cmd test
npm.cmd run check
npm.cmd run build
```

