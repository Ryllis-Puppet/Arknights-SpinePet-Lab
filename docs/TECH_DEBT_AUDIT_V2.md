# Architecture & Technical Debt Audit v2

- 审计日期：2026-10-21（Asia/Shanghai）
- 审计对象：`b64c256b2e6fb63211c62306f385ec55e4a88d22`（`feature/behavior-scheduler-v2`）
- 上次审计基线：`1f61786094e5078cc7068fe3e958e5e26e643a6f`（2026-10-04，`docs: record technical debt audit`）
- 收敛记录：`ee50d70e2596c696e171554f8754f90ef6e97030`（`docs: record debt convergence v1`）
- 比较范围：`git diff 1f61786...HEAD`，共 59 个文件，约 `+8146/-420`。
- 工作树：审计开始与 `verify` 完成后均为 clean；无 upstream remote 配置。

本报告只做取证、分级和建议，没有修改正式功能代码、Scheduler 行为、资源格式或技术栈。

## 1. 结论

建议选择 **B：先修复少量 P1，再继续叠加高交叉度功能**。

- 没有发现 P0，也没有证据表明当前已验收主路径不可用。
- 完整 `npm run verify` 通过，现有单会话、稳定 ModelIdentity、revision guard、可见性 OR 合并和大部分资源清理仍然有效。
- 发现 3 个范围可控的 P1：缩放提交与 Special 启动存在 TOCTOU 窗口；全屏探测 helper 异常退出后不会恢复；退出与角色包准备交叉时 manifest 不是原子提交且下载任务不受退出事务管理。
- 上次审计的 `main.ts` / `desktop-renderer.ts` 职责集中仍未完成收敛，并随着后续阶段增长；这是延续债务，不是本轮伪装成“新发现”的问题。
- Windows 空闲/隐藏 GPU、长时间资源曲线和真实 Tray/焦点/全屏交叉没有在本轮完成性能验收；本报告只给出测量计划，不宣称已通过。

下一阶段不是被 P0 阻断；但在新增更多窗口、输入或异步状态组合前，建议先修 P1-1～P1-3。旧的结构性 P1 可分阶段处理，不应借本轮结论发动大规模重构。

## 2. 基线、冻结状态与验证结果

### 2.1 Git 与阶段基线

| 项目 | 结果 |
| --- | --- |
| 当前分支 | `feature/behavior-scheduler-v2` |
| 当前提交 | `b64c256 feat: add desktop control and activity areas` |
| `master` | `63ea3ff docs: freeze interaction v1.1 click policy` |
| Working tree | clean |
| 上次审计提交 | `1f61786` |
| 上次收敛记录 | `ee50d70`，写入 `docs/TECH_DEBT_AUDIT.md:242-288` |

仓库中明确标记为 Frozen 的阶段：

- Desktop Activity Area v1（`STATUS.md:3-10`、`DECISIONS.md:151-155`）。
- Desktop Presence v1（`STATUS.md:21-30`、`DECISIONS.md:129-131`）。
- 通用角色/皮肤切换、DesktopSession rebuild、Special Drag（`STATUS.md:138-148`）。
- Interaction v1 与 v1.1（`STATUS.md:162-186`、`DECISIONS.md:157-177`）。

仓库文档与本轮任务前提存在一处需要澄清的状态差异：

- `STATUS.md:12-19` 仍把 Desktop Control v1 标为 **Awaiting Manual Acceptance**。
- `STATUS.md:32-41` 仍把 Disturbance Policy v1 标为 **Awaiting Manual Acceptance**。
- `STATUS.md:43-51` 与 `DECISIONS.md:189-197` 仍把 Behavior Scheduler v2.1 标为 Experiment，且 `src/main/scheduler-mode.ts:8-16` 证明缺省仍为 `legacy`。
- 本轮用户前提称这些阶段已经完成人工验收。审计不能替用户补写验收记录，因此按“实现已存在、仓库冻结元数据尚未同步”处理，见 P2-4。

### 2.2 `npm run verify`

在受限沙箱内第一次执行时，8 个 position-store 测试因 Windows 沙箱禁止系统临时目录中的 `rename(.tmp, target)` 而失败；这是执行环境权限失败，不是产品断言失败。随后在正常 Windows 执行环境用同一命令重跑，结果为通过：

