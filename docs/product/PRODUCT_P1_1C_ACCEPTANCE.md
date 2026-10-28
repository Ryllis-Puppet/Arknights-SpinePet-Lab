# Productization P1.1C 验收报告

- 验收日期：2026-10-27 至 2026-10-28
- 分支：`codex/product-p1.1c`
- P1.1B 冻结提交：`a69ae159d0d0c9c3187e62c902a0b175e7a1f96d`
- P1.1B annotated tag：`product-p1.1b`（tag object `9037e5f5cdfa78b0513729d3eee3a123a6d0fb31`）
- 持久化提交：`288c736b381754ff47e31092988df38a33bde2b8`
- 启动恢复提交：`0e7c46c968b0efd01ca0a46875e6aed230ba8e0c`
- 验收报告：本提交

## 1. 结论

P1.1C 已实现最后一次成功激活模型的持久化，以及产品模式重启后的单次自动恢复。持久化只发生在真实生产 `DesktopSession` 首次激活或切换成功之后；搜索、选择、prepare、下载完成、activation 失败和 rollback 均不会伪造新的运行 identity。产品启动先建立 App-level 生命周期、单实例处理和 Tray，再读取 settings、扫描 `InstalledCatalog`、重新校验资源与 runtime，并通过现有 `DesktopSessionCoordinator` 和 `ProductionDesktopSessionFactory` 恢复唯一桌宠 Session。

完整 `npm run verify` 通过：49 个测试文件、397 项单元测试通过，strict TypeScript、build、runtime/player/default desktop/Special/non-Amiya/switch acceptance 全部通过，Scheduler 仍为 `legacy`。

真实 Windows 隔离验收完成首次启动、默认阿米娅自动恢复、切换到“寰宇独奏”后重启恢复、Activity Area/Home Anchor 持久化、资源损坏后的受控失败与手动改选、单实例重开管理中心，以及统一退出后的延迟进程清理。自动化能够通过原生菜单修改 Activity Area，但透明桌宠窗口的 mouse-passthrough 使安全 UI 自动化无法命中角色像素执行真实鼠标拖动；该单项保留为 owner 最少人工复验，不以窗口系统菜单移动冒充拖动。

未创建或修改任何冻结标签；未进入 P1.2。

## 2. 开发基线

- 从 `product-p1.1b` 创建独立分支 `codex/product-p1.1c`。
- 分支起点与 tag peel 均为 `a69ae159d0d0c9c3187e62c902a0b175e7a1f96d`。
- annotated tag object 为 `9037e5f5cdfa78b0513729d3eee3a123a6d0fb31`，本阶段未修改该 tag。
- 起始 working tree 为 clean。
- 起始基线测试：49 个测试文件、384 项测试全部通过。
- 受限 sandbox 对 `%TEMP%` 下的原子 rename 会返回 Windows `EPERM`；基线与最终验证均在正常验收权限下重跑并通过。

## 3. 独立提交与实现

### 3.1 持久化节点

提交：`288c736b381754ff47e31092988df38a33bde2b8`（`feat(product): persist last active model`）

- `ProductSettingsV1` 新增可选 `lastActiveModel`，只保存 `characterId`、`skinId`、`modelId` 三个稳定字段。
- settings parser 对 identity 逐字段校验；损坏 JSON、schema 不匹配或非法 identity 走既有明确错误路径。
- `ProductSettingsStore.saveLastActiveModel()` 复用原子临时文件提交，并以串行 write tail 保证旧异步写不会覆盖后来的成功结果。
- `DesktopSessionCoordinator` 只在生产 Factory 返回真实成功 Session 后提交 identity。
- 首次 activation 成功和 switch 成功更新 identity；prepare/activation 失败不写入失败目标。
- rollback 成功或失败都保留最后一次已成功提交的 identity，不根据 UI phase 或推测的 runtime 状态写入。
- settings 写入失败发布 `SETTINGS_WRITE_FAILED` 明确错误，但已经正常运行的桌宠继续保持 `ACTIVE`。
- settings 不保存绝对模型路径，也不复制 `desktop-positions.json` 中的位置、Home Anchor 或 Activity Area 数据。

