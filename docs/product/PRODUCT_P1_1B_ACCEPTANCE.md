# Productization P1.1B 验收报告

- 日期：2026-10-27
- 分支：`codex/product-p1.1`
- P1.1A 冻结提交：`99a72528ca6fe183f3b7645304f2823324f97ab8`
- P1.1A annotated tag：`product-p1.1a`
- B1 提交：`540ab3f498110e26af4a62844812d80601918727`
- B2 提交：`fc380e299849040dd57023be70d28e9dae7debdc`
- B3 提交：`9ac35b872c248baa4722dffe347a501a46ecd70a`

## 1. 结论

P1.1B 已完成从管理中心选择本地有效模型、首次创建真实生产 `DesktopSession`、在单一 Session 模型下切换角色/皮肤/模型，以及 activation 失败后的真实 rollback。Main 继续作为 catalog、Session 与 revisioned snapshot 的唯一真值源；renderer 只提交稳定 `ModelIdentity`，不接收绝对资源路径，也不直接热替换 skeleton。

B1、B2、B3 均为独立、可回滚提交。完整 `npm run verify` 通过：48 个测试文件、381 项单元测试通过，strict TypeScript、build、runtime/player/desktop/Special/non-Amiya/switch acceptance 全部通过。真实 Windows 产品入口完成首次激活、20 次连续生产切换、activation 故障注入和 rollback、管理窗口关闭后 Session 保留、重开状态核对、统一退出及延迟残留检查。

由于当前 Windows 自动化接口无法可靠选择隐藏的任务栏溢出区 Tray 图标，真实 Tray 的“打开管理中心”和“退出 SpinePet”点击仍标记为 `BLOCKED`，没有用第二实例聚焦或管理中心退出冒充 Tray 点击。P1.1A 报告中的历史说明原样保留。本报告第 8 节列出了 owner 所需的最少人工复验步骤。

## 2. P1.1A 正式冻结

- 冻结前分支：`codex/product-p1.1`。
- 冻结前 HEAD：`99a72528ca6fe183f3b7645304f2823324f97ab8`。
- 冻结前 working tree：clean。
- `docs/product/PRODUCT_P1_1A_ACCEPTANCE.md` 已纳入该提交，并保留“未执行真实隐藏 Tray 点击”的历史说明。
- 冻结确认时完整 `npm run verify`：PASS（46 个测试文件、365 项测试；strict TypeScript、build 与全部 acceptance 通过）。受限 sandbox 曾对原子 rename 返回 `EPERM`，在正常验收权限下完整重跑后通过。
- annotated tag `product-p1.1a` 已创建：tag object 为 `f6319e6fd70b97c8df80dd27fc000c62530d24c7`，peel 后指向 `99a72528ca6fe183f3b7645304f2823324f97ab8`。
- `product-p1.0` 仍指向 `0781244e2795a9ceb8376480609208076b3e58e9`。
- `debt-convergence-v2-final` 仍指向 `eb5ede8aa5eef9176c9894ee5088c0e23d3197cd`。
- 没有修改任何既有冻结标签。

## 3. 独立提交与实现范围

### 3.1 B1 — Production DesktopSessionFactory

提交：`540ab3f498110e26af4a62844812d80601918727`（`refactor: extract production desktop session factory`）

新增 `src/main/production-desktop-session-factory.ts`：

- `ProductionDesktopSessionFactory.create(prepared)` 在同一个 `SingleDesktopSessionGuard` 下创建并持有 `DesktopSession`。
- `ProductionDesktopSessionPlan` 把现有生产装配拆成 `installRequiredHandlers -> bootRenderer -> complete`，继续通过既有 `activateProductionDesktopSession()` 强制 required IPC handler 先于 renderer boot。
- `ProductionDesktopSessionRuntime` 复用既有 switch adapter 语义，暴露 `beginSwitch()`、`cancelSwitch()`、`savePosition()`、`stopListeners()` 与幂等 `dispose()`。
- build/boot/complete 任一步失败均调用 `DesktopSession.abort()`，释放 guard lease、listener/controller 和窗口。
- `src/main/main.ts` 的 CLI desktop 与产品入口共同使用同一 Factory 和同一生产 activation plan，没有复制第二套 Spine、位置、Presence、DND、Activity Area、Scale、Special 或 IPC 装配。
- 原 `desktop` CLI 参数与运行语义保持兼容；Scheduler 默认仍为 `legacy`。

