# 04 · 源码运行与开发工具

[教程目录](README.md) · 上一篇：[故障排查](03-troubleshooting.md)

本篇用于本地运行、资源调试、测试和打包。只使用安装版的用户无需执行这些命令。

## 1. 准备环境

项目声明 Node.js `>=22.12.0`，桌面运行和验收需要 Windows 图形桌面环境。首次安装依赖、Electron 运行时和下载资源需要网络。

下面命令均在 PowerShell 中执行。请将示例中的路径替换为实际项目目录，再切换到该目录。

```powershell
Set-Location -LiteralPath 'C:\Projects\Arknights-SpinePet-Lab'
node --version
npm.cmd --version
npm.cmd ci
npm.cmd run runtime:install
```

使用 `npm.cmd` 可以避开 PowerShell 拦截 `npm.ps1` 的情况，无需为此调整系统执行策略。项目带有锁文件，`ci` 按锁文件安装依赖。

## 2. 启动完整产品

```powershell
npm.cmd run product
```

命令会先构建，再启动产品入口。首次进入管理中心，之后按[快速上手](01-quick-start.md)查找、安装并选择干员。有上次有效驻留模型时会尝试恢复，管理中心可从托盘打开。

语音、干员名称片段搜索和完整管理界面都从这个入口使用。`npm.cmd start` 走默认阿米娅 CLI 桌面实验入口，不等同于启动管理中心。

从其他目录运行产品入口时可以使用：

```powershell
npm.cmd --prefix 'C:\Projects\Arknights-SpinePet-Lab' run product
```

## 3. 分清素材和设置目录