### 3.2 启动恢复节点

提交：`0e7c46c968b0efd01ca0a46875e6aed230ba8e0c`（`feat(product): restore last active model on startup`）

- `ProductApplication.start()` 先安装 IPC、second-instance handler 和 Tray，再读取 product settings、扫描 catalog 并发布 catalog snapshot。
- 没有 `lastActiveModel` 时打开管理中心空状态；存在 identity 时只执行一次自动恢复。
- 恢复从 catalog 按稳定 identity 查找，并通过 `InstalledCatalog.prepareInstalled()` 重新校验 manifest、摘要和 runtime。
- 恢复继续走同一个 `DesktopSessionCoordinator` 与 `ProductionDesktopSessionFactory`，没有第二套 Session 创建路径。
- 恢复成功只显示桌宠，不强制弹出管理中心；管理中心仍可由 Tray 或 second-instance 路径重开。
- 恢复失败不重试、不联网下载、不修复或删除资源；打开管理中心显示错误与其余可用模型，并保留旧 identity，直到用户成功启动新模型才覆盖。
- `ProductApplication` 只在本次 App 生命周期启动时执行恢复；管理中心关闭/重开和第二实例不会再次执行。
- `DesktopSessionCoordinator.beginExit()` 使 pending prepare/activation 失效，停止 transaction，并让既有 `DesktopExitController` 在 Session 最终 dispose 前继续完成位置保存。
- `main.ts` 仍由原有 `DesktopExitController` 拥有统一退出顺序；`SingleDesktopSessionGuard` 仍是唯一 guard。

## 4. 确定性测试

新增或扩展测试覆盖：

1. 首次启动没有 settings，打开管理中心且不恢复。
2. settings JSON 损坏、schema 不匹配和非法 identity。
3. 首次生产 activation 成功后保存 identity。
4. switch 成功后更新 identity。
5. prepare 或 activation 失败不覆盖旧 identity。
6. rollback 成功与 rollback 失败均保留最后成功 identity。
7. 重启后按角色、皮肤和模型 identity 恢复。
8. 资源不存在或损坏时进入管理中心并显示 catalog。
9. 恢复失败后可以手动激活其他有效模型。
10. 自动恢复与退出交叉，迟到结果不能重建窗口。
11. settings 写入失败不停止已运行桌宠，异步写入顺序不倒退。
12. second instance 不重复恢复，单实例锁与单 Session 不回归。
13. 位置、Home Anchor、Activity Area 的既有 store/恢复路径不回归。
14. legacy Scheduler、旧 CLI、default/Special/non-Amiya/switch acceptance 不回归。

主要扩展文件：

- `tests/product-settings.test.ts`
- `tests/desktop-session-coordinator.test.ts`
- `tests/product-application.test.ts`

## 5. 完整自动验证

执行：`npm run verify`

结果：PASS。

- Vitest：49 个测试文件、397 项测试全部通过。
- strict TypeScript main/renderer：通过。
- Vite/Electron build：通过。
- runtime acceptance：2 个测试文件、3 项测试通过。
- player acceptance：通过。
- 默认 desktop CLI acceptance：通过。
- Special “阿米娅(医疗) / 寰宇独奏” acceptance：通过。
- non-Amiya “塑心 / 无我唯识” acceptance：通过。
- 生产模型 switch acceptance：通过。
- Scheduler 日志与状态：`legacy`。

## 6. 真实 Windows 隔离环境

本轮没有使用日常 Electron userData，也没有直接破坏仓库的日常角色资源：

- 隔离根：`.cache/p1.1c-acceptance-20261027-213553`
- 隔离 userData：`.cache/p1.1c-acceptance-20261027-213553/user-data`
- 隔离资源根：`.cache/p1.1c-acceptance-20261027-213553/character-packages`
- 资源副本：从仓库受控 `assets/characters` 复制 101 个文件，共 21,304,457 bytes。
- 产品启动使用 Electron `--user-data-dir=<隔离 userData>`。
- catalog 使用 `SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT=<隔离资源根>`。
- 没有移动、删除或修改日常用户 settings、日常 userData 或原始 `assets/characters`。
- 资源损坏验收仅把隔离副本中的目标 `.skel` 临时改名为 `.acceptance-broken`，验收后已原名还原并核对长度 748,093 bytes。

