# Productization P1.3A-0 Desktop Host Lifecycle Acceptance

确认日期：2026-10-30（Asia/Shanghai）

## 1. 范围与基线

- 开发分支：`codex/product-p1.3a-lifecycle`。
- 冻结基线：annotated tag `product-p1.2c`，tag object `e4656219f7247759c9e970437f0b246a93f79ed0`，peeled commit `5c45e1864229a7be1ddff673cae41afb22e3b81a`。
- 架构审查报告提交：`35071b90dfe54ea481a4ef87505d5f49657f1c08`。
- 生命周期实现提交：`a7b3e7ca485957e1e14957ebdf7b521c7a7f8aef`（`fix(desktop): stabilize session replacement lifecycle`）。
- 本阶段只修复审查报告 C1：Session replacement 与 Electron `window-all-closed` 生命周期脱节。
- 未修改 Spine Renderer、FSM、Scheduler、PRTS、Generation Store、下载、桌面行为、SingleDesktopSessionGuard、DesktopExitController 的事务职责或冻结标签；未进入语音、AI、UI/UX 实现。

## 2. 缺陷复现与根因

### 2.1 修复前真实复现记录

架构审查期间已在真实 Windows 产品入口复现并记录：

1. 只保留透明桌宠窗口、关闭管理中心，通过桌宠原生右键菜单切换角色/皮肤时，应用以正常退出码 0 结束，目标桌宠没有留下。
2. 管理中心保持打开时执行相同切换，管理窗口填补了旧桌宠销毁到新桌宠创建之间的零窗口间隙，切换可以完成。
3. Legacy CLI 的切换 wrapper 会设置 `desktopSwitchInProgress`；产品右键菜单直接调用 `DesktopSessionCoordinator.activate()`，没有设置该全局布尔。

以上是修复前的真实复现历史，不是 fixture 推断；本报告不新增或伪造截图、PID、日志时长。

### 2.2 根因调用链

```text
产品右键菜单
  -> ProductDesktopMenuController
  -> DesktopSessionCoordinator.activate()
  -> DesktopModelSwitchTransaction.switch()
  -> previous.dispose()                 # 旧桌宠窗口销毁
  -> Electron: window-all-closed        # 此时可能没有任何窗口
  -> 旧全局 handler 看到 desktopSwitchInProgress=false
  -> app.quit()
  -> target activation 来不及形成稳定新 Session
```

旧保护只存在于 Legacy `performSwitch()` wrapper，属于入口专属的隐式全局状态。产品管理中心和右键菜单共享 Coordinator，却绕过该保护。管理中心打开时问题被额外窗口偶然掩盖。

## 3. Host lifecycle 契约

新增 Main-owned `DesktopHostLifecycle`，把应用存活所有权与 Session replacement 保护从入口布尔中分离：

| Owner | 语义 | `window-all-closed` 行为 |
| --- | --- | --- |
| `EXPLICIT` | 启动尚未建立 window-owned 生命周期，或由显式流程决定结束 | 不推断退出 |
| `WINDOW` | Legacy/debug 桌面入口由窗口拥有生命周期 | 无窗口、无 replacement、未退出时调用 `app.quit()` |
| `TRAY` | 产品模式由 App/Tray 拥有生命周期 | 管理中心和桌宠均关闭也不自动退出 |

`beginSessionReplacement()` 返回独立 token/lease。事务只在目标 prepare 成功、即将销毁旧 Session 前获取 lease；lease 覆盖：

- 旧 Session dispose；
- 目标 activation；
- activation failure 后的真实 rollback；
- rollback failure；
- Exit 与迟到 activation 的交叉；
- dispose 或 activation 抛出的异常。

lease 的 `release()` 幂等。`window-all-closed` 在 replacement lease 存在时不退出；lease 释放后的迟到 close 事件还会检查 `BrowserWindow.getAllWindows()`，已有新窗口时同样不退出。

`DesktopExitController` 仍是退出编排的唯一 owner。退出开始时 `DesktopHostLifecycle.beginExit()` 使窗口关闭事件失效，随后继续沿用原有 Session、listener、Tray、Renderer 和 `app.quit()` 清理顺序。Exit 优先于 replacement，迟到 activation 会被销毁，不会重新创建稳定窗口。

没有创建隐藏 BrowserWindow 来维持进程，也没有增加第二个 Session guard 或 SessionFactory。

## 4. 事务事件顺序

### 4.1 成功切换

```text
prepare target
-> acquire replacement lease
-> dispose old Session
-> activate target
-> commit transaction.current
-> Coordinator publishes ACTIVE
-> persist lastActiveModel
-> release lease
```

### 4.2 Prepare failure

prepare 在旧 Session 仍运行时失败；不获取 replacement lease，不销毁旧 Session，不更新 `lastActiveModel`。

### 4.3 Activation failure + rollback success

```text
acquire lease
-> dispose old Session
-> target activation fails
-> activate previous prepared model
-> keep previous identity/current Session
-> report activation-failed
-> release lease
```

### 4.4 Rollback failure / DEGRADED

