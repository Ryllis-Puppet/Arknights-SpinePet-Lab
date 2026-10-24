# Status

## Technical Debt Convergence v2 / Stage 4 — Frozen

- Stage 4A archive commit：`7be60fef5dab91395bacfce79d633aa03d498375`；四小时 production 长测与 50 次真实 Session rebuild 均通过，没有 confirmed resource leak。性能结论保持 `B`：当前 RTX 4060 成本可接受、不阻断产品开发，不据此修改 PixiJS / Spine / 透明合成参数。
- Stage 4B interaction fix：`a0c7401`；Activity Area generation guard 使 FREE / NEARBY、DND、Drag、Session dispose 后的旧 Auto Move IPC 响应失效；Special Drag 的旧测试契约已改为当前冻结语义。
- Sit loop semantics fix：`b4b614fa1930c0dd5d0dd10b8f761eded0fe60cb`；原始 Sit 循环播放，legacy 至少保持 10 秒，v2.1 保留 30–60 秒决策周期，Sleep 最早在连续无交互 300 秒后触发。production 人工 Sit 验收已通过。
- 最终真实 Windows 人工验收：FREE/NEARBY、DND、Special Drag、角色/皮肤切换、Tray 隐藏/恢复全部 `PASS`。Desktop Control v1 与 Disturbance Policy v1 的剩余 Manual Acceptance 已完成。
- 真实 Tray Exit 使用 Main `43164`（创建于 2026-10-24 13:43:05 +08:00）；退出前当前 Renderer `78624`、GPU `80100`、Helper `88960`。用户从真实 Windows Tray 选择“退出 SpinePet”后，立即、T+51.7s（超过 30s）与 T+79.7s（超过 60s）检查均确认 Main/Renderer/GPU/Utility/Helper/launcher 全部退出，未使用强制清理。
- Scheduler 缺省仍为 `legacy`；v2.1 继续 opt-in。Stage 4A 的 Working Set 异常、Intel UHD 单 Engine 历史信号、未来 same-page renderer teardown 风险，以及真实持续 Helper 故障场景继续标记 `POTENTIAL / INCONCLUSIVE`，没有被本次 PASS 改写。
- 最终 `npm run verify` 已通过：35/35 test files、339/339 tests、strict TypeScript、production build、runtime recovery、全部 Electron/WebGL acceptance 与四段 Session switch。独立 closeout commit 使用 annotated tag `debt-convergence-v2-final`；本冻结不启动新产品功能。

## Technical Debt Convergence v2 / Stage 3 — Frozen

- Scope：`P1-1`（Scale / Special 事务竞态）与 `P2-1`（Special expand/restore 异常回滚）。
- Manual Acceptance：`Passed`
- Transaction seam commit：`6029c849c8dd69df90d7a20f59ab99a3c405af3b`
- Fix commit：`5abda1fd91f1a5d0d5a17053be34c8abc78551b0`
- Production Session rebuild remediation：`ece271d1bb58dbebd76951f447f68464b99ddd3e`
- Special terminal recovery remediation：`b624b36dafac7d098c9e44d5334f23569a5b532f`
- Renderer 在调用 scale IPC 前同步建立 pending lease；pending 与 active transition 都阻止 Special。响应必须同时通过 renderer revision、当前 Session 和 Main transaction ID 校验，失败时重新读取 Main committed scale，Session dispose 会使迟到响应失效。
- Main 的 `DesktopWindowTransactionGuard` 为 Scale 与 Special 提供单 Session 提交顺序。先取得所有权的事务保持有效：Scale 从 Main 接受请求一直持有到 renderer 明确完成视觉插值；Special 从 expand 持有到真实 normal bounds 恢复。Special 已有效开始时，后到 Scale 被安全拒绝；Scale 在途时 Special 保持待执行。
- 生产 Session 激活现在固定为先注册必要 Main IPC，再启动 Renderer；`desktop:request-auto-move` 的 register/request/remove 日志包含 Session revision 与 BrowserWindow ID。生产入口已真实完成“寰宇独奏 → 默认 → 寰宇独奏”双向 rebuild；新 Session 的首次 Auto Move 均发生在 handler register 之后。激活失败只有在旧角色重新完成 presentation 后才报告恢复；新旧两次激活都失败会明确提示并安全退出。
- Special expand 只有在窗口扩展 IPC 成功且 behavior revision 仍有效后才启动动画。普通 restore 最多尝试 2 次，耗尽后只允许一次基于同一 transaction ID 与可信 normal bounds 的 terminal recovery；成功时真实窗口、Main owner 与 Renderer transaction 同时回到 normal/idle。terminal recovery 仍失败时只请求一次当前模型 Session rebuild；无法重建时明确提示并安全退出，不无限重试、不把未恢复窗口谎报为 idle。Drag revision、Session dispose、旧 completion 与旧 recovery timer 均有失效检查。
- 完整 Windows `npm run verify` 已通过：35 test files / 329 tests、strict TypeScript、production build、2 acceptance files / 3 runtime tests，以及 player、默认 desktop、Special、非阿米娅与 session-switch Electron/WebGL acceptance。
- 隔离的真实 Electron IPC 故障注入已通过 `scale-delay / expand-before / expand-after / restore-before / restore-after / restore-fail-all`；新模式连续拒绝两次普通 restore，随后 terminal recovery 将真实 BrowserWindow 恢复为 `600×650`，Behavior `IDLE`、Renderer transaction `idle`，并允许后续 Scale。该入口仅允许 `verify-desktop --stage3-fault`，未加入产品菜单。
- 显式 `SPINEPET_SCHEDULER=v2.1` 的真实 Special acceptance 已通过；生产默认 Scheduler 仍为 `legacy`，Scheduler lane、时间参数、DND pending/grace 均未修改。
- 项目 owner 已完成最终 Windows 人工验收：Special 期间真实 Drag、普通状态 F11 隐藏/恢复且不抢焦点、Special 期间 F11 隐藏/恢复、生产角色/皮肤切换、连续 Restore 失败后的最终恢复全部通过。原 Windows 报告中的阶段性 `FAIL/BLOCKED` 作为问题发现历史保留，不覆盖或删除。Stage 3 正式冻结；生产默认 Scheduler 仍为 `legacy`，不进入 Stage 4。

## Technical Debt Convergence v2 / Stage 2 — Frozen

- Scope：`P1-2`
- Fix commit：`eb8d6d2`
- Manual Acceptance：`Passed`
- Windows A–F：`6/6 PASS`