## 7. 真实 Windows 重启验收

| 项目 | 实际操作与观察 | 结论 |
| --- | --- | --- |
| A. 首次启动 | 隔离 userData 无 settings；产品打开管理中心并列出 25 个模型。选择“阿米娅(医疗) / 默认 / 基建”后状态从 `ACTIVATING` 到 `ACTIVE`，出现真实桌宠窗口；正常退出后 `product-settings.json` 仅包含稳定 identity | PASS |
| B. 默认模型自动恢复 | 使用相同隔离环境重启；只出现 `SpinePet Desktop Preview`，无需再次点击启动，管理中心未被强制打开；日志记录默认阿米娅生产 Session | PASS |
| C. 切换与新 identity 恢复 | 在真实管理中心切换到“阿米娅(医疗) / 寰宇独奏 / 基建”，状态从 `SWITCH_ACTIVATING` 回到 `ACTIVE`，settings 原子更新；正常退出重启后自动恢复“寰宇独奏”，second-instance 重开管理中心显示相同 active identity，未创建第二个桌宠 Session | PASS |
| D. 位置、Home Anchor、Activity Area | 通过桌宠原生菜单把 Activity Area 从 `FREE` 改为 `NEARBY`；隔离 `desktop-positions.json` 同时保留默认与特殊皮肤的独立 position/Home Anchor，重启后仍为 `NEARBY` 且特殊皮肤继续使用原有 anchor 语义 | PASS（store/重启）；真实鼠标拖动见第 10 节 |
| E. 资源缺失/损坏 | 临时隔离“寰宇独奏” skeleton；重启只打开管理中心，没有桌宠窗口。UI 显示具体缺失文件、该模型“校验失败”和其余 24 个有效模型；没有联网下载或自动修复，settings 仍保留失败前的特殊皮肤 identity | PASS |
| E.1 手动恢复 | 在同一失败界面选择“阿米娅(医疗) / 默认 / 基建”，状态从 `ERROR` 经 `ACTIVATING` 到 `ACTIVE`；只有成功后 settings 才覆盖为默认 identity；随后还原隔离 skeleton | PASS |
| F. 统一退出 | 分别从桌宠原生退出菜单和管理中心退出按钮进入既有 `DesktopExitController`；等待 3 秒后，以隔离根过滤 Main、Renderer、GPU、Helper，相关进程数为 0 | PASS |

补充观察：

- settings 首次保存内容没有绝对路径、position、Home Anchor 或 Activity Area。
- `desktop-positions.json` 最终仍为独立 version 2 文档，`activityAreaMode` 为 `NEARBY`，默认与特殊皮肤各有独立 position 和 Home Anchor。
- second-instance 只重开管理中心，primary 继续运行；没有重新触发 catalog restore 或创建第二个 Session。
- 恢复失败日志只有一次 `prepareInstalled` 失败，没有循环创建 Session。
- 恢复失败时没有残留桌宠窗口；随后手动成功激活证明 guard lease、IPC handler 和窗口边界已经释放干净。

## 8. 失败、rollback 与写入结果

- prepare 失败：旧 identity 不变，不调用持久化提交。
- 首次 activation 失败：不生成 `lastActiveModel`。
- switch activation 失败、rollback 成功：保留旧 identity，与真实恢复后的旧 Session 一致。
- switch activation 失败、rollback 也失败：保留最后一次已成功提交 identity，不把 `DEGRADED` 或失败目标伪造成运行状态。
- settings 原子写入失败：发布明确错误，当前生产桌宠继续运行。
- 并发写入：序列化提交保证较早开始但较晚完成的旧写不会覆盖新的成功 identity。
- 自动恢复资源校验失败：不删除旧 identity；真实 Windows 验收确认只有用户成功启动默认模型后才覆盖。
- exit 交叉：AbortSignal 和 Coordinator command generation 使迟到的 prepare/activation 结果失效并释放，不能重新创建桌宠窗口。

## 9. 范围确认

本阶段没有实施：