B1 定向测试覆盖 handler 安装顺序、失败释放窗口/lease、重复 Session 拒绝。真实 Electron `verify-switch` 使用生产 CLI 装配完成角色/皮肤切换和退出；另行启动普通 `desktop "阿米娅(医疗)" --skin "默认"`，确认真实透明 `SpinePet Desktop Preview` 窗口存在并通过窗口关闭路径退出，无残留进程。透明点击穿透使自动化无法可靠命中普通桌宠的右键菜单，因此没有把该交互声称为人工菜单切换；生产切换本身由同 Factory 的真实 `verify-switch` 覆盖。

### 3.2 B2 — 首次激活

提交：`fc380e299849040dd57023be70d28e9dae7debdc`（`feat: activate installed pets from product center`）

新增或扩展：

- `PreparedDesktopModel`：只在 Main 内持有重新校验后的 local package、runtime diagnostics 与 switch request。
- `InstalledCatalog.prepareInstalled(identity, signal)`：只接受 catalog 中的稳定 `ModelIdentity`；拒绝不存在、invalid、duplicate-conflict 项；在每次激活前重新读取 manifest、校验 SHA-256、执行 runtime validator，并确认实际 identity 未变化。
- `DesktopSessionCoordinator.activate(identity)`：实现 `NONE -> ACTIVATING -> ACTIVE`；并发/重复请求不会创建第二个 Session，退出期间迟到结果被作废并释放。
- `product:command` 安全 IPC：只接受精确的 `{ command: "activate", identity }` 结构；继续验证 sender，拒绝多余路径字段或非法输入。
- 管理中心只对 `launchable` 模型提供真实“启动桌宠”操作，显示启动中、成功或受控失败状态。
- activation 成功与失败均通过 `ProductStateStore` 发布 revisioned snapshot；窗口关闭重开不创建新 Session。

真实 Windows 产品入口使用显式注入的受控本地资源根启动，选择“阿米娅(医疗) / 寰宇独奏 / 基建”后进入 `ACTIVE`，并出现真实透明桌宠窗口；随后通过统一退出路径结束，仓库 Electron 进程为 0。

### 3.3 B3 — 切换、回滚与退出

提交：`9ac35b872c248baa4722dffe347a501a46ecd70a`（`feat: switch installed pets with rollback`）

- `DesktopSessionCoordinator` 复用 `DesktopModelSwitchTransaction`，保持 `prepare -> dispose old -> activate new -> rollback` 的生产语义。
- 状态通过 revisioned snapshot 发布：`SWITCH_PREPARING`、`SWITCH_ACTIVATING`、`ROLLING_BACK`、`ACTIVE`、`DEGRADED`。
- prepare 失败保留旧 Session；Drag、Interact、Special busy reason 继续由既有 transaction 拒绝，不销毁旧桌宠。
- activation 失败后使用旧 `PreparedDesktopModel` 和同一生产 Factory 真实重建旧 Session；不是只把 UI 标签改回旧 identity。
- rollback 失败时清空 active selection 并进入明确 `DEGRADED`，不会显示虚假的恢复成功。
- `dispose()` 停止 transaction、abort pending activation、递增命令代次并销毁唯一 Session，使退出期间的迟到命令失效。
- Special recovery 通过 Coordinator 的 `rebuildCurrent()` 进入同一重建边界；恢复失败走产品统一退出路径。
- 管理中心复用同一个选择控件；有 active Session 时按钮文案为“切换桌宠”，状态始终来自 Main snapshot。
- 产品仍只有一个 App-level Tray 和一个退出 owner；管理窗口关闭不会 dispose Session。

验收专用环境变量 `SPINEPET_PRODUCT_ACCEPTANCE_FAIL_CREATE_AT` 只用于确定性真实 GUI 故障注入，正常产品入口不设置该变量时无行为变化。