- P1-2 根因已修复：旧 `WindowsFullscreenDetector` 在非主动 `error/exit` 后只清空 helper 并上报，既不重启也不清理最后的自动全屏状态；owner 的错误回调只解除启动等待，因此 `autoFullscreenDnd/fullscreenHidden` 会永久停在故障前的值。
- detector 现在具有 `STOPPED / HEALTHY / RECOVERING / DEGRADED` 生命周期。异常 `error/exit` 与同步 spawn failure 共用单一恢复入口；同一 generation 只安排一个 retry，旧 child 的 stdout/error/exit listener 与 buffer 会失效，退避固定为 `1s → 2s → 4s → 8s → 15s → 30s` 并以 30s 封顶。只有结构有效的真实采样才进入 HEALTHY 并重置连续失败计数，恢复后的 fullscreen true/false 仍须经过既有双采样稳定器。
- 连续 10s 没有有效采样时进入 DEGRADED，并只释放自动来源：`autoFullscreenDnd=false`、`fullscreenHidden=false`。grace 内保留最后可信状态以避免闪烁；`manualDnd` 与 `manualHidden` 均不修改，因此手动隐藏仍保持隐藏。恢复后由现有 Disturbance/Presence 路径重新 hide/show，没有绕过 `DesktopPresenceController`。
- fullscreen helper 已提升为 Electron App 级 `DesktopFullscreenOwner`，角色/皮肤 `DesktopSession` rebuild 只替换订阅，不重建 helper。stop/app exit 会先使 generation、retry timer 与旧 child callback 失效，再结束准确归属的 helper；晚到采样不能修改新 Session 或已销毁窗口。
- 新增 13 个 deterministic Vitest，使用 fake child、fake clock 与受控 timer 覆盖启动采样、stop、runtime exit、child error、error+exit 去重、spawn failure、退避/上限/重置、无效与迟到采样、10s 降级、manual source 保留、恢复 hide/show、Session 订阅替换及 App stop 残留进程防护。既有 fullscreen geometry/maximized 与双采样防抖继续通过。
- 完整非沙箱 Windows `npm run verify` 已通过：30 test files / 296 tests、strict TypeScript、production build、2 acceptance files / 3 runtime tests，以及全部 Electron/WebGL player、默认 desktop、Special、非阿米娅和四段 session-switch acceptance。
- 真实 Windows 故障注入使用 `SPINEPET_DEBUG_TIMING=1` 启动；日志同时给出本程序的 `helper pid` 与 `ownerPid`。每次终止前均用 `Win32_Process` 核对 PID、父子关系、`powershell.exe`、`-EncodedCommand` 与存活状态；A–F 六项真实 Windows 验收已经项目 owner 审核通过，Stage 2 正式冻结。
- 非阻断验证缺口：“持续故障超过 10 秒”的真实 Windows `DEGRADED` 场景为 `INCONCLUSIVE / NOT ACHIEVED`，未获得真实验收通过，不记为 `PASS`。

## Technical Debt Convergence v2 / Stage 1 — Frozen

- 生产 Scheduler 配置已按代码与启动脚本复核：`npm run spinepet` 不注入 Scheduler 环境变量，缺省仍为 `legacy`；只有显式 `SPINEPET_SCHEDULER=v2.1` 才运行 v2.1。本阶段未修改默认模式、profile 或任何 Scheduler 行为参数。
- P1-3 已定向修复：角色包 `manifest.json` 使用同目录唯一临时文件，完整写入并 `fsync` 文件内容后以 rename 原子提交。Windows replace 失败时不删除旧目标，只清理本事务临时文件，因此已有有效 manifest 保持不变。
- 损坏或不可信 manifest 会记录诊断并失去 cache-hit 资格；已有资源不会在缺少可信 size/SHA-256 时直接标记 valid，而是重新下载并通过 runtime、SHA-256、atlas page 与 Spine version 校验后再提交新 manifest。
- `DesktopModelSwitchTransaction.stop()` 现在取消在途 prepare；同一 `AbortSignal` 贯穿资源下载、runtime exercise、manifest validation 与最终提交。退出后的迟到 resolve/reject 统一归类为 `exiting`，不再 activate 新 Session、提交新角色或向已释放旧 Session 发送恢复请求。
- 完整非沙箱 Windows `npm run verify` 已通过：29 test files / 283 tests、strict TypeScript、production build、2 acceptance files / 3 runtime tests，以及全部 Electron/WebGL player、desktop、Special、非阿米娅和四段 session-switch acceptance。ModelIdentity、Position Store 与 single-session invariant 均通过既有回归。
- Stage 1 人工审核已完成并正式冻结。Stage 2 未修改角色包事务、Scheduler、Desktop Presence、DND、Session rebuild、Position/Home Anchor 或 Pixi/Spine runtime 的既有产品规则。

## Desktop Activity Area v1 — Frozen

- 右键菜单新增“活动范围 / 自由活动 / 附近活动”两项 radio；默认 FREE，选择作为全局用户偏好写入既有 `desktop-positions.json` schema v2，可跨重启与 DesktopSession rebuild 恢复。未实现 STATIONARY、暂停或主动动作菜单。
- 新增纯 `desktop-activity-area.ts`：FREE 保留既有基于角色主体的完整 workArea 范围；NEARBY 以 ModelIdentity 专属 Home Anchor X 为中心，半径严格为 `2 × 已缩放 Relax Interaction Body Width`，再与主显示器的角色安全区间求交。计算只使用 Electron logical px，不重复乘 userScale。
- Home Anchor 定义为正常窗口内 Relax 主体中心映射到桌面 world 坐标的点，而不是 BrowserWindow 左上角。成功 Manual Drag End 与显式 FREE→NEARBY 会更新；Auto Move、NEARBY→FREE、DND 与动画切换不会更新。位置与 Home Anchor 原子保存并按 `characterId + skinId + modelId` 隔离；旧 schema v1/v2 继续兼容。
- Scheduler v2.1 的 lane、权重、冷却和 Special eligibility 未改。renderer 只在 Scheduler 与 Disturbance Policy 已允许 Move 后向 Activity Area 请求合法方向；合法距离不足时保持 Relax，不启动 Move 动画。模式切换只取消当前 Auto Move，Sit/Sleep/Interact/Special 与 Manual Drag 规则不变。
- 新增 Activity Area、持久化并发与右键菜单回归；完整 `npm run verify` 已通过：27 test files / 267 tests、strict TypeScript、production build、全部 Electron/WebGL acceptance。
- 人工验收已通过并正式冻结：FREE 保持全工作区活动，NEARBY 限制在 Home Anchor 周围；拖拽与显式 FREE→NEARBY 正确更新 anchor，Auto Move 不产生 anchor 漂移；重启及角色/皮肤切换后按 ModelIdentity 恢复独立 anchor。DND、Drag、Sit/Sleep/Special、Desktop Presence、System Tray、尺寸与 150% DPI 行为均无回归。

## Desktop Control v1 — Frozen

- 新增 Electron App 级单例 Tray，生命周期独立于 `DesktopSession`。菜单严格为 `SpinePet / 显示或隐藏桌宠 / 退出 SpinePet`；使用项目自制的中性透明 PNG 图标，不打包 PRTS 游戏素材。角色/皮肤 rebuild 不销毁、不重建 Tray。
- `DesktopVisibilityState` 在进程内持有 `manualHidden` 与 `fullscreenHidden`，统一计算 `effectiveHidden = manualHidden || fullscreenHidden`。Tray 和 fullscreen detector 只更新来源；当前 `DesktopPresenceController` 是唯一执行 `BrowserWindow.hide/showInactive` 的组件。
- 手动隐藏不 dispose Session、不重载 Spine、不改 ModelIdentity/userScale/Position，也不进入 DND；恢复继续使用 `showInactive() -> setAlwaysOnTop(true)`、mouse passthrough 和 background throttling 的冻结逻辑。共享状态跨 Session rebuild 保留，并在新窗口 present 前生效，避免先显示再隐藏。
- 安全退出顺序固定为：标记 exiting、停止新 rebuild、quiesce active/pending Session 的 detector/IPC/controller、保存 active 角色位置、释放 pending/active Session、销毁 Tray、`app.quit()`。重复退出、退出期间异步 prepare/activate 回调和销毁窗口后的旧 Tray callback 均为幂等或失效。
- 新增 Tray、manual/fullscreen OR、Session 继承、hide 不 dispose、无焦点恢复/topmost、快速切换、退出顺序/位置保存/残留回调与 rebuild-stop 回归。完整 `npm run verify` 已通过：26 test files / 249 tests、strict TypeScript、production build、全部 Electron/WebGL acceptance；既有 Scheduler v2.1、DND、mouse passthrough、Special 动态窗口、150% DPI 与四次 session rebuild 均通过。
- 真实 Windows 人工验收已通过并正式冻结：Tray 隐藏/恢复保留 Session；角色/皮肤 rebuild 后仍只有一个当前 Renderer；真实 Tray Exit 后 Main、Renderer、GPU、Utility、PowerShell Helper 与 launcher 在超过 30 秒和 60 秒的复查中均为零残留，且未借助强制清理。暂停/继续自主活动仍明确留到 Desktop Control v1.1。

