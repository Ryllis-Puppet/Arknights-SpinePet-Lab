# 罗德岛干员驻留终端

**[下载 Windows x64 安装包（v0.1.0）](https://github.com/Ryllis-Puppet/Arknights-SpinePet-Lab/releases/download/v0.1.0/RhodesIslandTerminal-0.1.0-x64-Setup.exe)** · [发布说明与 SHA-256 校验](https://github.com/Ryllis-Puppet/Arknights-SpinePet-Lab/releases/latest)

使用教程：[教程目录](docs/tutorials/README.md) · [快速上手](docs/tutorials/01-quick-start.md) · [日常操作](docs/tutorials/02-daily-use.md) · [故障排查](docs/tutorials/03-troubleshooting.md) · [源码运行与开发工具](docs/tutorials/04-developer-guide.md)

维护入口：[项目导航](docs/PROJECT_MAP.md) · [2026-11-10 代码审查](docs/audits/2026-11-10-project-review.md) · [逐项修复记录](docs/audits/2026-11-10-fixes.md)

Windows 透明 Spine 桌宠实验：输入 PRTS 角色名，程序从角色页读取模型 ID，从 PRTS 官方子域获取模型元数据，下载并缓存原始 `.skel` / `.atlas` / atlas 中声明的全部纹理页，再用 Spine 3.8 WebGL runtime 实时播放。

> 本项目不提交角色模型和语音素材。下载的角色素材只进入本地缓存，`assets/characters/` 已被 Git 忽略。应用使用罗德岛标志作为图标，[来源及生成方式](assets/app/README.md) 已记录。标志及角色素材版权归其权利人所有。

## Windows 安装版

安装包适用于 Windows 10/11 x64。下载 `RhodesIslandTerminal-0.1.0-x64-Setup.exe` 并运行安装向导，然后从桌面或开始菜单启动“罗德岛干员驻留终端”。安装版无需 Node.js。首次进入管理中心后，可在 `OPERATORS → ADD OPERATOR` 搜索并下载干员，再回到列表选择干员启动桌宠。点击右上角叉号会关闭管理中心，程序继续在托盘运行。点击托盘图标可重新打开管理中心，也可从托盘菜单退出程序。

安装包未签名，Windows 可能提示未知发布者。Spine 运行库和游戏素材的使用及再分发条款见[第三方声明](THIRD_PARTY_NOTICES.md)。

设置、角色和语音保存在 `%APPDATA%/rhodes-island-operator-residence-terminal/`；卸载默认保留这些数据，重新安装后可继续使用。通过 Windows“已安装的应用”卸载。正式版与开发入口默认的 `%APPDATA%/Electron/` 数据分离，不自动迁移开发缓存。物理锁屏、设备热切换和长时间运行等未完成的人工专项见 [语音验收](docs/product/VOICE_ACCEPTANCE.md)。

维护者打包：

```powershell
npm.cmd ci
npm.cmd run verify
npm.cmd run dist:win
```

打包会生成第三方许可汇总、构建应用，再由 electron-builder 在本地 `release/` 目录生成用户级 NSIS 安装向导。仅打包运行目录和图标，不包含本地下载的模型、语音、缓存和测试资料。首次打包需要联网下载 Electron/NSIS 工具。详见 [本地发布记录](docs/releases/0.1.0.md)。

## 当前使用

```powershell
npm.cmd install
npm.cmd run spinepet -- resolve "阿米娅(医疗)"
npm.cmd run spinepet -- fetch "阿米娅(医疗)"
npm.cmd run spinepet -- debug "阿米娅(医疗)"
npm.cmd run spinepet -- desktop "阿米娅(医疗)"
npm.cmd run test:player
npm.cmd run test:desktop
```

当前产品使用独立入口，首次启动打开管理中心并创建应用托盘；已有上次有效模型时会尝试恢复桌宠：

```powershell
npm.cmd run product
```

关闭或最小化管理中心后，桌宠与安装任务继续运行。可从托盘重新打开管理中心。产品入口已接入角色管理及语音功能。

在 OPERATORS → 添加干员中输入名称片段即可查找，例如“阿米”会列出阿米娅及其分支；选择匹配名称后查看并安装资源。只匹配名称，不匹配职业、阵营或昵称。首次查询读取 PRTS 干员分类目录，之后使用本地名称缓存；命令行入口仍使用完整角色名称。

在当前干员详情底部选择 **VOICE**，可下载、切换配音语种及逐条试听；SYSTEM 提供语音总开关、音量、主动交谈和默认语种。托盘与桌宠右键菜单共享静音开关。

语音以操作回应为主：有效点击与拖动结束可发声，上一句结束后即可再次回应；启动／切换干员后问候一次，普通及信赖／晋升后交谈随机等待 3～5 分钟播放。战斗、游戏养成提示、标题和节日纪念语音不纳入。勿扰、睡眠、隐藏和锁屏会按设计抑制桌宠语音，管理页手动试听遵守独立规则。

新安装角色在模型资源提交后补所选语种；已安装角色升级后不会全量补包，首次使用请到 VOICE 下载。自动走动／特殊动作不重置闲聊倒计时，到期后等下次站定或坐下再说；停留在 VOICE 页会暂停桌宠语音，返回或最小化后重新计时。语音失败不阻止驻留。发声期间延后自动睡眠，结束／停止／失败后恢复原有睡眠判断，不重置空闲时间。时装语音按用户确认的规则严格关联：同一角色 ID、完整名称唯一相等，且 PRTS 模型表确有该皮肤。切换到有配套语音的皮肤时自动补当前语种；缺少该语种则使用同语种默认语音并说明，未知／歧义不模糊匹配。详细验证与剩余实机项目见 `docs/product/VOICE_ACCEPTANCE.md`。CLI `desktop` 实验入口保留原行为，语音从 `product` 入口使用。

以上命令应在项目目录执行。若当前 PowerShell 位于其他目录，或系统执行策略禁止运行 `npm.ps1`，可直接使用不修改系统策略的完整命令：

```powershell
npm.cmd --prefix "项目目录的绝对路径" run spinepet -- desktop "阿米娅(医疗)"
```

- `resolve`：只读取角色页与 PRTS `meta.json`，列出该角色的全部 skin/model descriptor，不下载模型资源。
- `fetch`：先发现全部 metadata，再只下载所选皮肤/模型并生成含 animation capabilities 的 `manifest.json`；未指定时优先默认皮肤的基建模型。
- `validate`：不访问网络，按 manifest 复核本地文件大小、SHA-256、atlas texture pages 与 Spine 版本。
- `debug`：打开有边框调试播放器，可枚举并切换全部动画。
- `desktop`：只读取现有本地角色包，打开透明、无边框、置顶的桌宠窗口；角色外的透明区域默认鼠标穿透，只有当前姿态的角色主体 Interaction Bounds 会恢复点击。短空闲时在 `Relax` / `Move` 间克制切换，较长无操作进入 `Sit`，更长无操作进入循环 `Sleep`。有效左键点击按当前 Behavior 解析：`Relax` 进入一次 `Interact`；Auto Move 先永久放弃旧路线再进入 `Interact`；`Sit / Sleep` 只回到 `Relax`；`Interact / Special` 不被重播或打断。所有有效主体点击都会刷新 activity；缺少 Interact capability 时安全留在或回到 `Relax`。`run` 保留为同义入口。
- `test:player`：使用本地阿米娅包启动隐藏 Electron/WebGL，逐帧渲染全部原始动画并检查 runtime/WebGL exception；截图写入 `.cache/amiya-debug-smoke.png`。
- `test:desktop`：启动隐藏透明窗口，验证窗口配置、WebGL alpha、DOM/Canvas 透明、DPI 像素密度、Render/Window/Interaction Bounds 分离、透明区 mouse-ignore、state-aware Click Policy、重复 Interact 点击抑制、拖拽阈值与三档尺寸下的真实窗口位移、当前模型行为、可选 Special capability、Special 动态窗口与 10 次无漂移复位、completion、inactivity 重置及 content size 稳定；截图写入 `.cache/amiya-desktop-smoke.png`。

Scheduler 实验通过一个明确变量选择；不设置时仍使用稳定 legacy：

```powershell
$env:SPINEPET_SCHEDULER='legacy'; npm.cmd run spinepet -- desktop "阿米娅(医疗)"
$env:SPINEPET_SCHEDULER='v2'; npm.cmd run spinepet -- desktop "阿米娅(医疗)"
$env:SPINEPET_SCHEDULER='v2.1'; $env:SPINEPET_DEBUG_TIMING='1'; npm.cmd run spinepet -- desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建"
```

v2.1 使用 Normal Activity / Special Clock / Rest Progression 三条独立 lane。`SPINEPET_DEBUG_TIMING=1` 为 v2.1 选择独立 `DebugAcceptanceBehaviorProfile`，不是 production 全局缩放；现有 Click/Drag/Special/scale/session 规则继续由原 runtime 负责。v2.1 状态切换会输出 `[behavior-timeline] mm:ss Behavior`，人工验收启动器可将其重定向到 `.cache/behavior-v2.1-timeline.log`。

Disturbance Policy v1 与 Behavior/Placement/Interaction/Session 正交，只提供 `NORMAL / DND`。DND 继续允许 Relax、Sit、Sleep 与全部用户主动 Click/Drag/Menu/Scale/Model Switch，只禁止发起新的 Auto Move 与 Special；进入 DND 时正在运行的 Auto Move 原地停止并回 Relax，已经开始的 Special 正常完成。DND 中到期的 Special 保持 pending，解除后按 production `15s`、Debug Acceptance `5s` grace 等待下一个安全 Relax 再播放。Sit/Sleep 的 opportunity、cooldown、probability、retry 与 wake protection 不读取 DND。

Desktop Activity Area v1 通过角色右键菜单提供“自由活动 / 附近活动”。FREE 完全沿用既有 workArea 与角色主体边界；NEARBY 只约束 Auto Move，以当前 ModelIdentity 的 Home Anchor 为中心，半径固定为 `150` 个 Electron 逻辑像素，75%、100%、125% 使用相同边界，并按 125% 的安全主体范围裁切屏幕边缘。Home Anchor 是 Relax 主体中心的桌面 world 坐标：Manual Drag End 与显式 FREE→NEARBY 会更新，Auto Move 不更新。活动模式全角色共享并跨重启保存；Home Anchor 按 `characterId + skinId + modelId` 隔离。产品启动或切换干员时，主体默认对齐主屏工作区右下角并建立新的 Home Anchor，不恢复旧拖拽位置；同一 Session 隐藏后再显示保留当前位置。DND 仍先决定能否发起 Move，Activity Area 不修改 Scheduler v2.1、Special、Sit/Sleep、Manual Drag 或 Presence。

Windows 自动 DND 每 `750ms` 读取一次前台窗口矩形、其主显示器 bounds/workArea 与窗口状态；窗口覆盖 monitor bounds 才视为 fullscreen，只有 workArea 的最大化窗口不触发。进入和退出都要求连续两次一致采样；罗德岛干员驻留终端自身窗口、非主显示器窗口、不可见或最小化窗口均排除。实现使用系统 PowerShell + User32 seam，不增加 npm/native dependency。

Desktop Presence v1 复用同一个 `autoFullscreenDnd` 稳定信号：真正 fullscreen 出现时只调用当前 `BrowserWindow.hide()`，退出后使用 `showInactive()` 恢复并重新声明置顶，不会抢走前台应用焦点。手动 DND 不隐藏窗口。隐藏不会销毁 DesktopSession、renderer、Spine、角色 identity、userScale、位置或 Special 事务；窗口隐藏期间恢复 mouse passthrough，并临时允许 Chromium background throttling，显示前再关闭，使未完成动画沿原事务安全继续而不重播。启动与 session rebuild 都先等待当前 fullscreen 状态确认，因此不会先显示再隐藏。

Desktop Control v1 在 Electron App 生命周期下常驻一个原生 Windows Tray；角色/皮肤切换只重建 `DesktopSession`，不会重建 Tray。托盘菜单只提供“显示/隐藏桌宠”和“退出罗德岛干员驻留终端”。窗口可见性由共享 `DesktopVisibilityState` 合并为 `effectiveHidden = manualHidden || fullscreenHidden`，最终 hide/show 仍只由当前 `DesktopPresenceController` 执行；手动恢复若仍在 fullscreen 会继续隐藏，退出 fullscreen 后自动恢复。手动隐藏仅在当前进程内有效，不修改 DND、Behavior Scheduler、位置、尺寸或模型状态。托盘退出会先阻止新的 session rebuild、停止监听器，再保存当前位置、释放 active/pending session、销毁 Tray，最后正常退出 Electron。

桌面模式运行期间，在角色主体上点击鼠标右键，可使用“角色 / 皮肤 / 尺寸 / 活动范围 / 请勿打扰 / 退出”原生功能菜单。“请勿打扰”的 checked 状态只表示手动开关；effective DND 为 `manualDnd || autoFullscreenDnd`，所以手动开启后退出全屏仍保持 DND。“更换角色…”接受 PRTS 角色中文名，不使用显示名作为持久 identity；解析成功后才形成 `characterId + skinId + modelId` 切换请求。皮肤子菜单来自当前角色的实时 PRTS meta，并默认选择每个皮肤明确的基建/default model，不维护硬编码角色或皮肤清单。

角色或皮肤切换不会在现有 renderer 内热替换 skeleton。新模型先复用既有 PRTS download/cache/SHA-256/atlas/runtime validation 管线完成准备；成功后才销毁旧 `DesktopSession` 并创建新 session。准备失败时旧桌宠继续运行；新 session 启动失败时使用已验证的旧包重建回滚。任意时刻仍只允许一个 active desktop session。Special、Interact 或拖拽期间拒绝切换；其他状态会暂停新的自动行为直至准备成功或失败恢复。

“尺寸”提供“小（75%） / 中（100%） / 大（125%）”。人物倍率使用约 200ms 的平滑 ease-out 过渡；同一个 main-process committed `userScale` 会跨 session rebuild 保留。缩放不会重载角色、重置动画或重启窗口。透明区域继续穿透，鼠标滚轮不再承担尺寸控制。

尺寸只在当前进程内生效，重启恢复 100%。为保持 Special 动态扩窗事务原子性，Special 播放期间拒绝尺寸与模型切换；Special 完成后立即恢复。

角色主体支持左键拖放：轻点并在 `6 logical px` 阈值内松开才形成 Click，并交给当前 Behavior 的 Click Policy；一旦达到阈值就只产生 Drag，绝不再产生 Click。超过阈值后 Manual Drag 独占窗口位置并取消旧 Auto Move。Behavior 与 Placement 保持正交：`Interact / Sit / Sleep / Special` 在拖动中继续自己的动画和 completion，松手也不被 Drag 改成 Relax；只有 `Relax / Move` 允许 Drag presentation 根据平滑水平速度在 `Relax / Move` 间切换。Move 进入/退出阈值为 `70 / 35 logical px/s`，横向速度需大于纵向的 `1.25×`；反向速度达到 `110 logical px/s` 才翻转 facing，翻转不会重启 Move 时间轴，速度也不会改变 Spine playback timing。松开 Relax/Move 后停在新位置、进入 `Relax` 与 1.5s idle cooldown，不恢复旧 Auto Move。Special 的动态扩展窗口与其记录的 normal bounds 同步平移，completion 会在拖拽后的新位置收回为 `600×650`；若动画先结束，窗口恢复会等待当前手势完成。边界始终以角色 Interaction Bounds 为准，透明容器可以部分移出屏幕，因此角色能真正靠近 workArea 四边。最后位置按角色、皮肤和模型保存到 Electron 本地 userData；下次启动优先恢复，并按当前主显示器 `workArea` 自动夹回角色可见区域。第一版只处理主显示器。

`debug` 和 `desktop` 都只读取并验证现有本地角色包，不会重新下载资源；本地包不存在时请先执行一次 `fetch`。

可以用同一组参数选择皮肤和模型，不需要修改行为代码，也不会下载其他皮肤：

```powershell
npm.cmd run spinepet -- fetch "阿米娅(医疗)" --skin "寰宇独奏" --model "基建"
$env:SPINEPET_DEBUG_TIMING='1'; npm.cmd run spinepet -- desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建"
```

PRTS resolver 会把原始 meta 标准化为 `Character → Skin → Model`。未下载模型的 Spine 版本、animations 和 capabilities 标为 unknown；下载后由真实 skeleton 枚举 animation，并把 `Relax / Move / Interact / Sit / Sleep / Special` 分别映射为 capability。`Default` 永远不产生桌宠行为。

桌面 renderer 使用 Spine 原素材的绝对 `productionScale = 0.5`，不按窗口、bounds 或角色身高做归一化。`userScale` 只支持 `0.75 / 1.0 / 1.25` 三档，默认为 `1.0`；最终倍率统一为 `effectiveScale = productionScale × userScale`，100% 严格保持既有验收尺寸。Relax 是模型的 ground reference；Sit 的终态 bounds 会在加载时自动测量，并按 `poseOffsetY = -(sitBottom - relaxBottom) × effectiveScale` 只修正最终 display placement。进出 Sit 的 Spine 混合期间，同一公式使用当前 blended pose bottom 逐帧保持 ground，避免非线性 mesh bounds 造成瞬间下坠。Skeleton 数据不被修改，其他行为（包括 Sleep）不复用 Sit 修正。

桌面交互明确区分三套矩形：Render Bounds 只描述当前可见绘制；Normal Window Bounds 固定为可容纳 125% 角色的 `600×650` logical content；Interaction Bounds 来自当前非 Special 行为的真实动画 bounds，并经过 position、facing、`effectiveScale` 和 pose placement 变换。普通尺寸切换只更新同一个 Spine 实例的视觉 transform、Sit correction 与 Interaction Bounds，不 resize BrowserWindow 或 Pixi canvas，从而避免放大时的透明窗口重建闪帧。Special 会以 60fps 采样完整时间轴的 Render Bounds，只按当前 `effectiveScale` 下的真实四向 overflow 临时扩展透明 BrowserWindow 与 Pixi render surface，完成后精确恢复 `600×650` 普通窗口。BrowserWindow 默认 `setIgnoreMouseEvents(true, { forward: true })`；main process 用转发的鼠标位置与 Interaction Bounds 命中结果临时恢复事件。Special 固定复用 Relax Interaction Bounds，因此外围粒子和光效不会扩大点击区域。Move 只把桌面窗口位移速度按 `baseMoveSpeed × userScale` 调整，不改变 Spine animation playback timing。

## 数据与许可边界

项目自有源代码采用 [MIT 许可证](LICENSE)。第三方依赖与素材继续适用各自的许可，详见 [第三方声明](THIRD_PARTY_NOTICES.md)。

- 角色页面和资源只允许 `prts.wiki` 及其子域；下载器在每一次请求前强制校验主机，并做串行限速和本地缓存。
- `.atlas` 会被解析以发现真实 texture page，不假定只有一个 PNG。
- 二次下载会先用旧 manifest 校验缓存；哈希匹配则复用，损坏时仅重新下载对应文件。
- Spine runtime 的使用受 Esoteric Software Spine Runtimes License 约束。构建产物包含运行所需的 runtime，原始许可随安装包提供；运行或分发本程序前须满足其授权条件。

## 开发

```powershell
npm.cmd test
npm.cmd run check
npm.cmd run build
npm.cmd run verify
```

