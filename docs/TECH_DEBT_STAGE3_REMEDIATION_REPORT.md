# Technical Debt Convergence v2 / Stage 3 — Remediation Report

## 结论

日期：2026-10-22（Asia/Shanghai）

本轮两个冻结阻断项已完成最小修复并自动验证：

1. 生产 `DesktopSession` rebuild 不再允许 Renderer 在 `desktop:request-auto-move` handler 注册前启动自主 Move。
2. Special 普通 restore 连续失败后已有明确终态恢复：一次可信 normal-bounds terminal recovery；仍失败时只触发一次当前模型 Session rebuild；重建也失败则明确提示并安全退出。

Stage 3 仍为 **Awaiting Manual Acceptance**。未创建冻结标签，未进入 Stage 4。先前未取得真实证据的生产透明窗口 Drag 与真正 Windows F11 继续保持未验收。

## 1. 基线与提交

- Branch：`codex/technical-debt-stage3`
- Stage 2 frozen tag：`debt-convergence-v2-stage2`
- Stage 3 transaction seam：`6029c849c8dd69df90d7a20f59ab99a3c405af3b`
- Stage 3 original fix：`5abda1fd91f1a5d0d5a17053be34c8abc78551b0`
- Production Session rebuild / IPC lifecycle：`ece271d1bb58dbebd76951f447f68464b99ddd3e`
- Special recovery-required terminal recovery：`b624b36dafac7d098c9e44d5334f23569a5b532f`

修复前基线 `npm run verify` 为 33 files / 317 tests PASS。本轮最终为 35 files / 329 tests PASS。

## 2. 缺陷一：生产 Session rebuild / IPC lifecycle

### 确认根因

生产 `openSwitchableDesktopPreview.activate()` 原顺序为：

1. 创建 BrowserWindow 与部分 controller。
2. `loadFile()` 并等待 `window.spineDesktopReady`。
3. 才调用 `installDesktopMovement()` 注册 `desktop:request-auto-move`。

Renderer 在 boot 中已经建立 Scheduler 并可执行首次自主 Move，因此第 2 步可能在第 3 步之前调用 IPC，产生：

```text
No handler registered for 'desktop:request-auto-move'
```

`verify-switch` 的专用时序没有稳定命中该窗口，因此不能代表生产装配已覆盖。旧 Session `abort()` 会同步、幂等地销毁 controller 并释放 single-session lease；检查未发现“旧 Session 在新 handler 注册后再次 remove”的执行路径，原先关于 stale cleanup 的假设被否定。

### 是否为 Stage 3 新回归

不是。与 `debt-convergence-v2-stage2` 对比后，Stage 2 生产装配同样在 Renderer ready 后才安装 movement handler。这是既有潜伏竞态，在 Stage 3 Windows 验收中首次形成可复现冻结阻断；Stage 3 事务改动没有引入该注册顺序。

### 修复

- `src/main/desktop-production-activation.ts`：建立生产激活顺序 seam，强制必要 Main handler 先于 Renderer boot。
- `src/main/main.ts`：movement controller 在 `loadFile()` 前安装；Activity Area 通过 late-bound getter 在 diagnostics 完成后接入，不使用 sleep。
- `src/main/desktop-session.ts`：每个 Session lease 获得单调 revision。
- `src/main/main.ts`：Debug 日志记录 handler register/request/remove、Session revision 与 BrowserWindow ID。
- `src/main/desktop-switch.ts`：只有 `activate()` 完成 presentation 后才算激活成功；新旧两次激活均失败返回 `rollback-failed`，不再抛出无人处理的 AggregateError。
- `src/main/main.ts`：`rollback-failed` 显示不可恢复提示并通过既有 Exit Controller 安全退出。

生产激活顺序现在为：

```text
Session lease / window
  → required Main IPC registered
  → Renderer boot and first auto Move request
  → diagnostics-dependent controllers
  → Presence presentation
  → switch commit
```

### 修复前后测试

红测首先以不存在的生产 activation seam 失败；实现后覆盖：

- 首次自主 Move 必须在 handler-ready 后发生。
- 新角色 presentation 失败后，只有旧角色重新 presentation 成功才返回 `activation-failed`。
- 新旧 presentation 都失败时返回受控 `rollback-failed`。
- single-session invariant、退出中 rebuild、迟到 prepare 与 committed scale 继续通过。