## Desktop Presence v1 — Frozen

- 新增独立 `DesktopPresenceController`，公开状态仅为 `VISIBLE / HIDDEN_FULLSCREEN`。它只操作当前 BrowserWindow 的 hide/show 生命周期、topmost 重申、background throttling 与 mouse passthrough 协调，不读取或重建 Spine/FSM/PRTS/identity/scale/position。
- Presence 复用 Disturbance Policy v1 的唯一 Windows fullscreen detector 与 `autoFullscreenDnd`；`effectiveDnd = manualDnd || autoFullscreenDnd` 继续约束行为，但 `shouldAutoHide = autoFullscreenDnd`，所以 manual DND 单独开启时窗口保持显示。
- 启动显示现在等待 detector 首个双采样稳定结果。fullscreen 中启动或 DesktopSession rebuild 会继承共享 fullscreen 状态并保持原生隐藏；普通启动仍使用冻结的 `show() -> setAlwaysOnTop(true)`，fullscreen 恢复使用 `showInactive() -> setAlwaysOnTop(true)`。
- hide/restore 幂等并带 revision/dispose/destroyed-window guard；快速重复通知、旧 session callback 与 restore 中重新进入 fullscreen 都不能留下错误可见窗口。隐藏不触发 close/destroy、位置保存、setBounds、renderer reload 或 Skeleton 重建。
- 隐藏前强制透明窗口 mouse passthrough，恢复时清除旧 pointer 命中后再等待 forwarded movement。隐藏时开启 Chromium background throttling，恢复显示前关闭；Special transaction/revision、expanded window 与 renderer 状态不被重启，若帧被暂停会在恢复后沿原时间线继续。
- 新增 Presence、启动稳定信号、manual/fullscreen source matrix 与 mouse suppression 回归；Behavior Scheduler v2.1、DND pending/post-grace 与既有 Electron/WebGL smoke 保持原断言。
- 完整 `npm run verify` 已通过：24 test files / 231 tests、strict TypeScript、production build、全部 Electron/WebGL acceptance；阿米娅与塑心 Special 分别完成 21.567s / 22.100s，动态窗口各 10 次无漂移，150% DPI、mouse passthrough、非阿米娅模型与四次 session rebuild 切换均通过。
- 人工验收已通过并正式冻结：真正 fullscreen 自动隐藏、退出后无焦点抢占恢复、普通最大化保持显示、manual DND 不隐藏、位置/尺寸/model identity/topmost 保持；隐藏期间 DesktopSession/Spine/Special transaction 不销毁或重播，恢复后的 Click、Drag、Interaction、Special、右键菜单与 Scheduler v2.1 行为均正常。验收还覆盖了角色及皮肤 session rebuild，未引入任何角色专用逻辑。

## Disturbance Policy v1 — Frozen

- 新增与 Behavior FSM 正交的 `DisturbanceMode = NORMAL | DND`。纯 `disturbance-policy.ts` 统一决定 Auto Move/Special eligibility 与当前 Auto Move cancellation；没有 `DND_SLEEP` 等组合状态，也没有把 DND 条件散落到 Rest Progression。
- DND 保留 Relax/Sit/Sleep、Interact、Manual Drag、菜单、尺寸与模型切换。进入 DND 时，当前 Auto Move 复用现有 `setMovement(0)`、FSM transition revision 与 position ownership 原地停止并回 Relax；已 committed 的 Interact/Special 不被打断，Special dynamic window 与 Special Drag 正常完成。
- 手动源来自右键 checked item“请勿打扰”，自动源来自前台真正 fullscreen；effective mode 为 `manualDnd || autoFullscreenDnd`，菜单 checked 只显示 manual source。同一个 `DisturbanceState` 跨 DesktopSession model rebuild 保留。
- Windows detector 独立在 `fullscreen-detector.ts`：系统 PowerShell helper 通过 User32 获取 foreground HWND、window rect、monitor bounds/workArea、primary/visibility/minimized/maximized 与 owner PID；`window≈monitor bounds` 才是 fullscreen，`window≈workArea` 为 maximized。轮询 750ms，进入/退出各需连续 2 次确认，8px tolerance，排除自身进程与非主显示器。
- v2.1 Special 到期且 DND 时保留同一个 rare-event clock 并设置 `specialPending`，不重抽 `nextSpecialAt`。DND 解除后 production 等待 15s、Debug Acceptance 等待 5s，再在 Menu/Drag/Session/Scale/Interact grace 均安全的 Relax 开始；completion 后才清 pending 并重新 schedule。
- Sit Opportunity、Sit cooldown、Sleep eligibility/chance/retry 与 Wake protection 没有加入 DND 判断，继续沿用 Scheduler v2.1 原参数与顺序。
- 新增 19 个 Vitest：Disturbance behavior matrix/source merge 9 个、fullscreen geometry/debounce 6 个、v2.1 gate/pending/grace 3 个、菜单 manual checked 1 个。Electron desktop acceptance 另增加 Auto Move 原地取消和 committed Special 不被 DND 中断的真实窗口断言。
- 未增加 npm dependency；使用 Node 内置 child process 与 Windows 自带 PowerShell/User32。完整自动验证及真实桌宠 DND 人工验收均已通过；DND、有效 Drag、Special Drag、Activity Area 与角色切换无回归，因此正式冻结。

## Behavior Scheduler v2.1 — Three-Lane Experiment

- v2 人工体验未通过：统一候选池让 inactivity 增长持续抬高 Sit，造成 Sit/Sleep 频繁并饿死 Special。失败版本保留在 checkpoint `2ef856f`，没有合入稳定 master，也没有删除。
- 启动选择统一为 `SPINEPET_SCHEDULER=legacy|v2|v2.1`；缺省仍为 `legacy`。旧 `SPINEPET_SCHEDULER_V2=1` 仅保留为 v2 兼容入口。
- v2.1 把自主行为拆成三个独立 lane：Normal Activity 只在 `STAY 65 / MOVE 35` 间决策；Special 使用独立 `nextSpecialAt` rare-event clock；Rest 使用一次性 `nextSitOpportunityAt`、Sit cooldown 与每次进入 SIT 只创建一次的 Scheduler 休息决策。循环 Sit completion 不参与调度。Special overdue 优先于 Sit opportunity。
- Production：Relax `8–18s`、Move cooldown `15s`、Special `150–300s`、Sit eligibility `180s` + opportunity `30–90s`、Sit `30–60s` + cooldown `90–180s`、Sleep eligibility `300s` + `35%` 单次机会 + retry `300s`、Wake Sit/Sleep protection `120/600s`。
- Debug Acceptance 是独立 profile，不由 production 乘比例生成：Relax `4–8s`、Special `25–45s`、Sit eligibility/opportunity `60s + 15–30s`、Sit `20–35s`、Sleep eligibility `180s`。算法、lane 与优先级和 production 完全相同。
- v2.1 继续复用 Scheduler interface、decision point、injected Clock/RNG 与 typed FSM decision；不直接操作动画、窗口、Pixi/Spine 或位置。Interaction v1/v1.1、Drag、Special runtime 与主 FSM 未修改。
- 新增 20 个 v2.1 纯策略测试；完整 `npm run verify` 已通过：21 test files / 196 tests、strict TypeScript、production build、全部 Electron/WebGL acceptance。人工 Debug Acceptance 会把行为 timeline 写入 `.cache/behavior-v2.1-timeline.log`。