- Vitest：27 files / 267 tests 全部通过。
- TypeScript：main 与 renderer strict check 通过。
- Vite production build：通过；共享 `index` chunk 607.70 kB，仍有大于 500 kB 告警。
- Local runtime acceptance：1 file / 2 tests 通过。
- Debug Player：阿米娅默认模型，6 animations / 1,227 rendered frames / 0 runtime errors。
- Desktop：阿米娅默认模型通过透明、DPI、行为、拖拽、DND、三档缩放与 mouse passthrough。
- Special：阿米娅「寰宇独奏」21.567s，10 次动态扩窗/恢复及 Special Drag 通过。
- 非阿米娅：塑心「无我唯识」Special 22.100s，10 次动态扩窗/恢复通过。
- Switch：阿米娅默认 → 塑心 → 阿米娅默认 → 缄默德克萨斯 → 阿米娅特殊皮肤，single-session、125% committed scale 与 capability refresh 通过。

`verify` 成功只证明这些脚本覆盖的路径；它不等价于真实可见桌面、Tray、焦点、前台全屏、进程退出和 GPU/CPU 长稳态验收。

## 3. 架构现状

### 3.1 所有权检查

| 关注点 | 当前 owner 与证据 | 判断 |
| --- | --- | --- |
| DesktopSession 生命周期 | `DesktopSession` 获取单实例 lease、持有窗口、逆序释放 controller，并在窗口关闭或 abort 时释放（`src/main/desktop-session.ts:39-109`） | 清晰；未发现第二个 active session |
| Tray 生命周期 | `DesktopTrayController` 在 `openSwitchableDesktopPreview` 外层创建并跨 session 保留（`src/main/main.ts:1337-1361`）；不缓存窗口引用 | 正确属于 App 生命周期 |
| 窗口显隐 | `DesktopVisibilityState` 合并 manual/fullscreen；只有 `DesktopPresenceController` 调用 `hide/show/showInactive`（`src/main/desktop-presence.ts:11-134`） | 单一执行 owner 成立 |
| DND | 纯 `evaluateDisturbancePolicy` 只决定 Auto Move/Special 与当前 Auto Move 取消（`src/main/disturbance-policy.ts:17-48`） | 没有侵入 Rest/Drag/Scale/Session |
| Activity Area | main 仅在 Auto Move 请求与逐帧移动时查询范围（`src/main/main.ts:1024-1095`） | 只约束自主 Move；手动 Drag/Special 未被夹入该策略 |
| Scheduler | v2/v2.1 输出 typed decision，renderer 负责把 decision 映射到 FSM；不直接调用窗口/Pixi/Spine | 时间调度职责独立 |
| Behavior FSM | committed `PetState` 在 renderer；`fsm.ts` 是纯转移；Scheduler 内部 behavior 副本只用于 deadline，并由 `onEnterBehavior` 同步（`src/renderer/desktop-renderer.ts:899-977`） | 未发现第二个可独立提交 Behavior 的 owner |
| Scale | main 的 `CommittedUserScale` 是 committed owner；renderer 仅持有 target/display transition（`src/main/desktop-scale.ts:35-67`、`src/renderer/desktop-renderer.ts:475-478`） | 上次 P1-3 的双 owner 已解决；仍有事务竞态，见 P1-1 |
| IPC | sender 与主要 payload 均校验；固定 channel 仍为 process-global，但 single-session guard 和先 dispose 后 activate 保证当前产品不重叠 | 当前约束内无双重权威；不支持未来多窗口 |

### 3.2 模块深度与耦合

`DesktopSession`、Presence、DND、Activity Area、Scale owner、Tray 和 Exit controller 都形成了较小且可单测的接口，较上次审计有真实改善。但两个组合根仍然偏浅：

- `src/main/main.ts` 从上次审计基线约 1,469 行增长到 2,535 行；生产 session 装配位于 `:1321-1759`，verify-only 另有一套相似装配与约 580 行断言（`:1761-2477`）。
- `src/renderer/desktop-renderer.ts` 从约 1,472 行增长到 2,047 行；一个 `boot()` 闭包同时持有 Behavior、Placement、Special、scale、input、timer、Pixi 和验证接口（`:400-1853`）。

这仍是上次 P1-1/P1-2/P1-4 的延续：已有内部 seam，但顶层调用者仍需知道安装顺序和多个跨层事务。它是维护风险，不是当前行为失败的证据。

## 4. 与上次审计的逐项对比