## 3. 缺陷二：Special recovery-required

### 确认根因

原实现中 Renderer 在两次 restore 失败后：

- `RendererSpecialWindowTransaction.state = recovery-required`；
- Behavior 仍 dispatch `SPECIAL_COMPLETE` 回到 IDLE；
- Main `DesktopSpecialWindowTransaction` 保留 transaction ID、normal bounds 和 Special owner；
- BrowserWindow 可能仍 expanded；
- 后续 Scale 被 Main 以 `special-active` 拒绝；
- 没有再次使用可信 normal bounds 的 IPC，也没有 Session recovery 请求。

因此 Renderer IDLE 不能证明真实窗口已恢复。该问题是 Stage 3 新事务设计的终态实现缺口；Stage 2 没有这套 `recovery-required` 状态，不能视为 Stage 2 正常行为回归。

### 修复后的终态顺序

1. 普通 restore 仍最多尝试 2 次，并继续核对 Drag/placement revision。
2. 两次失败后，只调用一次 `desktop:recover-special-window`。
3. Main 必须核对同一 transaction ID，使用仍受保护且会随 Drag 平移的 normal bounds 执行真实 `setContentBounds()`。
4. 只有真实窗口恢复成功，Main 才清除 normal bounds、释放 Special owner；Renderer 才进入 `idle`。
5. terminal recovery 失败时，Main owner 保持，Renderer 明确保持 `recovery-required`。
6. Renderer 先退出 SPECIAL 行为，再调用一次 `desktop:request-special-session-recovery`。
7. Main 使用现有 model-switch transaction 重建当前模型 Session。旧 Session dispose 会释放 owner，旧 listener/timer/completion 失效。
8. rebuild 成功或旧模型 presentation 回滚成功后恢复正常；prepare/activation/rollback 仍不能收敛时，显示不可恢复错误并安全退出。

没有新增通用锁或窗口状态机；Scale/Special guard、normal bounds、model switch transaction 与 Exit Controller 均复用现有实现。

### 确定性覆盖

新增/强化用例覆盖：

- 两次普通 restore 失败后只执行一次 terminal recovery。
- terminal recovery 成功后真实 bounds、Main owner 与 Renderer state 同时恢复。
- terminal recovery 失败时 Main owner 保持、Scale 继续被阻止，Renderer 为 `recovery-required`。
- Session rebuild 的 success / activation-failed rollback / rollback-failed 三种受控终态。
- rebuild 无法开始或抛出异常时进入 controlled failure，而不是无限重试。
- dispose 后不会运行旧 recovery timer；旧 Session completion 不能影响新 Session。

## 4. 真实 Electron 故障注入

新增隔离模式：

```powershell
node scripts/run-local-acceptance.mjs verify-desktop "阿米娅(医疗)" `
  --skin "寰宇独奏" --model "基建" `
  --stage3-fault "restore-fail-all"
```

该模式只允许 `verify-desktop`，不出现在产品菜单。它连续拒绝所有普通 `desktop:restore-special-window` IPC；terminal recovery IPC 不被伪造成功，仍对真实 BrowserWindow 调用 `setContentBounds()`。

legacy 与显式 `SPINEPET_SCHEDULER=v2.1` 均得到：

```text
restore IPC failure #1
restore IPC failure #2
[verify-stage3] restore-fail-all: real IPC ordering/recovery passed;
final 600x650; state=IDLE; transaction=idle
```

v2.1 时间线为 `Relax → Special → Relax`。验收随后成功把 Scale 从 125% 恢复为 100%，证明 Main Special owner 已释放、后续窗口事务可继续。

## 5. 真实生产角色切换

生产入口：

```powershell
$env:SPINEPET_DEBUG_TIMING = "1"
npm.cmd run spinepet -- desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建"
```

修复前重新运行当前基线时，竞态未在每次切换中稳定命中；先前 Windows acceptance 已保留精确 handler-missing 现场。本轮确定性红测固定了同一执行顺序。

修复后通过真实原生菜单完成：

```text
Session 1: register window=1 → request → remove
Session 2: register window=4 → 默认皮肤 ready → switch committed → request
Session 2: remove
Session 3: register window=6 → 寰宇独奏 ready → switch committed → request
Session 3: remove on menu Exit
```