- 稳定资源基线保持不变：阿米娅(医疗) `char_1037_amiya3`、塑心 `char_245_cello`、缄默德克萨斯 `char_1028_texas2` 的默认/基建 Spine 3.8.99 本地包均已缓存并通过大小、SHA-256、atlas pages 与版本校验；本轮未修改 PRTS 获取管线。
- Spine Debug Player 已完成：`debug` 直接读取本地 manifest，经受限 `spine-asset://model/` 协议向 renderer 提供 `.skel`、`.atlas` 与全部 texture pages；普通 Electron 窗口提供 animation 自动列表、duration、当前动画、loop、暂停、重播与 mixing 控制。
- 阿米娅真实 runtime 结果：Spine `3.8.99`；1 个 skin；259 bones；116 slots；83 mesh（64 weighted）；31 region；2 clipping；8 IK；18 transform constraints；包含 deform 与 draw-order timeline；无 two-color tint；slot blend mode 均为 normal。
- 自动枚举动画：`Default` 0.000s、`Interact` 4.000s、`Move` 3.000s、`Relax` 4.000s、`Sit` 4.667s、`Sleep` 4.667s。
- 自动验证：5 个测试文件、6 个测试通过；每个动画在 3.8 runtime 中完整执行一轮；隐藏 Electron/WebGL 对全部 6 个动画渲染 1,227 帧，0 runtime exception、0 WebGL error；严格 TypeScript 检查和生产构建通过。
- 人工视觉验收：阿米娅(医疗)的 `Default`、`Interact`、`Move`、`Relax`、`Sit`、`Sleep` 全部通过；未发现 mesh 爆炸、部件错位或消失、纹理偏移、clipping/draw-order/alpha 错误及严重 loop boundary 异常。
- 兼容修复：PRTS PNG 的物理尺寸与 atlas 坐标尺寸不一致（阿米娅 `448×448` / `672×672`）；renderer 按 atlas page size 规范化纹理后再构造 atlas，所有 region 成功加载。
- Windows desktop preview 已完成并作为独立入口：`npm.cmd run spinepet -- desktop "阿米娅(医疗)"`。它只读取并校验本地角色包，不触发网络下载；保留原 `debug` player，不隐藏或复用调试 UI 充当桌面模式。
- 桌面窗口当前为固定 `600×650` logical content area，`transparent: true`、`frame: false`、`backgroundColor: #00000000`、`alwaysOnTop: true`、不可调整尺寸、无阴影并跳过任务栏。角色使用 Spine 原素材绝对 `productionScale = 0.5`（`userScale = 1.0`），不进行自动 fit、bounds/身高归一化或角色特例；Relax 以距窗口底部 24 logical px 为 ground reference。
- Desktop renderer 保持 PixiJS 7.4.3 WebGL + `@pixi-spine/runtime-3.8@4.0.6` 与既有 atlas/texture normalization；HTML、body、stage、canvas 均为透明背景，WebGL context 实测 `alpha=true`、`premultipliedAlpha=true`，默认循环播放 `Relax`，无调试 UI。
- 当前机器 Windows 150% DPI 实测：`600×650` logical 对应 `900×975` backing pixels，renderer resolution 与 DPR 1.5 一致；75% / 100% / 125% 三档角色均未越过固定安全边界。
- 自动验证：6 个测试文件、7 个测试通过；严格 TypeScript 检查和生产构建通过；desktop smoke 捕获到 468,312 个全透明像素与 93,288 个可见像素，Relax 正常、0 runtime exception；原 debug player 仍完成 6 动画、1,227 帧、0 runtime/WebGL error。
- 人工视觉验收：阿米娅(医疗)的 `Relax` 已在真实 Windows 透明桌面窗口中通过；背景透明、角色显示、边缘、清晰度、裁切、尺寸与 debug player 动画一致性均获确认。
- 最小桌宠状态层已完成：仅包含 `IDLE / MOVE / INTERACT`，并通过独立映射层对应 `Relax / Move / Interact`。启动进入 `IDLE`；Interact 期间忽略自动移动和重复点击，Spine completion event 触发后才返回 `IDLE`，没有用固定时长猜测动画结束。
- 自动移动已接通真实 Electron 窗口：行为配置集中管理 idle/move 随机区间与 `90 px/s` 速度；主进程按实际时间增量移动，使用主显示器 `workArea` 和当前角色 Interaction Bounds 约束水平位置，到角色边缘即停止并通知 renderer 回到 `IDLE`。固定透明窗口留白可以移出屏幕；Windows 150% DPI 下额外保留 2 logical px 边界内缩。
- Move 朝向采用水平镜像：模型原始朝向用于向右，向左时镜像；角色仍使用全部动画联合边界的固定拟合，不改变窗口大小。点击可见 Spine 角色从 `IDLE` 或 `MOVE` 进入一次性 `INTERACT`，并立即停止窗口运动。
- desktop preload 只暴露开始/停止移动与边界完成通知；Debug Player、PRTS asset pipeline、Spine runtime、atlas normalization 与 skeleton loader 均未改动。
- 自动验证：6 个测试文件、12 个测试通过；严格 TypeScript 检查、生产构建、Debug Player 全 6 动画 1,227 帧 WebGL smoke、Desktop 真实窗口行为 smoke 全部通过。Desktop smoke 已验证 `IDLE → MOVE → INTERACT → IDLE`、Interact 非循环及 completion 回调、窗口水平位移与主显示器 workArea 边界、透明合成和 0 runtime exception。
- 人工验收发现并修复 Windows 150% DPI 移动回归：反复使用 `BrowserWindow.setPosition()` 会让透明无边框窗口的 content size 在坐标换算中逐步增长，使 Pixi ResizeObserver 重新拟合并表现为角色持续放大、向屏幕顶端越界。移动现改为每帧显式保持 `480×520` content bounds；回归 smoke 连续移动 1 秒并断言 content size 不变，连续两次实测均保持 `480×520` logical / `720×780` backing pixels。
- 第二轮人工视觉验收通过：Relax 启停自然；Move 与窗口水平移动同步且朝向正确；修复后角色尺寸保持恒定、移动保持水平、到屏幕边缘不会再因持续放大而让头部越界；点击可完整播放一次 Interact，完成后自然回到 Relax；未观察到跳动、闪烁、漂移或异常重置。
- 桌宠状态层已接入 `SIT / SLEEP`，并把 `SPECIAL` 定义为皮肤/模型相关的可选 capability；短空闲继续 `Relax ↔ Move`，较长 inactivity 进入 `SIT`，更长 inactivity 进入 `SLEEP`。点击 `SIT / SLEEP` 会重置 inactivity 并直接返回 `Relax`。
- 阿米娅(医疗)默认基建模型没有 `Special`；其 `Default` duration 为 `0.000s`，不作为桌宠行为，也不再作为 `Special` fallback。当前模型的行为调度器会直接禁用 `SPECIAL`，不播放任何替代动画。
- `Sit` 直接循环原始 Spine 动画，不再静止于末帧，也不挂 completion listener。每次进入 SIT 至少持续 10 秒，循环边界不派发状态事件、不刷新 inactivity、不重建 Scheduler deadline；legacy 在 10 秒后返回 Relax，同一段连续 inactivity 不会立即重入 Sit，v2.1 保留 30–60 秒休息决策与 cooldown，均不会一直保持到 Sleep。production Sleep 最早在连续 300 秒无用户交互后由 Scheduler 决定。`Sleep` 继续循环；`Interact` 与支持的 `Special` 继续使用 completion listener。
- 所有正式/人工验收行为参数集中在 `fsm.ts`；正式默认 Sit eligibility 为 `45s`、每次 Sit 最短 `10s`、Sleep eligibility 为 `300s`。Special cooldown `20s`、每次稳定空闲决策概率 `7%` 只在当前模型实际提供 `Special` 时生效。仅设置 `SPINEPET_DEBUG_TIMING=1` 时使用缩短的人工验收计时。
- 新增状态机与行为测试覆盖：`IDLE → SIT`、`SIT/IDLE → SLEEP`、Sit/Sleep 点击唤醒、inactivity 重置、原 `Relax / Move / Interact` 闭环、无 Special 时禁用调度，以及有 Special 模型的 `IDLE → SPECIAL → IDLE` 与优先级。真实 desktop smoke 验证当前阿米娅的五种可用行为、Special capability 缺失、150% DPI、移动与固定 `480×520` content size。
- optional Special 修正后的完整 `npm run verify` 已通过：6 个测试文件、21 个测试，strict TypeScript、production build、Debug Player 6 动画 1,227 帧 WebGL smoke、Desktop 五种可用行为/Special capability 缺失/透明合成/移动/content-size smoke 均成功；未继续开发范围外功能。
- 本轮仍未实现：复杂概率模型、拖拽、多显示器、托盘、设置、皮肤/多角色 UI、AI/聊天/语音和自动更新。
- 角色/皮肤/模型发现已通用化：`resolve` 只读取角色页与 live PRTS meta，输出标准 `Character → Skin → Model` descriptor；`fetch --skin/--model` 只下载所选模型。显式不存在的 skin/model 会失败，未指定 model 时优先真实基建模型，不猜资源路径。
- schema v2 模型包记录 skin/model identity、meta asset path、本地路径、Spine version、真实 animation name/duration 与 capability 状态；metadata-only descriptor 使用 unknown，skeleton 检查后使用 available/unavailable。行为核心不再维护另一份 animation 候选逻辑，`Default` 仍不产生 capability。
- live meta 实测：阿米娅(医疗)含「寰宇独奏/默认」两个 skin，均各有正面/背面/基建模型；只按需缓存了「寰宇独奏/基建」，第二次 fetch 为 3/3 SHA-256 cache hit。
- Special 真实样本：阿米娅(医疗)「寰宇独奏」基建，Spine 3.8.99；animations 为 `Default 0.000s / Interact 3.833s / Move 1.500s / Relax 4.000s / Sit 4.000s / Sleep 6.000s / Special 21.567s`。全动画 WebGL smoke 为 7 animations / 2,463 frames / 0 runtime errors。
- Special 桌面 smoke 已通过：真实 `Special` 非循环，duration 21.567s；播放中 IDLE/MOVE、Sit、Sleep 自动事件与点击均不能抢断，Spine completion 后返回 IDLE/Relax。透明合成、mesh/deform、固定 `480×520` logical content、Windows 150% DPI `720×780` backing pixels 与窗口移动尺寸回归均通过。
- 通用 Sit Pose Ground Correction 已实现：加载模型时使用隔离 Spine probe 自动计算 Relax 与 Sit 终态 bottom，按 `-(sitBottom - relaxBottom) × effectiveScale` 修正 display Y；0.15s Spine mix 期间使用当前 blended pose bottom 逐帧 ground lock。Skeleton、Sleep 及其他行为不受该规则影响。默认基建实测：阿米娅(医疗)约 `-54.247px`、塑心约 `-59.103px`、缄默德克萨斯约 `-56.395px`，三者 Relax→Sit 与 Sit→Relax 的采样 bottom 范围均为 `496.000..496.000`。
- 扩展后的自动验证为 9 个测试文件、34 个测试；`npm run verify` 覆盖默认阿米娅回归、「寰宇独奏」Special desktop smoke、固定 0.5 scale、Sit ground transition、透明/WebGL 与 Windows 150% DPI。当前停在三角色人工视觉验收节点，不继续开发范围外功能。
- 透明区域鼠标穿透已实现：窗口默认 mouse-ignore + `forward:true`；renderer 上报状态化 Interaction Bounds 与转发鼠标位置，main process 在主体命中时恢复鼠标事件、离开时立即重新穿透。Interaction Bounds 随 position、朝向、绝对 scale、Sit placement 和 BrowserWindow Move 更新；Special 强制使用 Relax 交互几何，不让大型特效扩大命中区域。
- Bounds 语义已拆分为当前绘制的 Render Bounds、固定 `480×520` 的 Window Bounds、角色主体 Interaction Bounds。自动测试现为 10 个测试文件、40 个测试；隐藏 Electron smoke 已验证 outside→ignore、inside→capture、真实 pointer click→Interact→completion→Relax、leave→ignore，以及 Windows 150% DPI。
- “透明区域鼠标穿透 + 角色主体交互区域”阶段已完成人工验收：角色主体点击可正常触发 Interact；透明区域可操作后方桌面与其他应用；角色边缘无明显抢占、闪烁或抖动；Interaction Bounds 在 Move、Sit、Sleep 中正确跟随；既有行为无明显回归。本阶段正式完成；拖拽、托盘、多显示器及其他产品功能保持暂停。
- Special 动态透明窗口已实现：Normal 始终为 `480×520` logical；Special 使用隔离 Spine probe 以 60fps 覆盖完整时间轴并计算真实 Render Bounds 四向 overflow，只在超界方向扩展 BrowserWindow content 与 Pixi render surface。角色仍固定 `productionScale=0.5`、`userScale=1.0`、`effectiveScale=0.5`，没有 fit 或常驻 scale 变化。
- 扩窗通过 DPI-safe `setContentBounds` 同时改变 content origin 与尺寸；renderer 使用对应原点补偿保持角色 desktop ground/world anchor 不变。Special completion 后按记录的 normal content bounds 精确恢复，未使用 `setPosition`，避免 Windows 150% DPI 累积换算误差。
- Interaction Bounds 继续复用 Relax 主体几何；扩窗只改变 Window/Render Bounds，外围 Special attachment、粒子和光效保持鼠标穿透。现有 Move/Sit/Sleep/Interact 优先级和 Special 不可抢断规则未改变。
- 真实泛化验证已通过：阿米娅(医疗)「寰宇独奏」Special `21.567s`，窗口 `480×520 → 622×520 → 480×520`；塑心「无我唯识」Special `22.100s`，窗口 `480×520 → 480×532 → 480×520`。两个模型均在 Windows 150% DPI 下连续 10 次往返保持 logical/backing size、角色 anchor、scale 与 Interaction Bounds 稳定。新增纯几何回归覆盖超界/不超界、四向扩展、桌面锚点守恒与 150% DPI 10 次复位。
- Special 动态窗口完成后的完整 `npm run verify` 已通过：11 个测试文件、44 个测试，strict TypeScript、production build、Debug Player、无 Special 的默认桌宠 smoke、真实「寰宇独奏」Special smoke 全部成功；随后「无我唯识」第二真实样本也单独通过同一桌面 smoke。当前停在人工视觉验收节点，不继续范围外功能。
- Special 动态窗口阶段人工视觉验收已正式通过并冻结：`productionScale=0.5` 全程不变，Special 不参与常驻 scale 计算，只由自身完整 animation Render Bounds 决定临时 Window Bounds；扩展与复位期间角色 ground/world anchor 不动，Interaction Bounds 不随外围特效扩张，completion 精确恢复 normal `480×520`，连续多次播放无 logical/physical size 或位置累积。塑心「无我唯识」第二真实皮肤已确认该机制不是阿米娅或单一方向的角色特例。
- Special 完整时间轴 bounds 在当前模型 renderer 初始化时由隔离 probe 以 60fps 只采样一次，结果缓存为会话内只读 `specialLocalBounds`；后续每次 Special 播放直接复用，不重复采样。模型/renderer 重新加载时会从真实 skeleton 重新分析，避免持久化陈旧 bounds。
- `userScale` 底层已收敛为三个产品档位：固定 `productionScale=0.5`，只支持 75%（小）、100%（中）、125%（大），所有视觉变换只使用 `effectiveScale=productionScale×userScale`；100% 继续严格等于已验收基线，不按角色、动画或 bounds 重新归一化。
- Normal Window Bounds 固定为最大档需要的 `600×650`，三档切换不再改变 content origin、BrowserWindow geometry 或 Pixi canvas；Interaction Bounds、Sit correction 与 Move 桌面位移速度分别随 `effectiveScale`、`effectiveScale` 和 `userScale` 同步，Spine 播放速度不变。该固定透明容器修复了放大时因窗口/画布重建出现的闪帧。
- 运行时入口改为角色主体上的鼠标右键原生功能菜单：“尺寸”子菜单提供小（75%）/ 中（100%）/ 大（125%）三个单选项；右键不触发 Interact，左键交互保持不变，鼠标滚轮不再控制尺寸，透明区域继续穿透。本轮不持久化，重启恢复 100%。为保护动态扩窗事务，Special 播放期间拒绝尺寸切换，完成后恢复。
- 自动回归现为 13 个测试文件、52 个测试；菜单模板单测覆盖三档文案、radio checked 与回调值。隐藏桌面 smoke 连续验证 `100→125→75→100` 的平滑中间帧，并执行 `75→125→100` 即时事务，覆盖固定 logical/backing geometry、anchor、FSM/animation revision、Interaction Bounds、Sit correction 与 150% Windows DPR 无重复倍率。
- 真实 Special 样本在 `userScale=1.25` 下连续 10 次通过：阿米娅(医疗)「寰宇独奏」普通窗口 `600×650`、Special 按当次真实 overflow 动态扩展、completion 恢复 `600×650`，全程 `effectiveScale=0.625`，ground/world anchor 与 Relax Interaction Bounds 不漂移；随后恢复 100%。
- 菜单缩放使用约 200ms 的连续 ease-out：每帧同步视觉 scale、Sit placement 与 Interaction Bounds，BrowserWindow 与 Pixi surface 全程保持 `600×650` / `900×975` 不变；Special 调度会等待正在进行的缩放事务完成。桌面窗口禁用 background throttling，保证失焦/遮挡时的动画与缩放节奏。
- 诊断回归先证明旧实现从 100% 放到 105% 会把 logical surface 从 `480×520` 改为 `504×546`；修复后 100%→125% 的放大过程至少产生 4 个单调中间帧，logical surface 始终为 `600×650`，FSM/animation revision 不变。当前停在右键菜单与放大无闪烁的人工视觉验收节点。
- “桌宠尺寸选择 + 右键功能菜单”阶段已完成人工视觉验收并正式冻结：`productionScale=0.5`；小/中/大固定为 75%/100%/125%，其中中（100%）为标准生产尺寸；右键角色打开功能菜单且不触发 Interact，左键 Interact 保持不变；鼠标滚轮不再控制尺寸；三档均使用约 200ms 平滑过渡和固定 `600×650` 普通透明窗口，不在缩放期间重建 BrowserWindow/Pixi Canvas；Special 继续沿用既有动态窗口扩展机制。本阶段完成后停止，不继续开发其他功能。
- 桌宠拖拽与位置记忆已实现：角色主体左键按下后以 `6 logical px` 区分 click/drag；阈值内松开仍进入 `Interact`，超过阈值后停止自动 Move、移动真实 BrowserWindow content bounds，松开不触发 Interact，并以 1.5s idle cooldown 回到正常行为。
- 拖拽全程使用 Electron/CSS logical screen coordinates，不乘 `devicePixelRatio`；固定 `productionScale=0.5`、当前 `userScale`、`600×650` content size、ground/world anchor 和 renderer Interaction Bounds 语义不变。拖拽期间仅临时强制窗口捕获鼠标，结束后恢复原有 Interaction Bounds 驱动的透明区域穿透；Special 状态在 renderer 与 main 两层拒绝拖拽。
- 最后位置按 character/skin/model 写入 Electron userData 的 `desktop-positions.json`。同一桌宠启动时优先恢复；缺失、损坏、非有限或越过当前主显示器 workArea 的位置会回退/按 Relax Interaction Bounds 夹回角色可见区域，透明容器本身允许部分越界。verify 模式不读取或写入用户位置；第一版没有多显示器迁移。
- 人工验收发现首版用完整 `600×650` 透明容器做拖拽 clamp，角色会在距屏幕边缘约一段透明留白处提前停止。现已统一改为 Interaction Bounds clamp：拖拽、后续自动 Move 和重启恢复都只要求角色主体完整留在 workArea，避免空气墙或 Move 将角色拉回。
- 自动回归现为 15 个测试文件、69 个测试；新增覆盖 click/drag threshold、drag 不产生 click、窗口 seam 更新与松开保持、透明容器越界而角色贴边、自动 Move 不拉回、位置保存/读取、损坏与越界恢复、三档 userScale、150% DPI logical delta、Interaction Bounds 及拖拽期间 mouse capture/结束后 passthrough。默认与真实 Special 隐藏 Electron smoke 均已通过三档真实窗口拖拽、Move→Drag→Relax cooldown、scale/content/DPI 不变、现有点击 Interact 与透明穿透，以及 Special 禁拖拽。
- “拖拽 + 位置记忆 + 角色主体边界”阶段已完成人工验收并正式冻结：click/drag 固定使用 `6 logical px` threshold；drag 暂停自动 Move 且不触发 Interact；松开保持位置并进入短暂 idle cooldown；位置按 character/skin/model 保存和恢复；越界恢复、手动拖拽与自动 Move 统一以角色 Interaction Bounds 夹取到主显示器 workArea，禁止再以整个透明 BrowserWindow 作为角色边界；Special 期间禁止拖拽；75%/100%/125% 与 Windows 150% DPI 均通过。本阶段完成后停止，不继续开发其他功能。