| 上次项目 | v2 结论 | 证据/说明 |
| --- | --- | --- |
| P1-1 main 入口职责过多 | **部分解决，仍延续且规模增长** | 有 `DesktopSession`/Exit/Tray 等模块；但生产装配与 acceptance driver 仍共址，见 P1-4 |
| P1-2 renderer 职责过多 | **部分解决，仍延续且规模增长** | revision/drag/policy 已抽取；运行事务仍集中在一个 `boot()`，见 P1-4 |
| P1-3 committed scale 双 owner | **已解决，不重复列债** | main 单一 committed owner；renderer target/display 有明确视觉语义 |
| P1-4 geometry/transaction 分散 | **deferred** | bounds 语义仍清楚；Special 跨进程事务与 placementArea 重复仍在 |
| P1-5 stale completion | **已解决，不重复列债** | `TransitionRevision` 覆盖 Move/Interact/Special completion |
| P1-6 drag 异常取消 | **已解决，不重复列债** | `DesktopDragLifecycle.cancelGesture` 与 reject 测试齐全 |
| P1-7 process-global single-model 路由 | **按当前 single-session 产品约束解决** | guard fail-fast；多窗口仍明确不支持，不在当前债务范围 |
| P1-8 identity 与测试分层 | **主体解决；缓存目录迁移 deferred** | Position schema v2 与 ModelIdentity 隔离、非阿米娅 smoke 已有；本地目录仍用显示名 |
| P2-1 atlas loader 重复 | **未解决，延续** | `debug-renderer.ts:296-346` 与 `desktop-renderer.ts:1857-1902` |
| P2-2 renderer teardown | **未解决，延续** | subscription/ResizeObserver/ticker 没有统一显式 dispose |
| P2-3 旧 renderer 入口 | **未解决，延续** | `src/renderer/index.html`、`renderer.ts` 仍进入 Vite build |
| P2-4 production 内 test hooks | **未解决，延续** | `window.spineDesktop` 与 `verify-*` 仍在正式 bundle/入口 |
| P2-5 build/quality 噪声 | **未解决，延续** | `verify` 多次 build；607.70 kB warning；无 lint/no-unused 门槛 |
| P2-6 错误可诊断性/rollback | **部分未解决，延续** | renderer async error 仍主要写入内存数组；Special IPC failure 无 rollback，见 P2-1 |

## 5. P0 / P1 / P2 问题清单

### P0

无。

### P1-1 — CONFIRMED — 用户缩放提交与 Special 启动存在 TOCTOU

- **位置与证据**：renderer 只在缩放 IPC 前检查 `state/isDragActive`，然后等待 main 提交；`scaleAnimation` 要到响应后才赋值（`src/renderer/desktop-renderer.ts:1090-1117,1161-1177`）。Scheduler 的阻塞条件只读取 `scaleAnimation !== undefined`（`:651-676,738-758`）。main 又只在 Special window 已经 expanded 时拒绝 scale（`src/main/main.ts:797-843`）。Special 会在 `beginSpecial` 开始时按当时 scale 采样 overflow（`src/renderer/desktop-renderer.ts:792-821`）。
- **失败路径**：用户选择新尺寸 → `set-user-scale` IPC 在途但 `scaleAnimation` 尚未建立 → 到期 Special 进入并按旧视觉 scale 计算扩窗 → scale IPC 返回并在 `SPECIAL` 中启动插值。
- **用户影响/触发条件**：极窄但真实的菜单缩放与 rare-event Special 同时发生；可能造成 Special 裁切、窗口 overflow 与模型 scale 不一致、恢复 anchor/interaction bounds 抖动。
- **建议**：缩放请求发出前就建立 `scalePending`/revision；Special eligibility 同时检查 pending 与 active。main 的 scale/Special transaction 使用同一 session revision 或互斥提交点，响应后再次核对 Behavior revision，不修改三档数值或 Scheduler 策略。
- **回归测试**：用 deferred `setUserScale` 响应固定时序，响应前让 Special 到期，断言 Special 保持 pending；响应并完成 scale 后才开始 Special。再加真实 Electron 测试，验证动态窗口按最终 scale 计算且恢复无漂移。
- **复杂度**：中；影响 renderer scale transaction、Special gate 和少量 IPC snapshot，不需要重写 FSM。

### P1-2 — CONFIRMED — 全屏探测 helper 异常退出后不会自恢复

- **位置与证据**：`WindowsFullscreenDetector` 在 child `exit` 时只清空 `#helper` 并报告错误，没有重启或 fail-safe 状态（`src/main/fullscreen-detector.ts:83-125`）；owner 的 `onError` 只写 debug warning 并 settle 首次启动（`src/main/main.ts:907-968`）。
- **复现步骤**：启动桌宠，定位其 PowerShell fullscreen probe 子进程并结束；之后进入/退出主显示器 fullscreen。`autoFullscreenDnd` 与 `fullscreenHidden` 将停在 helper 退出前的值。
- **用户影响/触发条件**：helper 被系统/安全软件结束、PowerShell 异常退出或脚本错误时；若旧值为 false，fullscreen 不再自动隐藏且 DND 不生效；若旧值为 true，桌宠可能持续隐藏/DND。
- **建议**：为非主动 stop 的 `error/exit` 增加有界退避重启；重启期间选择明确 fail-safe，并在 dispose/revision 后禁止旧 child 回调复活 detector。
- **回归测试**：fake child 发出 runtime `exit`，断言只重启一次、恢复采样、stop 后不重启；真实 Windows 再杀 helper 验证 Presence/DND 恢复。
- **复杂度**：中；影响 fullscreen adapter，不改变 DND 或 Presence 规则。