| 入口 | 模型资源 | 设置／运行数据 |
| --- | --- | --- |
| 正式安装版 | `%APPDATA%\rhodes-island-operator-residence-terminal\character-packages\` | 同一正式版根目录 |
| 源码 `product` | 默认 `%APPDATA%\Electron\character-packages\` | 默认 `%APPDATA%\Electron\` |
| CLI `fetch / debug / desktop` | 项目 `assets\characters\` | 桌面偏好等使用 Electron userData，默认 `%APPDATA%\Electron\` |

这里描述默认路径；隔离验收脚本可能指定自己的数据目录。CLI 下载的包不会自动进入产品目录。请不要将本地模型、语音、缓存或验收截图加入源码分发。

## 4. 用 CLI 解析、下载、校验和播放

CLI 参数使用角色完整名称，例如 `阿米娅(医疗)`。

```powershell
npm.cmd run spinepet -- resolve '阿米娅(医疗)'
npm.cmd run spinepet -- fetch '阿米娅(医疗)'
npm.cmd run spinepet -- validate '阿米娅(医疗)'
npm.cmd run spinepet -- debug '阿米娅(医疗)'
```

`debug` 打开后，使用播放器枚举和切换原始动画；完成后关闭播放器，再运行桌面入口：

```powershell
npm.cmd run spinepet -- desktop '阿米娅(医疗)'
```

| 命令 | 做什么 | 是否下载模型 |
| --- | --- | --- |
| `resolve` | 读取角色页和元数据，列出皮肤／模型 | 否，但需要网络读取元数据 |
| `fetch` | 下载所选模型及 atlas 声明的纹理，生成 manifest | 是；复用校验有效的缓存 |
| `validate` | 校验本地文件大小、SHA-256、纹理页和 Spine 版本 | 否，资源校验不访问网络 |
| `debug` | 读取并验证本地包，打开有边框调试播放器 | 否，缺包先 fetch |
| `desktop`（或 `run`） | 读取本地包，启动透明桌宠实验入口 | 初始启动不自动补包；后续菜单切换可触发资源准备 |

没有指定皮肤和模型时优先默认皮肤的基建模型。要测试具体时装，先 `resolve` 确认名称，再对后续命令使用相同参数：

```powershell
npm.cmd run spinepet -- fetch '阿米娅(医疗)' --skin '寰宇独奏' --model '基建'
npm.cmd run spinepet -- validate '阿米娅(医疗)' --skin '寰宇独奏' --model '基建'
npm.cmd run spinepet -- desktop '阿米娅(医疗)' --skin '寰宇独奏' --model '基建'
```

CLI 资源按选定模型下载，不会像管理中心一样执行整干员基建安装。CLI 的托盘、皮肤发现、位置恢复规则与产品入口有差别；语音请使用 `product`。

## 5. 调度实验与恢复默认

默认调度为 `legacy`。SYSTEM 里的 Scheduler 为只读诊断信息，切换实验版本通过启动前环境变量完成：

```powershell
$env:SPINEPET_SCHEDULER = 'v2.1'
npm.cmd run product
```

需要加快 CLI 行为人工观察时，可单独启用调试时序：

```powershell
$env:SPINEPET_SCHEDULER = 'v2.1'
$env:SPINEPET_DEBUG_TIMING = '1'
npm.cmd run spinepet -- desktop '阿米娅(医疗)' --skin '寰宇独奏' --model '基建'
```

此时使用验收时序，不能拿它推断正式默认模式的睡眠时间或特殊动作频率。退出应用后，在同一 PowerShell 中清除变量，避免影响之后启动：

```powershell
Remove-Item Env:SPINEPET_SCHEDULER -ErrorAction SilentlyContinue
Remove-Item Env:SPINEPET_SCHEDULER_V2 -ErrorAction SilentlyContinue
Remove-Item Env:SPINEPET_DEBUG_TIMING -ErrorAction SilentlyContinue
```

## 6. 运行检查和验收

按需要运行以下命令：

```powershell
npm.cmd test
npm.cmd run check
npm.cmd run build
npm.cmd run test:acceptance:runtime
```

`test:acceptance:runtime` 前需要构建。真实模型验收使用本地素材，先准备：

```powershell
npm.cmd run spinepet -- fetch '阿米娅(医疗)' --skin '默认' --model '基建'
npm.cmd run spinepet -- fetch '阿米娅(医疗)' --skin '寰宇独奏' --model '基建'
npm.cmd run spinepet -- fetch '塑心' --skin '无我唯识' --model '基建'
npm.cmd run spinepet -- fetch '缄默德克萨斯' --skin '默认' --model '基建'
```

随后可以运行专项或完整链：

```powershell
npm.cmd run test:player
npm.cmd run test:desktop
npm.cmd run test:special
npm.cmd run test:desktop:non-amiya
npm.cmd run test:switch
npm.cmd run verify
```

`verify` 包含单元测试、类型检查、构建和完整 acceptance 链。部分本地验收脚本缺素材会输出 `skip`；必须检查输出，跳过不等于对应模型已通过。验收还需要可用的 Electron／WebGL 桌面环境。

常用截图输出包括 `.cache/amiya-debug-smoke.png` 和 `.cache/amiya-desktop-smoke.png`。本教程整理只核对文档、代码与命令定义，不构成重新执行完整产品验收的记录。

## 7. 构建 Windows 安装包

确保当前版本检查和所需素材验收完成，再执行：

```powershell
npm.cmd run dist:win
```

该脚本会安装／确认 Electron 运行时、生成许可汇总、构建应用，再生成 x64 NSIS 安装向导。首次构建可能还需要下载 NSIS 工具。

默认产物位于 `release\RhodesIslandTerminal-0.1.0-x64-Setup.exe`，版本号来自 `package.json`。如果只要未安装的运行目录，可以执行 `npm.cmd run pack:win`。

打包后验证：

```powershell
npm.cmd run test:package
npm.cmd run test:package -- --with-local-model
```

第二条额外需要本机已有阿米娅(医疗)／默认／基建素材，会在隔离目录验证模型启动与真实 WebGL；不把模型加入安装包。实际安装、卸载和发布边界见[0.1.0 发布记录](../releases/0.1.0.md)。

安装包不包含本地下载的角色和语音。目前没有配置签名证书；公开分发还应遵守[第三方声明](../../THIRD_PARTY_NOTICES.md)中记录的许可边界。