## Technical Debt Convergence v1

- 拖拽异常生命周期已收口为统一 cancel：覆盖未过阈值离窗、blur、页面隐藏/teardown、丢失 mouseup，以及 prepare/start/update/end IPC reject；取消会同步清理 renderer/main 手势状态、mouse capture 和自动行为暂停，下一次 click/drag 与 Relax/Move 调度均可恢复。
- 行为 transition 已增加 revision guard。旧 Interact animation completion、延迟 Special window promise/completion 与 drag 后到达的旧 callback 不再能修改新状态；既有 FSM 状态图、优先级、动画 timing 与视觉语义未改。
- 持久化身份改为 `ModelIdentity(characterId, skinId, modelId)`；位置文件升级为 schema v2。启动优先读取 stable-ID key，未命中时兼容读取 schema v1 display-name key、原子写入 v2，并保留旧数据。现有本地素材目录仍兼容原显示名路径，破坏性的目录迁移明确 deferred。
- 当前产品假设已显式化为“一个 Electron process 同时最多一个 active desktop session”。重复 session 会 fail fast；`DesktopSession` 统一持有窗口、controller 逆序清理、启动失败回滚与 cleanup error 上报，但不承载 movement/drag/Special/scale 算法。
- committed `userScale` 现在只由 main process 拥有；renderer 只保留 `displayUserScale`/`scaleTarget` 等视觉过渡状态。typed request/result 支持 Special 拒绝、IPC failure resync 与 renderer reload 同步；`productionScale=0.5` 和三档视觉结果不变。
- 测试已分层：普通 `npm test` 为 16 files / 105 tests，不依赖 Git ignored 游戏素材；真实素材 runtime 与 Electron smoke 位于 local acceptance 层，素材缺失时显式 skip 并打印 fetch 命令。新增塑心「无我唯识」基建真实 desktop smoke，覆盖 7 个动画、Interaction Bounds、三档 scale、Move/drag、Special 动态窗口与 150% DPI。
- 收敛后的完整 `npm run verify` 已通过：unit、strict TypeScript、production build、2 项 runtime acceptance、阿米娅 Debug Player/默认 desktop/Special desktop，以及塑心非阿米娅 desktop smoke 全部成功；未升级 Spine/Pixi/Electron，未加入新产品功能。