目标 activation 与旧模型 rollback 都失败，事务报告 `rollback-failed`，Coordinator 进入原有 DEGRADED 语义；lease 仍在 `finally` 释放，不伪造运行状态或 identity。

### 4.5 Replacement 与 Exit 交叉

Exit 先设置 host exiting 并停止 transaction。若新 Session 迟到返回，事务立即 dispose 它并返回 `exiting`；replacement lease 幂等释放，窗口关闭事件不能重新驱动退出或重建窗口。

## 5. 实现位置

- `src/main/desktop-host-lifecycle.ts`
  - owner、replacement token、Exit 与 `window-all-closed` 决策的唯一模块。
- `src/main/desktop-switch.ts`
  - `DesktopModelSwitchTransaction` 在零窗口事务边界持有 lease，成功、失败、rollback、取消和异常都通过 `finally` 释放。
- `src/main/product/desktop-session-coordinator.ts`
  - 产品首次激活保持原语义；已有 Session 的 replacement 使用同一 host lifecycle。
- `src/main/product/product-entry.ts`
  - 将 Main-owned host lifecycle 注入产品 Coordinator；没有增加第二套 transaction/factory。
- `src/main/main.ts`
  - 删除 `quitWhenWindowsClose`、`desktopSwitchInProgress`、`desktopExitInProgress` 三个入口全局布尔。
  - product 使用 `TRAY` owner；Legacy/debug 成功建立窗口后使用 `WINDOW` owner。
  - 全局 `window-all-closed` 只委托 `DesktopHostLifecycle`。
  - 原 `DesktopExitController` stop-listener 阶段调用 `beginExit()`。

activation、rollback、Coordinator ACTIVE 提交和 `lastActiveModel` 保存顺序未改变。

## 6. TDD 与确定性回归

本轮先加入失败测试，再实现：

- RED：`npx vitest run tests/desktop-switch.test.ts`，零窗口 replacement 测试显示 `beginSessionReplacement` 调用次数为 0。
- GREEN：事务接入 lease 后目标测试通过。
- 第二个 RED：Coordinator 产品路由测试显示 host lifecycle 调用次数为 0。
- GREEN：Coordinator 注入并转交同一 lease 后通过。
- Host module 测试先以“模块不存在”失败，再实现 owner/token/Exit 契约。

新增或扩展覆盖：

- 产品 Coordinator 的统一 replacement 路由；
- 仅桌宠窗口的零窗口间隙与延迟 `window-all-closed`；
- 管理中心开/关的 Tray-owned 生命周期；
- 独立、多重、重复释放的 replacement lease；
- prepare failure 不获取 lease；
- activation failure + rollback success；
- rollback failure；
- old Session dispose 抛错；
- activation 迟到且 Exit 获胜；
- product Tray owner 无窗口时继续存活；
- Legacy WINDOW owner 在真实无窗口且无 replacement 时退出；
- 既有 busy、Drag/Interact/Special 拒绝、SingleDesktopSessionGuard、lastActiveModel、DesktopExitController 测试继续通过。

## 7. 最终自动验证

2026-10-30 在真实 Windows 环境执行完整 `npm run verify`，退出码 0：

- Vitest：`60 files / 471 tests PASS`。
- strict TypeScript：PASS。
- production build：PASS。
- Electron runtime/package recovery acceptance：PASS。
- Player WebGL acceptance：PASS，0 runtime errors。
- 默认阿米娅 Desktop acceptance：PASS。
- Special 阿米娅 Desktop acceptance：PASS。
- 非阿米娅 Desktop acceptance：PASS。
- Legacy CLI 多角色 `verify-switch`：PASS；输出确认 stable identity、single session、scale、capability refresh、rollback transaction。
- Scheduler 默认输出：`legacy`。

验证期间 Electron 报告既有共享 GPU/service-worker cache 访问告警，但所有验收命令退出码为 0，WebGL 运行时错误为 0；该告警没有被改写成产品生命周期失败。

最终验证前的一次沙箱内 `npm test` 预跑有 15 项环境性失败，原因是 Windows 系统临时目录 rename/symlink 返回 `EPERM`，以及本地 loopback 监听返回 `EACCES`；对应失败不指向产品断言。随后在真实验收权限下重新执行单测为 `60 files / 471 tests PASS`，并继续完成上述整套 `npm run verify`。本报告以最终完整重跑的退出码 0 为验收结果，同时保留该预跑历史，不将其改写为代码 PASS。

正式冻结前于 2026-10-30 再次执行完整 `npm run verify`，退出码为 0，结果仍为 `60 files / 471 tests PASS`；strict TypeScript、production build、全部 Electron/WebGL acceptance、Legacy CLI switch/rollback 均通过，Scheduler 默认仍为 `legacy`。本次重跑开始前未发现本项目 Electron/Node 进程；完成后 Electron Main、Renderer、GPU、Helper、Node、Vitest、fixture 与 acceptance 进程残留计数均为 0。

## 8. 真实 Windows 产品验收

### 8.1 隔离方式