### P1-3 — CONFIRMED — 退出事务不拥有在途角色准备，manifest 提交不是原子操作

- **位置与证据**：退出只把 switch transaction 标记 stopped；在途 `prepare()` 仍要自然返回后才检查停止（`src/main/desktop-switch.ts:57-84`、`src/main/main.ts:1364-1382`）。Exit controller 随后保存/释放并调用 `app.quit()`（`src/main/desktop-exit.ts:24-48`、`src/main/main.ts:1340-1352`）。下载的资源文件使用 temp+rename（`src/main/fetcher.ts:56-61`），但最终 `manifest.json` 直接 `writeFile`（`src/main/package-manager.ts:170-177`）；下次读取遇到截断 JSON 会作为非 `ENOENT` 直接失败（`:99-104`）。
- **失败路径**：角色切换正在下载/验证 → Tray 退出 → app 退出时 `downloadCharacter` 恰好写 manifest → 文件可能截断；下次切到该模型时 JSON parse 失败，准备不会自动重建。
- **用户影响/触发条件**：退出命中 manifest 写入窗口或进程被强制结束；该角色包持续不可用，通常需要手工删除损坏 manifest 后重新 fetch。
- **建议**：manifest 也用同目录唯一临时文件、flush（按需要）与 rename 原子提交；把 `AbortSignal` 或 prepare-job handle 纳入 switch/exit transaction，退出时停止网络与后续 commit，并清理自己的临时文件。不要删除已验证缓存。
- **回归测试**：在 manifest write 前后设置 barrier，触发 exit/abort，验证旧 manifest 仍可读或新 manifest 完整；损坏 JSON 应可隔离并重建。增加真实下载 adapter 测试，而不是只用 deferred fake Promise。
- **复杂度**：中；影响 fetch/package commit 与 switch/exit 协作，不涉及资源格式变化。

### P1-4 — IMPROVEMENT — 上次的两个组合根仍然偏浅（延续项，非新债）

- **位置与证据**：`src/main/main.ts:1321-1759,1761-2477`；`src/renderer/desktop-renderer.ts:400-1853`。行数从上次约 1,469/1,472 增至 2,535/2,047。
- **维护影响**：一个功能交叉往往同时修改 session 装配、IPC、renderer 闭包状态和内置 acceptance DTO，形成 Divergent Change / Shotgun Surgery 风险；P1-1 正是这种排序约束遗漏的实例。
- **建议**：只在修复相关 P1 时小步加深现有模块：先提取 Special/scale transaction interface 与 production session composition；保留现有纯 policy、数值和 acceptance 断言。禁止一次性重写。
- **回归测试**：每次抽取均运行完整 verify；新增接口级异常/竞态测试后再移动实现。
- **复杂度**：高（若整体做）；可拆成多个中/低复杂度提交。它不是当前继续运行的阻断项。

### P2-1 — CONFIRMED — Special window 异步失败仍没有 rollback（上次 P2-6 延续）

- **位置与证据**：expand/restore promise reject 最终只进入 `recordRuntimeError`（`src/renderer/desktop-renderer.ts:792-897,936-939`），没有 finally 恢复 viewport/window，也没有离开 `SPECIAL`。
- **失败路径**：注入 `expandSpecialWindow` reject，则 state 已是 `SPECIAL` 但 animation/completion 未安装；注入 `restoreSpecialWindow` reject，则 expanded window 和 `SPECIAL` 可保持到 session 销毁。
- **影响**：仅在 IPC/Electron 窗口操作异常时卡态或留扩窗；正常 smoke 不能覆盖。
- **建议/测试**：为 Special 建立显式 begin/commit/rollback；分别注入 expand reject、restore reject 和 dispose during await，断言窗口与 Behavior 回到可用状态，并输出结构化错误。
- **复杂度**：中；可与 P1-1 同一 transaction seam 处理。

### P2-2 — POTENTIAL — Activity Area 切换与待决 Auto Move 缺少 generation guard

- **位置与证据**：renderer 在 `requestAutoMove()` await 后只复查当前 Behavior/Placement/Menu/DND，没有 activity-mode revision（`src/renderer/desktop-renderer.ts:713-735`）；main 的模式切换只停止当前 movement、改 preference 并发事件（`src/main/main.ts:1668-1686`）。
- **失败路径**：Auto Move 方向请求在途 → 用户切换 FREE/NEARBY → response 在 mode-change 事件处理后才到达 → renderer 仍可能 dispatch 新 MOVE。
- **影响**：边界会按 main 的新模式计算，因此不预期越界；但可能违反“切换即取消 Auto Move”的可见语义。尚未在真实事件顺序中复现，故标 POTENTIAL。
- **建议/测试**：模式改变推进 autonomous-move generation；response 提交前核对 generation。用 deferred request 写确定性回归。
- **复杂度**：低。