## Single-session Model Switch

- 右键菜单已扩展为“角色 / 皮肤 / 尺寸 / 退出”。“更换角色…”使用极简输入窗口接受任意 PRTS 中文角色名；皮肤列表来自当前角色实时 meta，没有硬编码产品 catalog，skin 内默认使用 meta 的基建/default model。
- `ModelSwitchRequest` 使用稳定 `characterId + skinId + modelId`。prepare 阶段保持旧桌宠存活，复用现有 PRTS resolve/download/cache/SHA-256/atlas/runtime validation；成功后才 dispose 旧 `DesktopSession` 并创建新 session。新 session boot 失败会重建旧 validated package。
- Special、Interact、Drag 期间明确拒绝切换；Relax/Move/Sit/Sleep 允许。prepare 期间暂停新的自动 behavior 和窗口 Move，失败后恢复；没有 renderer hot swap、复杂中断、pending switch、多窗口或多 session bus。
- committed `userScale` 由同一个 main-process owner 跨 session 保留。位置继续按 ModelIdentity schema v2 分离；新模型的 capabilities、Interaction/Render/Special bounds、Sit correction 与 movement geometry 全部由新 skeleton/session 重算。
- 普通 suite 新增 `desktop-switch.test.ts`，覆盖稳定请求、prepare failure 保活、prepare 成功后 dispose、single-session commit 顺序、并发串行、Drag/Interact/Special 拒绝、activation rollback 与 scale 保留。当前普通回归为 17 files / 116 tests。
- 新增真实 `verify-switch` acceptance：阿米娅(医疗)默认 → 塑心「无我唯识」→ 阿米娅默认 → 缄默德克萨斯默认 → 阿米娅「寰宇独奏」全部完成 session rebuild；每次保持 125% committed scale，并验证无 Special/有 Special capability 随新 skeleton 刷新。产品路径没有角色专用 runtime 分支；角色名只存在于 acceptance sequence。