结果：寰宇独奏 → 默认 → 寰宇独奏双向 rebuild 均无 handler error、无恢复失败弹窗、无旧 Session handler 复活；生产菜单退出后 fullscreen detector 为 STOPPED。透明移动窗口的截图中角色移动到屏幕边缘，直接像素捕获受 transparent mouse-passthrough 限制，但 Renderer ready、正常动画、interaction bounds、首次 Move 与双向 commit 均有生产日志和原生窗口证据。

## 6. 自动验证结果

最终 `npm run verify`：PASS。

- Vitest：35 files / 329 tests PASS（相对 317 基线净新增 12 项）。
- strict TypeScript：PASS。
- production build：PASS。
- runtime acceptance：2 files / 3 tests PASS。
- player、默认 desktop、Special、非阿米娅、生产装配 switch acceptance：PASS。
- 阿米娅 Special：10 cycles，`600×650 → 776×650 → 600×650`，0 runtime errors。
- 塑心 Special：10 cycles，`600×650 → 600×670 → 600×650`，0 runtime errors。
- `SPINEPET_SCHEDULER=v2.1 npm run test:special`：PASS；DND、pending/grace、三档 Scale、Drag、10 次 Special 均无回归。
- `restore-fail-all`：legacy PASS，v2.1 PASS。

生产默认 Scheduler 仍为 `legacy`。本轮没有修改 Scheduler profile/参数、Spine 动画/速度、动态 overflow、ground anchor、Interaction Bounds、Activity Area、Presence、fullscreen helper 或角色资源逻辑。

## 7. 最终事务与窗口状态

`restore-fail-all` 完成后：

- Behavior FSM：`IDLE`
- Renderer Special transaction：`idle`
- Main Special owner：已释放（后续 Scale 成功）
- BrowserWindow content bounds：`600×650`
- committed userScale：恢复为 `1.0`
- Session rebuild fallback：未触发，因为 terminal window recovery 成功
- listener/timer：Session dispose 用例与生产 Exit 均无复活

本轮结束时未发现项目 Electron 进程。真实生产与 fault acceptance 启动的 fullscreen helper 均随 owner 退出。

## 8. 剩余人工验收

以下两项沿用先前 Windows acceptance 的 `BLOCKED`，本报告不将其写成 PASS：

1. 生产透明窗口中对 Special 角色主体执行一次真实 Windows Drag，确认松开后桌面锚点保留。
2. 独立测试浏览器真正 F11 全屏：普通状态与 Special 播放期间分别验证隐藏、退出全屏后的 `showInactive()` 恢复及不抢焦点。

其余先前已通过项目继续保留：三档尺寸与插值、10 次 Special 扩窗、acceptance Drag、DND / Presence、Activity Area、single-session、Stage 1 与 Stage 2 修复。

Stage 3 继续等待项目 owner 最终人工验收；不创建冻结 tag，不进入 Stage 4。

## 9. 最终 Windows 人工验收与冻结

2026-10-22，项目 owner 完成并批准 Stage 3 最终 Windows 人工验收：

1. Special 期间真实 Drag 正常，松开后桌面锚点保留。
2. 普通状态下真正 F11 全屏会隐藏桌宠，退出全屏后正常恢复且不抢焦点。
3. Special 播放期间真正 F11 全屏隐藏、恢复正常。
4. 生产角色/皮肤切换通过。
5. 连续 Restore 失败后的最终恢复通过。

因此上一节及 `TECH_DEBT_STAGE3_WINDOWS_ACCEPTANCE.md` 中的 `FAIL/BLOCKED` 是修复与人工复验前的历史现场，不予覆盖或删除；它们不再代表冻结时的最终结论。

冻结前再次执行完整 `npm run verify`，结果为 35 files / 329 tests PASS，strict TypeScript、production build 与全部 Electron/WebGL acceptance 均通过。Stage 3 的关联修复提交为：

- `6029c849c8dd69df90d7a20f59ab99a3c405af3b`
- `5abda1fd91f1a5d0d5a17053be34c8abc78551b0`
- `ece271d1bb58dbebd76951f447f68464b99ddd3e`
- `b624b36dafac7d098c9e44d5334f23569a5b532f`

最终状态：**Stage 3: Frozen / Manual Acceptance: Passed**。冻结标签为 `debt-convergence-v2-stage3`。生产 Scheduler 默认值保持 `legacy`，不进入 Stage 4。