### P2-3 — IMPROVEMENT — Special 禁拖拽的旧测试/参数已成为废弃语义

- **位置与证据**：`tests/desktop-drag.test.ts:36-42` 仍断言“Special 时不 arm gesture”，但只是手工传 `enabled=false`；生产调用不再传 false。`DesktopDragGesture.press` 与 `DesktopDragLifecycle.press` 的可选 `enabled` 参数（`src/main/desktop-drag.ts:20-22,131-142`）在生产无调用点。
- **影响**：测试名称与冻结后的 Special 可拖拽规则相反，容易让维护者误判；断言本身没有保护生产路径。
- **建议/测试**：删除无调用者的 gate，或把测试改为覆盖当前真实规则：Special 短 click 不触发 Interact、过阈值可以 Drag、completion/drag 两种先后都恢复正确。
- **复杂度**：低。

### P2-4 — IMPROVEMENT — 冻结/人工验收元数据与当前项目陈述不一致

- **位置与证据**：`STATUS.md:12-19,32-51` 与 `DECISIONS.md:189-197`；Scheduler 缺省实现见 `src/main/scheduler-mode.ts:8-16`。
- **影响**：后续审查无法仅凭仓库判断 Control、DND、Scheduler v2.1 是否已经正式冻结，以及 legacy/v2.1 哪个是产品默认。
- **建议**：由项目 owner 在独立文档提交中补充真实人工验收日期、环境、结论和最终默认策略；不应在技术债修复中顺便改变 Scheduler 默认值。
- **复杂度**：低。

### 仍可暂缓的历史 P2

| 延续项 | 证据 | 当前判断与建议 | 复杂度 |
| --- | --- | --- | --- |
| atlas/纹理加载重复 | `src/renderer/debug-renderer.ts:296-346`、`desktop-renderer.ts:1857-1902` | CONFIRMED duplication；仅在下一次修改 loader 时抽取，不为整洁单独碰稳定路径 | 中 |
| renderer 无统一 teardown | `desktop-renderer.ts:638,1282-1323` | POTENTIAL；窗口销毁会回收 renderer/WebGL，当前不能据此宣称泄漏。引入 reload/hot swap 前补 dispose | 中 |
| 旧 renderer 入口仍构建 | `src/renderer/index.html`、`renderer.ts`、`vite.config.ts` | IMPROVEMENT；确认无手工入口后独立删除 | 低 |
| production bundle 内置 verify hooks | `src/main/main.ts:1761-2477`、`desktop-renderer.ts:1325-1853` | IMPROVEMENT；先建立独立 acceptance seam，不能先删保护 | 中 |
| verify 重复 build/chunk warning/无 lint | `package.json:12-19`、本轮 607.70 kB warning | IMPROVEMENT；复用一次 build，记录可接受 bundle 基线，增加低噪声 unused 检查 | 低 |
| 损坏配置静默回退与内存日志 | `desktop-position-store.ts:123-155`、`desktop-renderer.ts:895-897` | IMPROVEMENT；一次 warning + 结构化 session/revision 上下文即可，不引入大型日志系统 | 低 |
| 显示名缓存目录 | `model-descriptor.ts:60-65,88-94`、`local-package.ts:6-18` | POTENTIAL collision；当前稳定 ID 已用于位置和 switch request。迁移需兼容旧缓存，可暂缓 | 中 |

## 6. 十个关键并发交叉的审查结果