## 4. 新增与复用接口

| 接口/模块 | 文件 | 用途 |
| --- | --- | --- |
| `ProductionDesktopSessionFactory` / `ProductionDesktopSessionRuntime` | `src/main/production-desktop-session-factory.ts` | 统一 CLI 与产品的生产 Session 创建、guard lease、激活顺序和释放语义 |
| `PreparedDesktopModel` | `src/main/prepared-desktop-model.ts` | Main 内部受控的已准备模型；不跨 IPC 暴露绝对路径 |
| `InstalledCatalog.prepareInstalled()` | `src/main/product/installed-catalog.ts` | identity 授权与启动/切换前重新校验 |
| `DesktopSessionCoordinator` | `src/main/product/desktop-session-coordinator.ts` | 首次激活、切换、rollback、DEGRADED 与退出失效控制 |
| `ProductStateStore` session snapshot | `src/main/product/product-state.ts` | Main-owned phase、active/target/error 与 revision 发布 |
| `product:get-snapshot` / `product:snapshot-changed` / `product:command` | `src/main/product/product-ipc.ts` | listen-first snapshot handshake、安全 sender 与精确输入验证 |
| management preload bridge | `src/renderer/public/management-preload.cjs` | 仅暴露 snapshot、activate 和 exit 的最小 API |
| 管理中心选择/状态 UI | `src/renderer/management-renderer.ts` | 选择 launchable identity、启动/切换并显示真实状态 |

继续直接复用的生产模块包括：

- `src/main/desktop-session.ts`：`DesktopSession` 与 `SingleDesktopSessionGuard`。
- `src/main/desktop-production-activation.ts`：required IPC handler 安装顺序。
- `src/main/desktop-switch.ts`：`DesktopModelSwitchTransaction`、busy refusal 与 rollback。
- `src/main/local-package.ts`、`src/main/validator.ts`、`src/main/runtime-validator.ts`：manifest、文件摘要和 runtime 校验。
- `src/main/desktop-position-store.ts`、`src/main/desktop-presence.ts`、`src/main/desktop-dnd.ts`、`src/main/desktop-activity-area.ts`、Scale/Special/Drag controllers：沿用既有生产语义。
- `src/main/desktop-exit.ts` 与 `src/main/product/product-application.ts`：幂等退出、监听器静默、位置保存、Session/Tray/窗口释放和 `app.quit()` owner。

未修改 Spine renderer、动画参数、Scheduler 默认值、DND 或 Activity Area 算法。

## 5. 确定性测试

新增或扩展测试覆盖：

1. 首次激活成功与 Factory 创建失败。
2. 不存在、损坏和 duplicate-conflict 模型不可启动。
3. 重复请求不会创建第二个 Session。
4. catalog scan 后资源被修改时，启动前重新验证并拒绝。
5. 角色/皮肤/模型切换成功。
6. prepare 失败保留旧桌宠与 active identity。
7. activation 失败调用生产 Factory 真实 rollback。
8. rollback 也失败进入 `DEGRADED`，不保留虚假 active Session。
9. required IPC handler 在 renderer boot 前安装。
10. App 退出期间 pending/late activation 被 abort 或 dispose。
11. 管理中心关闭/重开保留 Coordinator、Session 与完整 snapshot，不重复监听。
12. App exit 完整 dispose 生产 Session；Tray exit 回调进入同一统一退出控制器。
13. Drag、Interact、Special busy refusal 以及旧 CLI、Scale、Special、Drag acceptance 不回归。

主要测试文件：

- `tests/production-desktop-session-factory.test.ts`
- `tests/desktop-session-coordinator.test.ts`
- `tests/installed-catalog.test.ts`
- `tests/product-ipc.test.ts`
- `tests/product-application.test.ts`

## 6. 完整验证

执行：`npm run verify`

结果：PASS。

- Vitest：48 个测试文件、381 项测试全部通过。
- strict TypeScript main/renderer：通过。
- Vite/Electron build：通过。
- runtime acceptance：2 个测试文件、3 项测试通过。
- player acceptance：通过。
- 默认 CLI desktop acceptance：通过。
- Special “阿米娅(医疗) / 寰宇独奏” acceptance：通过。
- non-Amiya “塑心 / 无我唯识” acceptance：通过。
- 生产角色/皮肤 `verify-switch` acceptance：通过，包含 single-session、125% scale、capability refresh 与 rollback transaction。
- Scheduler 实际运行模式仍为 `legacy`。