## Special Drag

- Special 播放期间现在允许使用既有 `6 logical px` 手势阈值拖动角色；短点击不触发 Interact，拖拽不切换 FSM state、不重播或中断 Special animation。
- 拖动 expanded Special window 时同步平移事务保存的 normal content/window bounds；completion 在新位置恢复固定 `600×650`，模型位置持久化保存 normal origin。动画若在手势中完成，会等待 drag end/cancel 后再 restore，避免迟到 update 把扩窗重新写回。
- Interaction Bounds 仍复用 Relax 主体区域，外围特效保持鼠标穿透；workArea clamp 仍只约束角色主体。`productionScale`、committed `userScale`、DPR、Special overflow 与单 session 规则均未改变。
- 新增 2 个普通回归，当前为 17 files / 118 tests；真实阿米娅「寰宇独奏」smoke 在 Special 中完成 20 logical px drag，验证状态仍为 Special、结束后新位置 normal restore，以及后续 9 次 Special 循环无尺寸/位置漂移。

## Stage Freeze — 通用角色 / 皮肤切换 + DesktopSession rebuild + Special 可拖拽

- 本阶段已完成人工验收并正式冻结；稳定代码基线为 `5f24622`。阿米娅(医疗)、塑心、缄默德克萨斯及其已验收皮肤均走同一通用模型发现、校验与 session rebuild 路径，不存在角色专用 runtime 分支。
- 角色/皮肤切换固定为 `prepare → validate → dispose old DesktopSession → boot new DesktopSession`。prepare 失败时旧 session 继续存活；新 session boot 失败时用已校验的旧 package 回滚。禁止 renderer hot swap，并始终保持 single-session invariant。
- `ModelIdentity = characterId + skinId + modelId`；Position Store 使用 schema v2 按模型隔离位置并兼容 v1 无损迁移。`productionScale=0.5`，用户档位固定为 75% / 100% / 125%，committed scale 由 main process 单一持有并跨 session rebuild 保留，不做角色尺寸归一化。
- capability 每次从当前 skeleton 重新推导；`Default` 不是桌宠行为，`Special` 是可选能力。切换后 capabilities、Render / Interaction / Special bounds、Sit correction 和 movement geometry 全部从新模型重新计算。
- Special 与拖拽采用正交状态：`Behavior=SPECIAL`、`Placement=DRAGGING`、`Window=SPECIAL_EXPANDED`、`Session=RUNNING` 可以同时成立。Special 不再表示桌宠整体不可操作，但 Special 期间仍禁止角色/皮肤 session 切换。
- 冻结后的手势规则：Special 内短左键点击不触发 Interact、不打断也不新建 Special；越过 `6 logical px` 才进入拖拽。拖拽期间 Special 时间轴连续播放，不暂停、不重播、不切换行为状态，动态扩展窗口随鼠标移动。
- 若拖拽先结束，位置保持且 Special 继续，completion 在新位置恢复 normal window；若 Special 先完成，则等待当前 drag end/cancel 后再在新位置恢复。normal origin 被持久化，禁止回弹、重播、累积漂移；既有 cancel、transition revision 与 stale callback guard 保持有效。
- 本冻结阶段保留所有既有交互：Relax/Move/Interact/Sit/Sleep、右键菜单、三档缩放、透明穿透、Interaction Bounds clamp、位置恢复和动态 Special bounds 均不改变。下一阶段功能不在本次收尾范围内。
- 冻结收尾的完整 `npm run verify` 已通过：17 files / 118 tests、strict TypeScript、production build、runtime acceptance、阿米娅 Debug Player/默认 desktop/Special desktop、塑心非阿米娅 Special desktop，以及通用角色/皮肤切换序列全部成功。

## Interaction v1 — Drag Presentation & Behavior Preservation