| 交叉 | 代码保护/测试 | 结论 |
| --- | --- | --- |
| Special 播放期间进入全屏 | DND 不打断 committed Special；Presence 只 hide 且保留 session；Electron smoke 测 DND+Special，但未制造真实 fullscreen | 设计成立；真实 Windows 组合仍需回归。helper 崩溃见 P1-2 |
| Special 播放期间拖拽 | wait-for-drag restore、normal bounds 平移；两种先后在 Electron acceptance 中覆盖 | 已覆盖，未发现新问题 |
| Special 播放期间切换角色 | renderer `setSwitchPreparing` 与菜单 eligibility 双重拒绝；单测覆盖 | 已覆盖，未发现新问题 |
| 隐藏期间重建 DesktopSession | visibility 是 App 共享状态，新 Presence 在 present 前读取；unit 覆盖 manual/fullscreen hidden inheritance | 逻辑覆盖；未在真实 Electron fullscreen 中执行 rebuild |
| 手动隐藏与全屏自动隐藏 | `effectiveHidden = manual || fullscreen`；unit 覆盖两种解除顺序 | 已覆盖 |
| 应用退出期间资源下载完成 | switch stop 不取消 prepare；manifest 非原子 | P1-3 |
| Drag IPC 未完成时销毁窗口 | latest-wins、generation 和 reject cancel 有 unit；main update 同步，end 在首次 await 前已完成 window 读取 | 未发现确认缺陷；缺少真实 BrowserWindow destroy-in-flight 回归 |
| DND 解除与 pending Special | v2.1 保留 pending 并施加 post-DND grace；确定性 unit 覆盖 | 已覆盖；真实前台 fullscreen 仍未覆盖 |
| Activity Area 模式切换与 Auto Move | 当前 Move 会 stop；纯 policy unit 覆盖 | 待决 request 缺 generation，见 P2-2 |
| 用户缩放与动态 Special bounds | 顺序路径与已 expanded 拒绝有覆盖 | 在途提交竞态见 P1-1 |

## 7. 资源释放审查

### 已确认的成对释放

- `DesktopSession` 逆序 dispose controller，`abort()` 销毁 BrowserWindow，再释放 lease（`desktop-session.ts:70-103`）。
- main movement `setInterval(16)` 在 dispose 清除；所有安装的 `ipcMain.on/handle` 都有对应 remove（`main.ts:609-639,790-793,853-856,964-967,1098-1104,1196-1204`）。
- fullscreen PowerShell helper 在 detector stop 时 kill（`fullscreen-detector.ts:128-134`）。
- 临时 Relax/Sit/animation bounds Spine probe 显式 `destroy()`（`desktop-renderer.ts:453-469,1935-1987`）。
- BrowserWindow session rebuild 采用先 dispose old、再 activate new；single-session guard 防止 process-global IPC 与 asset root 重叠。

### 缓存与泄漏的区分

- `assets/characters` 是有意的磁盘缓存；manifest/hash 命中导致的增长不是内存泄漏。
- `activeAssetRoot` 是 App 级单值且只指向当前模型；在 single-session 约束下不是多模型内存缓存。
- Pixi `Assets`、Spine、Texture/BaseTexture、ImageBitmap、Application 和 WebGL context 在 renderer 中没有统一显式 teardown；但当前每个 session 都销毁整个 BrowserWindow/renderer，浏览器应释放其 context。没有 heap/GPU 曲线，不能把它判定为 CONFIRMED leak。
- 同页 reload/hot swap 当前不支持；若未来引入，必须先保存 unsubscribe、disconnect ResizeObserver、停止 ticker/timer、销毁 Spine/Pixi/Application 和 texture resources。

### 仍需实测

- 多次 session rebuild 后 renderer/GPU process、Private Bytes、GPU Dedicated/Shared Usage 是否回到稳定平台。
- hide 后 Pixi ticker 在 Chromium background throttling 下是否仍造成不可接受的低频 GPU/CPU 唤醒。
- 长时间 Special/scale/drag 循环是否积累 ImageBitmap、WebGL texture、handler 或 timer。

## 8. 数据与安全审查

### 健康项

- Position Store v1→v2 无损读取迁移，stable key 为 `characterId + skinId + modelId`，并有同显示名不同 internal ID 测试（`desktop-position-store.ts:25-59`）。
- Home Anchor 与实际位置是独立字段；只有 Manual Drag End 与 FREE→NEARBY 更新，Auto Move 不写 anchor（`desktop-activity-area.ts:45-94`）。
- preference、position、anchor 更新按文件串行并通过 temp+rename 提交（`desktop-position-store.ts:158-178`）。
- 网络每次请求和 redirect 都限制为 HTTPS `prts.wiki` 或子域（`fetcher.ts:16-30`、`prts.ts:64-70`）。
- atlas page 拒绝 `..` 与路径分隔符；modelDir 必须位于 assets root；本地加载会复核 SHA-256、size、atlas pages 和 Spine 版本（`package-manager.ts:83-133`、`validator.ts:39-70`）。
- Electron desktop renderer 为 `sandbox: true`、`contextIsolation: true`，只经窄 preload bridge 通信；desktop/debug HTML 有 CSP（`desktop-window.ts:107-130`、`src/renderer/desktop.html:6`）。
- IPC 关键命令校验 `event.sender`，点、bounds、overflow、direction、scale 均做类型/范围检查（`main.ts:586-607,682-695,721-747,802-846,992-997,1016-1027,1132-1184`）。

### 风险项