受限 sandbox 内运行文件系统原子 rename 时仍可能出现 Windows `EPERM`；最终完整 verify 在正常验收权限下重跑并全部通过，不计为产品回归。

## 7. 真实 Windows 产品验收

入口：使用真实 `npm run product`，通过 `SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT` 显式注入仓库现有 `assets/characters` 作为本轮受控验收根。该注入只用于开发/验收；没有移动、删除、自动迁移或将旧目录设为永久产品安装目录。

| 项目 | 实际操作与观察 | 结论 |
| --- | --- | --- |
| A. 首次激活 | 管理中心列出 25 个真实有效模型；选择“阿米娅(医疗) / 寰宇独奏 / 基建”并启动，状态经过 `ACTIVATING` 到 `ACTIVE`，出现 `SpinePet Desktop Preview` | PASS |
| B. 显示、动画与交互 | 产品入口创建真实透明生产窗口；同 build、同 Factory 的 default/Special/non-Amiya acceptance 验证 renderer、动画、Scale、Drag 与交互 | 自动 acceptance PASS；产品运行中的透明角色像素无法由当前截图接口可靠捕获，直接人工观感标记 INCONCLUSIVE |
| C. 角色/皮肤/模型切换 | 先切到“魔王 / 追悼 / 基建”，再在“追悼”和“默认”模型间切换；每次回到 `ACTIVE` 且 active identity 准确 | PASS |
| D. 20 次连续生产切换 | 在真实产品入口中完成 20 次连续切换；最终 snapshot revision 为 66，日志记录初次 activation 加 20 次生产 activation，未发现资源异常 | PASS |
| E. activation 失败与 rollback | 以 `SPINEPET_PRODUCT_ACCEPTANCE_FAIL_CREATE_AT=2` 启动；旧 Session 为“阿米娅(医疗) / 寰宇独奏”，切换“魔王 / 追悼”时第二次 create 失败；状态经历 rollback 后回到 `ACTIVE`，active identity 为旧模型；日志再次记录旧模型生产 activation，证明旧 Session 被真实重建 | PASS |
| F. 关闭管理中心 | 关闭普通管理窗口后，仅剩透明 `SpinePet Desktop Preview`；Session 未销毁 | PASS |
| G. 重开与状态准确 | 通过第二实例触发单实例聚焦并重建管理窗口；显示 `ACTIVE` 与实际“魔王 / 默认”一致，桌宠未重建 | PASS（非 Tray 点击） |
| H. Tray 退出 | 隐藏系统 Tray 无法由当前自动化稳定选择；没有用管理中心退出冒充 Tray 点击 | BLOCKED，需 owner 人工点击 |
| I. 延迟残留复查 | 正常产品与故障注入产品均通过统一 UI 退出；等待 3 秒后，仓库路径下 Electron Main、Renderer、GPU、Helper 进程均为 0 | PASS（统一退出）；Tray 入口仍随 H 阻塞 |

普通 CLI 补充验收：`npm run spinepet -- desktop "阿米娅(医疗)" --skin "默认"` 成功出现真实透明桌宠窗口；窗口关闭后 `Get-Process -Name electron` 未发现仓库 Electron 进程。透明 mouse-passthrough 阻止自动化定位右键菜单，因此普通交互式 CLI 的菜单切换动作未单独执行；真实切换和退出由 `verify-switch` 生产 acceptance 覆盖。

## 8. BLOCKED / INCONCLUSIVE 与 owner 最少人工步骤

### 8.1 BLOCKED：真实 Tray 点击

原因：SpinePet 图标位于 Windows 隐藏任务栏溢出区，当前安全自动化接口不能稳定选择该图标，且不允许使用 Windows 键导航。P1.1A 的相同历史说明保留；本轮新增的 Session dispose 和统一退出逻辑已有确定性测试，但 Tray 的真实点击链仍需要 owner 人工复验。