- PRTS 产品搜索、下载或 generation store。
- 资源自动迁移或自动修复。
- Scheduler 模式更改。
- `userScale` 持久化。
- Spine Renderer 或动画行为修改。
- 全新角色管理 UI 重设计。
- Windows Installer。
- 多桌宠实例。

继续保持 `SingleDesktopSessionGuard` 唯一；没有创建第二套 guard 或恢复专用 Session 实现。

## 10. 未完成事项与 owner 最少人工复验

### 10.1 真实鼠标拖动

当前 Windows 安全自动化能够捕获透明桌宠、打开原生菜单并修改 Activity Area，但桌宠窗口的 mouse-passthrough 使自动化输入的 drag 起点被 Windows 判定为下层窗口。尝试先关闭“请勿打扰”、激活桌宠窗口并重新捕获角色像素后，安全命中检查仍拒绝 drag。没有绕过该检查，也没有用系统窗口移动冒充角色拖动。

既有 Drag/position/Home Anchor 自动测试和完整 `npm run verify` 均通过，真实原生菜单、`NEARBY` 写入与重启恢复也已通过。owner 最少人工步骤：

1. 以任意隔离 userData 和有效本地资源根启动产品。
2. 把 Activity Area 设为“附近活动”。
3. 直接拖动角色到明显不同位置后正常退出。
4. 重启，确认角色位置与 Home Anchor 语义保持。

该项是本报告唯一未由自动化直接完成的真实鼠标动作。

## 11. Git 状态与停止点

报告编写前：

- 分支：`codex/product-p1.1c`。
- HEAD：`0e7c46c968b0efd01ca0a46875e6aed230ba8e0c`。
- working tree：clean。
- `product-p1.1b` 仍 peel 到 `a69ae159d0d0c9c3187e62c902a0b175e7a1f96d`。
- 持久化、启动恢复为两个独立提交；本报告作为第三个独立验收提交。

提交本报告后停止，等待 owner 执行第 10 节的真实拖动复验并进行 P1.1C 人工验收。不自动创建 `product-p1.1c` tag，不冻结 P1.1C，不进入 P1.2。

## 12. Owner 最终人工验收与冻结结论

确认日期：2026-10-28。

第 10 节记录的是 Codex 自动化验收当时的真实限制：Windows 安全自动化无法穿过透明桌宠的 mouse-passthrough 命中角色像素，因此没有自动执行真实鼠标拖动。该历史记录原样保留，不回写为自动化通过，也不以系统窗口移动、截图、PID、日志或推测代替人工证据。

Owner 随后在真实 Windows 环境中完成并确认：

1. 鼠标可以直接拖动透明桌宠。
2. `NEARBY` 模式下拖拽会正确更新 Home Anchor。
3. 正常退出后重新启动，会自动恢复上次成功角色。
4. 桌宠位置及活动中心能够正确恢复。
5. 退出后没有本项目进程残留。

以上五项为 owner 人工确认，不是 Codex 自动化观察。由此，第 10 节的真实 Drag 阻断项已由 owner 人工验证通过，P1.1C 最终 Windows 人工验收结论为 PASS。

冻结前 Codex 另行执行完整 `npm run verify`，自动化证据为：

- Vitest：49 个测试文件、397 项测试全部通过。
- strict TypeScript main/renderer：通过。
- production build：通过。
- runtime acceptance：2 个测试文件、3 项测试通过。
- player、默认 desktop、Special、non-Amiya 和生产 switch Electron/WebGL acceptance：全部通过。
- Scheduler 默认值与实际 acceptance 状态保持 `legacy`。
- 原 CLI 桌宠入口及角色/皮肤切换 acceptance 未回归。
- acceptance 完成并等待 3 秒后，以仓库路径过滤 Electron Main、Renderer、GPU 与 Helper，残留进程数为 0。

本轮最终冻结只修改本验收文档，不修改正式生产功能代码。正式冻结提交将创建 annotated tag `product-p1.1c`；既有 `product-p1.1b`、`product-p1.1a`、`product-p1.0` 和 `debt-convergence-v2-final` 保持不变。冻结完成后停止，等待下一阶段指令，不进入 P1.2。