- P1-3：角色包 manifest 非原子且退出不取消 prepare。
- 显示名缓存目录碰撞是历史 deferred 风险；不影响已完成的 Position/ModelIdentity 隔离。
- `readConfig` 对损坏 position 文件静默回退，不保留损坏副本；这是可诊断性债务，不是已证实的数据泄漏。
- 资源 hash 是本地一致性校验，不是上游签名。项目没有把 SHA-256 描述成供应链真实性证明，不能夸大其安全含义。

## 9. 测试覆盖的真实范围

### 9.1 有确定性自动覆盖的核心组合

- FSM、Click Policy、TransitionRevision、Presentation Resolver、Scheduler v2/v2.1 三 lane。
- DND：Move gate/cancel、committed Special 保留、pending Special + post-DND grace。
- Presence：manual/fullscreen OR、stale revision、destroyed window、hidden session inheritance、showInactive/topmost 顺序。
- Drag：threshold、latest-wins、prepare/start/update/end reject、lost mouseup、blur/visibility/page teardown。
- Session/Switch/Exit：single lease、逆序释放、prepare failure、activation rollback、退出 stop、新旧 session 顺序。
- Position/Activity：schema migration、并发保存、ModelIdentity/anchor 隔离、FREE/NEARBY geometry、150% logical px。
- 真实 Electron/WebGL：默认与 Special 模型、两角色、三档 scale、Special 10 次扩窗、Special Drag、成功 session rebuild。

### 9.2 主要由 fake/mock/pure module 覆盖的部分

- Tray 创建/销毁及 live menu callback。
- Presence 的 hide/showInactive、焦点/topmost 与 destroyed guard。
- Exit 的 quiesce/save/dispose/quit 顺序。
- Fullscreen detector 的 geometry/debounce；没有 child crash/restart 测试。
- Drag IPC reject 与 update coalescing。
- Position Store 并发写入和多数错误恢复。

这些测试有价值，但不能证明真实 Windows shell、焦点、Tray、PowerShell child、BrowserWindow 销毁和 GPU 生命周期。

### 9.3 必须在真实 Electron/Windows 验证但当前缺失

- 可见生产窗口中的 Tray 图标、显示/隐藏、退出、焦点不抢占和 topmost。
- 真正 fullscreen × Special、hidden × session rebuild、helper crash/restart。
- 下载/验证过程中退出，以及 manifest commit 的 crash safety。
- BrowserWindow destroy 时仍有 drag invoke 在途。
- deferred scale response × Special 到期。
- deferred Auto Move direction response × FREE/NEARBY 切换。
- 长时间 CPU/GPU/内存/handle 曲线。

### 9.4 脆弱、重复或无效断言

- P2-3 的“Special 不 arm drag”测试已经与冻结语义冲突，且只测无生产调用者的 `enabled=false`。
- `verify-desktop` 的大量断言与 production session assembly 分离：普通 desktop acceptance 使用 `openDesktopPreview(..., verifyOnly=true)` 的专用装配（`main.ts:1761-2477`），不是完整 Tray/Activity/Exit production 路径；`verify-switch` 接近 production session，但刻意不创建 Tray（`main.ts:1354-1362`）。
- 完整 verify 每个 Electron smoke 重新 build；这增加耗时和日志噪声，但不是覆盖质量本身。
- 测试数量增长不能弥补上述并发时序和真实 Windows 外壳缺口。

## 10. Windows 性能验证计划

本轮没有完成真实 Windows GPU/CPU 性能验收。以下步骤用于后续独立测量，不能用当前 `verify` 结果替代。

### 10.1 固定环境与采样指标

1. 记录 Windows 版本、GPU/驱动、显示器数量/DPI、Electron/Node 版本、角色包与 commit。
2. 先执行一次 `npm.cmd run build`，测量期间直接启动同一 build，避免把编译计入数据。
3. 使用 Task Manager 的 Details/GPU columns 或 Windows Performance Recorder/Performance Monitor，以 PID 区分 Electron browser、renderer 和 GPU process。
4. 每 5 秒采样：Process `% Processor Time`、Private Bytes、Working Set - Private、Handle Count、Thread Count；GPU Engine Utilization、GPU Process Memory Dedicated/Shared；进程数。
5. 每个场景先预热 2 分钟，再记录至少 10 分钟；长稳态记录 4～8 小时。保留 CSV/ETL 和操作时间戳。

建议生产启动命令：

```powershell
$env:SPINEPET_SCHEDULER='v2.1'
npm.cmd run spinepet -- desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建"
```

### 10.2 场景