最少步骤：

1. 在 PowerShell 设置受控根：`$env:SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT = "<受控本地资源根>"`。
2. 运行 `npm run product`。
3. 在管理中心启动任一有效模型。
4. 关闭管理中心，确认桌宠仍运行。
5. 点击 SpinePet Tray 图标，选择“打开管理中心”，确认 active identity 正确。
6. 再次点击 Tray，选择“退出 SpinePet”。
7. 等待 3 秒，确认 Task Manager 中没有该仓库的 Electron/Main/Renderer/GPU/Helper 进程。

### 8.2 INCONCLUSIVE：产品运行中的直接视觉观感

透明 click-through 窗口在当前截图接口中显示为底层桌面，无法可靠捕获角色像素或命中角色右键菜单。真实窗口存在、状态和激活日志明确，且同 build 的生产 desktop acceptance 已覆盖渲染、动画和交互；owner 人工复验时只需额外观察角色动画并单击/拖动一次。

## 9. 失败恢复结果

- 首次 activation 失败：Session 为 `ERROR`，无 active identity；pending Session/guard 被释放，可以再次请求。
- 启动前 revalidation 失败：不调用 Factory，不改变 catalog 的静态 `launchable` 摘要，但本次命令返回受控错误。
- switch prepare 失败：旧 Session 保持运行，状态回到 `ACTIVE` 并保留错误信息。
- switch activation 失败：旧 Session 已被 dispose 后，通过相同生产 Factory 重新创建；实机故障注入验证恢复到旧 identity，且桌宠窗口存在。
- rollback 失败：进入 `DEGRADED`，active 为 null，不宣称恢复成功。
- exit 与迟到请求：Coordinator abort/stop 后代次失效；迟到创建结果立即 dispose，不能复活旧 Session。

## 10. 资源根与范围确认

- 产品默认安装根仍为 Electron `userData/character-packages`。
- 本轮实机通过显式 `ProductPaths`/环境注入使用本地受控资源根。
- `assets/characters` 未被移动、删除、复制或自动迁移，也未成为默认产品安装目录。
- 没有实现 PRTS 搜索/下载、generation + committed pointer、旧资源自动导入、last-active 自动恢复、Windows installer、多桌宠或管理中心整体视觉重设计。
- 没有修改 Scheduler、DND、Activity Area、Spine 动画或渲染参数。
- 不自动进入 P1.1C 或 P1.2。

## 11. 变更文件概览

新增生产文件：

- `src/main/production-desktop-session-factory.ts`
- `src/main/prepared-desktop-model.ts`
- `src/main/product/desktop-session-coordinator.ts`

主要扩展：

- `src/main/main.ts`
- `src/main/product/installed-catalog.ts`
- `src/main/product/product-application.ts`
- `src/main/product/product-entry.ts`
- `src/main/product/product-ipc.ts`
- `src/main/product/product-state.ts`
- `src/renderer/management-renderer.ts`
- `src/renderer/management.html`
- `src/renderer/management-style.css`
- `src/renderer/public/management-preload.cjs`

新增/扩展测试共 6 个核心测试文件，P1.1B 相对 P1.1A 最终完整测试数由 365 增至 381。

## 12. Git 状态与停止点

报告编写前：

- 分支：`codex/product-p1.1`。
- HEAD：`9ac35b872c248baa4722dffe347a501a46ecd70a`。
- B1/B2/B3 均为独立提交。
- working tree：clean。

本报告将作为独立文档提交。P1.1B 完成后停止，等待 owner 人工执行第 8 节 Tray 与透明桌宠观感复验；不自动进入 P1.1C、角色自动恢复、在线资源或新的技术债治理。

## 13. Owner 验收后 hotfix：产品右键菜单

日期：2026-10-27。

Owner 发现产品模式桌宠右键菜单中的“角色”和“皮肤”没有实际作用。根因是生产装配仍将这些菜单连接到旧 CLI/PRTS catalog：产品模式的角色回调显式提前返回，皮肤菜单读取的旧 catalog 在本地产品模式中不会填充。原测试只覆盖菜单模板和 Coordinator，未覆盖二者在产品入口中的接线。