- 成功路径 userData：`.cache/p1.3a-lifecycle-acceptance/user-data`。
- 故障路径 userData：`.cache/p1.3a-lifecycle-failure-20261030/user-data`。
- 资源根：只读使用仓库内受控本地 `assets/characters`；未修改日常 `userData/character-packages` 或已安装资源。
- 两个隔离实例分别记录 stdout/stderr；未写入日常产品 settings。

### 8.2 Codex 自动化与工程证据

1. 从隔离 settings 恢复 `阿米娅(医疗)/默认`，Scheduler 为 `legacy`。
2. 管理中心切换到 `阿米娅(医疗)/寰宇独奏` 成功，稳定 identity 写入隔离 settings。
3. 关闭管理中心后，隔离 Main、GPU、utility 和唯一桌宠 Renderer 继续存活；仅 Tray + 桌宠的产品生命周期没有退出。
4. 通过第二实例路径重新打开管理中心，重复切换到另一有效角色；仍只有一个活动 DesktopSession，没有第二个桌宠 Session。
5. 通过产品统一退出路径清理该实例，隔离 Electron 进程树归零。
6. 使用同一隔离 userData 重启，stdout 明确恢复最后一次成功角色 `魔王/默认/基建`，Scheduler 仍为 `legacy`。
7. 使用新的隔离 userData 与 `SPINEPET_PRODUCT_ACCEPTANCE_FAIL_CREATE_AT=2`：
   - 首次激活 `魔王/默认` 成功；
   - 第二次切换在 activation create 阶段受控失败；
   - 管理中心显示 `操作未完成：activation-failed`；
   - 旧 `魔王/默认` 经真实 rollback 后保持 `ACTIVE`；
   - stdout 中旧 identity 出现初次 activation 与 rollback activation 两次；
   - 统一退出后故障实例进程树归零。
8. 最终进程审计：两个隔离实例以及 `run-local-acceptance`、`verify-*`、Vitest 的 Main、Renderer、GPU、utility、fixture/Node 残留计数为 0。

机器上另有 Owner 在本轮开始前已运行的日常 SpinePet 产品实例；验收始终按独立 userData 与进程树区分，未终止或计入本轮残留。

### 8.3 Owner 人工确认项

透明桌宠窗口启用了鼠标穿透，计算机自动化无法把原生右键命中可靠归属到该窗口，因此没有用管理中心点击冒充以下原生操作：

- 管理中心关闭、只剩桌宠时，通过原生右键角色/皮肤菜单完成修复后的切换；
- 连续执行多次原生右键切换；
- 通过真实系统 Tray 菜单选择 `退出 SpinePet`。

这些项目状态为 **PENDING OWNER MANUAL ACCEPTANCE**。确定性测试、产品管理中心真实 replacement、受控 activation failure + rollback、重启恢复和统一退出进程清理均已通过，但最终原生菜单手感与 Tray 菜单点击仍需 Owner 人工确认后才能标记为 PASS。

### 8.4 Owner 最终人工验收

上节保留的是 Codex 工程交付时的原始待验收状态。Owner 随后于 2026-10-30 完成真实 Windows 人工操作并确认以下项目全部通过：

- 关闭管理中心、仅保留透明桌宠窗口时，可通过原生右键菜单成功切换角色或皮肤。
- 旧 Session 正确退出，新 Session 正常创建并运行，应用没有意外退出。
- 连续使用原生右键菜单切换时，未出现闪退、重复桌宠或异常空白窗口。
- 切换后的实际角色、时装及运行状态正确。
- 通过真实 Windows 系统 Tray 菜单选择“退出 SpinePet”可以正常结束应用。
- 本轮测试相关进程清理正常。

本节是 Owner 人工确认，不是 Codex 自动化或 fixture 证据；未新增或推断截图、PID、具体操作次数、日志或测试时长。结合第 6–8.2 节的确定性测试、Windows 工程验收、受控 activation failure/rollback 和进程清理证据，C1 缺陷已完成修复并通过最终验收。

## 9. 结果与剩余风险

- C1 的代码根因已消除：产品与 Legacy replacement 共享同一 Main-owned lease 契约，不再依赖入口专属布尔。
- 产品由 Tray 持有生命周期；关闭/重开管理中心不会重复恢复，也不会决定应用退出。
- App Exit 保持最高优先级，仍由原有 DesktopExitController 执行。
- 本轮没有扩大到审查报告 C2/C3、语音、AI 或 UI/UX 重构。
- 原生右键菜单 replacement 与真实 Tray Exit 已由 Owner 人工确认通过；P1.3A-0 的 C1 修复具备最终冻结条件。

## 10. Git 状态

- 代码提交：`a7b3e7ca485957e1e14957ebdf7b521c7a7f8aef`。
- 验收文档：独立文档提交（本提交）。
- 历史 annotated tag 的 object 与 peeled commit 未修改，包括 `product-p1.2c` 及此前产品化、技术债冻结标签。
- 完成文档提交后创建 annotated tag `product-p1.3a-lifecycle` 指向该提交；不覆盖或移动任何旧标签。