1. **空闲可见**：不输入，记录 Relax/自主行为的 CPU/GPU 基线及 timer 唤醒。
2. **活动**：按固定脚本每分钟完成一次拖拽、一次尺寸切换；让 production Special 自然出现，或另跑 Debug Acceptance 但单独标记，不能混入 production 基线。
3. **隐藏**：用 Tray 隐藏 10 分钟，再显示；比较 renderer/GPU 利用率、动画续接、焦点和 topmost。预期隐藏值显著低于可见空闲；若仍持续 GPU 活跃，采集 WPR call stack 定位 Pixi ticker/rAF。
4. **反复角色切换**：在已缓存的阿米娅默认、塑心、缄默德克萨斯、阿米娅特殊皮肤之间做至少 50 次完整 session rebuild；每 5 次记录指标，结束后静置 2 分钟等待 GC。
5. **长时间运行**：可见/隐藏各至少 2 小时，期间按固定频率切换、缩放和拖拽；观察资源曲线是否平台化。

### 10.3 判读规则

- 不要求每次切换后内存回到冷启动值；Pixi/Electron/驱动保留缓存是允许的。
- 只有在强制/自然 GC 与 2 分钟静置后仍呈持续近线性增长，并能关联到 live renderer/context/texture/listener，才判泄漏。
- 切换后 renderer 进程或 WebGL context 数量不得无界累积；Handle/Thread 应在短暂波动后回到稳定带。
- 自动 Move 的约 16ms window tick 只应在 Move 中持续；隐藏时不得保持与可见活动相同的 GPU/CPU 曲线。
- 对高频 `setContentBounds`/IPC 的判断应结合 ETW/WPR 调用率，不以源码存在 16ms timer 单独判性能缺陷。

## 11. 建议修复顺序与影响范围

这不是实施计划，只是审计优先级；需等报告审核后再制定独立技术债计划。

1. P1-1：建立 scale-pending/Special transaction guard，并补 deferred IPC + real Electron 回归。影响 renderer/Special/scale，复杂度中。
2. P1-2：fullscreen helper 有界重启、dispose/revision guard 和真实 kill-helper 验证。影响 Windows adapter，复杂度中。
3. P1-3：manifest 原子提交、prepare cancellation/ownership、损坏恢复测试。影响 downloader/package/switch/exit，复杂度中。
4. P2-1：在同一 Special transaction seam 补 rollback，不改变动画/Scheduler。
5. P2-2/P2-3/P2-4：generation guard、删除误导测试、同步验收文档，均可小提交完成。
6. P1-4 及历史 P2 只在相关文件需要改动时分段处理；不为“整洁”重写稳定模块。

## 12. 可以暂缓处理的问题

- debug/desktop atlas loader 去重。
- 旧 renderer 入口、bundle warning、verify 重复 build、lint/no-unused。
- production bundle 中的 acceptance hook；必须先建立替代验证 seam。
- renderer 显式 teardown；在当前“整窗口销毁、无同页 hot swap”约束下先做性能测量。
- 显示名缓存目录向 stable ID 迁移；需兼容现有资产，不能破坏性改名。
- 大规模拆分 `main.ts`/`desktop-renderer.ts`；只允许随 P1 修复进行有测试保护的小步加深。

## 13. 双轴审查摘要

### Standards

- 共 3 组发现：1 个 CONFIRMED P1（fullscreen helper 退出后不恢复）、1 个延续的 P1 IMPROVEMENT（main/renderer 组合根仍偏浅）、1 个需测量的 P2 POTENTIAL（隐藏后的 ticker/资源曲线）。
- 最严重项：fullscreen detector 的运行时生命周期不闭合，会让 DND/Presence 永久停留在旧状态。
- 已确认符合标准的部分：DesktopSession/Tray/Presence/DND/Activity Area 的 owner 清楚；single-session 条件下 main IPC/timer 均有成对清理，未发现确定的当前泄漏。

### Spec

- 共 5 组发现：manifest/exit、Special/scale、Special rollback、Activity Area pending Move、过时 Special drag 测试。
- 最严重项：退出与 manifest commit 的完整性缺口，以及 Special/scale 的在途事务竞态。
- 十个指定交叉中，Special Drag、Special Switch reject、manual/fullscreen OR、DND pending Special 已有明确保护；其余真实 Windows 交叉的缺口已在第 6、9 节逐项列出。

## 14. 最终建议

**选择 B：建议先修复少量 P1 问题。**

理由：当前验证基线强、无 P0，核心职责所有权总体健康，现有功能可继续使用；但 P1-1 是明确的跨事务竞态，P1-2 会让 Presence/DND 在 helper 异常后永久失效，P1-3 涉及可恢复性和本地角色包完整性。这三项都可以在不改变 Scheduler 行为、不升级技术栈、不重构稳定模块的前提下独立修复。完成并补足定向回归后，再继续新的高交叉度功能开发更稳妥。