修复内容：

- 新增 Main-side `ProductDesktopMenuController`，以 `ProductStateStore` catalog snapshot 生成当前角色的有效本地皮肤/模型选项。
- “角色 -> 更换角色…”打开现有管理中心，由用户选择其他已安装角色。
- “皮肤”直接列出当前角色的有效本地模型；同一皮肤存在多个模型类型时以“皮肤 · 模型类型”区分。
- 皮肤选择只提交稳定 `ModelIdentity` 给现有 `DesktopSessionCoordinator.activate()`，继续执行启动前 revalidation、busy refusal、生产切换与 rollback。
- invalid、duplicate-conflict、其他角色模型不进入当前皮肤菜单。
- 切换被 Drag/Interact/Special、prepare 或 activation 拒绝时自动打开管理中心，显示 Main snapshot 中的实际状态和错误。
- 旧 CLI 的 PRTS 角色提示与皮肤菜单行为不变；没有增加在线产品搜索或下载。

新增确定性测试 `tests/product-desktop-menu.test.ts`，覆盖角色入口、有效本地皮肤/模型过滤与 identity 路由、失败后打开管理中心。修复后的完整 `npm run verify`：49 个测试文件、384 项测试通过；TypeScript、build 与全部 Electron acceptance 通过。

真实 Windows 产品入口确认：

- 启动“凯尔希 / 时遗 / 基建”后，右键“皮肤”显示“时遗”和“默认”，当前项正确勾选，不再显示永久加载占位项。
- Special 动画期间选择另一皮肤，被既有 `special-active` 规则拒绝，旧桌宠保持运行且管理中心状态仍为 `ACTIVE`。
- 当前透明原生菜单的二级菜单点击在自动化环境中不能稳定命中；成功 Coordinator 路由由确定性测试覆盖，建议 owner 人工再执行一次空闲态皮肤切换。

该 hotfix 不进入 P1.1C，不修改 Scheduler、Spine Renderer、PRTS 管线、资源 generation store 或 Windows installer。

## 14. Owner 最终人工验收与冻结结论

日期：2026-10-27。

本节记录第 8 节和第 13 节之后取得的 owner 人工验收证据。此前自动化环境所记录的 `BLOCKED` / `INCONCLUSIVE` 状态保留为当时的历史事实，不予删除或改写；下表补充其后续人工结论。

| 验收项 | 后续 owner 人工结果 | 最终结论 |
| --- | --- | --- |
| 真实透明桌宠显示 | 角色像素、透明窗口与桌面合成显示正常 | PASS |
| 动画与交互 | 动画播放、点击和拖动交互正常 | PASS |
| 空闲态原生右键皮肤/模型切换 | 可列出并切换当前角色的有效本地皮肤/模型，实际 Session 与管理中心状态一致 | PASS |
| “角色 -> 更换角色…” | 能够重新打开管理中心并进行已安装角色选择 | PASS |
| 关闭管理中心 | 桌宠继续运行，唯一 DesktopSession 未重建或销毁 | PASS |
| Tray 重新打开管理中心 | 真实 Windows Tray 点击能够重新创建并显示管理中心，active 状态准确 | PASS |
| Tray Exit | 真实 Windows Tray Exit 完成统一退出，桌宠、管理中心和应用进程正常释放 | PASS |

P1.1B 最终冻结范围包含：

- B1：`540ab3f498110e26af4a62844812d80601918727`。
- B2：`fc380e299849040dd57023be70d28e9dae7debdc`。
- B3：`9ac35b872c248baa4722dffe347a501a46ecd70a`。
- 初版验收报告：`743f9cf7e686c5a30a17aa224f49b71de0eecb91`。
- 产品右键菜单 hotfix：`484cc7ceb9fc9383322c1602fec0b0e7cf2b80fd`。
- 本节对应的最终冻结验收文档提交。

Owner 已确认 P1.1B 最终人工验收全部通过。冻结后停止，不开始 P1.1C，不实施 PRTS 产品搜索/下载、generation store、Windows 打包、Scheduler、Spine Renderer 或动画参数变更。