- 新增薄 `Presentation Resolver`，输入 Behavior、Placement、EMA drag velocity、当前 presentation/facing 与当前模型 animation catalog，只输出应显示的 animation/facing；它不是第二套 FSM，也没有 `DRAG_*` 组合行为状态。
- `Relax / Move` 在 Dragging 时使用 `70 / 35 logical px/s` Move enter/exit hysteresis，并要求水平速度大于纵向 `1.25×`；EMA 时间常数为 75ms，因此按住停止后会很快回到 Relax presentation。反向水平速度达到 `110 logical px/s` 才切 facing，单纯 flip 不重新 set Move animation。
- Manual Drag 越过 6px 手势阈值后由 main process 停止 Auto Move，成为唯一 BrowserWindow position writer。Drag end 不恢复旧路径；当前 Behavior 为 Relax/Move 时落到 Relax + 1.5s cooldown，之后 Scheduler 才重新决策。
- Interact、Sit、Sleep、Special 都是 committed behavior：Drag 不暂停、不重播、不覆盖 animation。Interact completion 可在 Dragging 中独立回到 Relax 而不结束 placement；Sit/Sleep 松手后保持原状态；Special 继续使用既有 completion/restore sequencing。
- Dragging 中忽略右键菜单，并拒绝 scale/model mutation；原 click/drag threshold、mouse passthrough、三档 scale、150% DPI、Sit ground correction、position persistence、session rebuild 与 Special 动态窗口规则保持不变。没有角色专用 production 逻辑。
- 完整 `npm run verify` 已通过：18 files / 138 tests（本轮新增 20 tests）、strict TypeScript、production build、2 项 runtime acceptance、阿米娅 Debug Player/默认 desktop/Special desktop、塑心非阿米娅 desktop 与通用 session-switch sequence 全部成功；Electron smoke 额外验证 Interact completion 不取消 Drag、Sit/Sleep drag end 保持 committed behavior。
- Drag pointer update 改为 latest-wins coalescing：最多一个 main-process window update 在途，期间的 mousemove 只保留最新 screen point，完成后直接追到最新位置，不再把所有过时坐标排成 IPC 队列。drag end 会丢弃中间 pending point、等待当前 update 收束，再以最终 cursor position 提交，避免迟到更新覆盖终点。普通回归增加 1 项并发时序测试，当前为 18 files / 139 tests。
- 修复 Windows 上桌宠进程正常、renderer/WebGL 已完成加载但窗口未显示在桌面前景的问题：隐藏窗口 `show()` 后重新执行 `setAlwaysOnTop(true)`，不再依赖创建时对尚未显示窗口设置的置顶状态。隐藏 Electron smoke 不再把 `isAlwaysOnTop()` 当作可见窗口的有效探针；显示顺序由独立回归测试锁定。
- 修复后的完整 `npm run verify` 已通过：18 files / 140 tests、strict TypeScript、production build、runtime acceptance、阿米娅 Debug Player/默认 desktop/Special desktop、塑心非阿米娅 desktop 与通用 session-switch sequence 全部成功。

## Stage Freeze — Interaction v1 + Drag latest-wins + Windows topmost lifecycle fix

- 本阶段已完成人工验收并正式冻结；最终稳定代码基线为 `c3b47e8`，由 Interaction v1 `3d57dd2b4b766fb5706e91f0232a9f3b08408db0`、Drag latest-wins `926570fb9304be8252fdfb4fda7280a8a94ea042` 与 Windows topmost lifecycle fix `c3b47e8` 组成。
- 三层语义正式固定：Behavior 是 committed `IDLE / MOVE / INTERACT / SIT / SLEEP / SPECIAL`；Placement 独立表示手动拖拽生命周期；Presentation 只解析当前应显示的 animation 与 facing。Drag 属于 Placement，不新增 Behavior state，也不创建组合 FSM state。
- `Relax / Move` 在横向 Manual Drag 时可由 Presentation Resolver 选择 Move presentation；`Interact / Sit / Sleep / Special` 在 Drag 中保持自身 committed animation，不暂停、不重播、不被 Move presentation 覆盖。
- Manual Drag 越过阈值后立即成为 BrowserWindow position 的唯一 writer，Auto Move 同步停止并永久放弃旧路径；Drag end 不恢复被接管的 Auto Move，只允许既有 Scheduler 在 cooldown 后重新作出新决策。
- Drag position IPC 固定采用 latest-wins：任意时刻最多一笔窗口更新在途；期间的 mousemove 只覆盖单个最新目标，不排队历史位置；mouseup 丢弃中间 pending point、等待在途更新收束，并始终以最终鼠标位置提交终点。
- Windows 生命周期规则固定为：BrowserWindow 创建时保留 `alwaysOnTop: true`，正式显示路径执行 `show()` 后立即再次 `setAlwaysOnTop(true)`。隐藏窗口的 `isAlwaysOnTop()` 不作为可见层级验收依据。
- 冻结基线完整验证为 18 test files / 140 tests，并通过 strict TypeScript、production build、Electron/WebGL acceptance 与 Windows 150% DPI。后续阶段不得在本冻结中顺带加入新的点击、悬停、长按、Scheduler、桌面感知或窗口能力，也不得借机大改 renderer/FSM。

## Interaction v1.1 — State-aware Click Policy

- 新增纯 `click-policy.ts`，Click 仍不是 Behavior。Relax/Auto Move 在 capability 可用时进入 Interact；Auto Move 总会先停止位置 writer 并放弃旧路线；Interact/Special 点击不重播、不打断；Sit/Sleep 点击只回 Relax。
- 有效主体 Click 统一刷新 activity timestamp，包括被 committed behavior 拒绝的 Interact/Special 点击。Sit/Sleep Wake 因此从新的 inactivity 起点重新调度，不会沿用旧 idle 时间立即再次 Sit/Sleep；透明区域和右键规则未改。
- Sit→Relax 继续使用现有 mix 期间逐帧 ground lock，真实 Electron smoke 的 ground bottom 全程保持在 626 logical px；Sleep→Relax 没有新增角色或 Sleep 专用 offset，并保持 scale/local anchor。
- Interact capability 现在按当前 skeleton 可选；缺少时 Relax 保持 Relax，Auto Move 停止并回 Relax，不存在角色名分支。所有实际 Behavior 变化仍走统一 transition revision，旧 Move timer/completion 无法恢复旧路径。
- 普通测试新增 Click Policy、无 Interact capability 与四种 committed behavior 的 click/drag discrimination 覆盖；真实 desktop acceptance 新增 Auto Move ownership、repeat click TrackEntry/listener/timeline、activity reset、Sit ground 与 Sleep wake 断言。
- 完整验证为 19 test files / 156 tests，并通过 strict TypeScript、production build、2 项 runtime acceptance、阿米娅 Player/默认 desktop/Special desktop、塑心非阿米娅 desktop 与通用 session-switch sequence；150% DPI 与 75% / 100% / 125% 三档 ground geometry 均通过。

## Stage Freeze — Interaction v1.1 State-aware Click Policy

- Interaction v1.1 已完成人工视觉验收并正式冻结；功能代码基线为 `17e9088cd898075381d44e4f76b22ed9e44cba8b`。
- 正式 Click Policy 固定为：Relax→Interact；Auto Move→停止并作废旧自动路线→Interact，无 Interact capability 时回 Relax；Interact→保持当前 Interact；Sit/Sleep→Relax；Special→保持当前 Special。
- 所有有效角色主体 Click 均刷新 `lastActivityAt`。透明区域不计 activity，右键菜单维持既有规则。
- Click 只在既有 `6 logical px` drag threshold 内完成 mouseup 后形成；一旦越过阈值只产生 Drag。Sit/Sleep Drag 不起身或唤醒，Special Drag 继续采用已冻结的可拖拽与动态窗口规则。
- 冻结验收基线为 19 test files / 156 tests、strict TypeScript、production build、全部 Electron/WebGL acceptance 与人工视觉验收通过。Behavior Scheduler v2 及其他新功能不属于本冻结范围。

