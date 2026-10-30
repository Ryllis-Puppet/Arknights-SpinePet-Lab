# Arknights-SpinePet-Lab P1.3B-0 UI/UX 基线审查

审查日期：2026-10-30（Asia/Shanghai）

## 0. 审查范围、基线与证据边界

- 冻结基线：commit `b7a7012ebcd2424a84fc83660b46dda66fa9422d`，annotated tag `product-p1.3a-lifecycle`。
- 审查分支：`codex/product-p1.3b`，从上述 commit 创建；未移动、覆盖或修改任何历史标签。
- 冻结验证事实沿用 P1.3A-0：`60 files / 471 tests PASS`，Scheduler 默认 `legacy`。
- 本轮只读审查 Management BrowserWindow、Renderer、Preload、`ProductStateStore`、Product IPC、桌宠原生右键菜单、系统 Tray、设置与持久化入口；没有修改生产代码、样式、布局、IPC 或业务逻辑。
- 真实 Windows 记录使用 `.cache/p1.3b-ui-audit-20261030` 下的全新隔离 `user-data` 与 `character-packages`。审查结束后通过产品统一退出清理进程；未访问或修改日常 Electron userData、日常 settings 或日常已安装资源。
- PRTS 搜索“阿米娅(医疗)”来自真实在线目录。安装失败、重试和字节进度使用既有 Main-only `SPINEPET_PRODUCT_ACCEPTANCE_DOWNLOAD_BASE_URL` loopback 流式源；它只替代资源 bytes，真实经过现有下载、校验、Generation Store 提交、Catalog 刷新与 Session 激活链路，不是模拟 UI。第一次连接被拒绝形成真实 `FAILED`；随后受控源运行后形成真实下载进度与成功提交。
- Session 切换失败使用既有 `SPINEPET_PRODUCT_ACCEPTANCE_FAIL_CREATE_AT=2` 故障注入；目标 activation 失败后旧 Session 被真实重建，`lastActiveModel` 仍为旧的“阿米娅(医疗) / 寰宇独奏 / 基建”。
- 透明桌宠窗口启用 mouse passthrough，当前自动化不能可靠命中角色像素或其原生右键菜单；本轮不以管理中心点击冒充原生菜单点击。菜单结构与状态契约采用源码证据，并引用 P1.3A-0 已完成的 Owner 人工验收结论。

## 1. 当前产品界面结构图

```text
Electron App（Product / Tray-owned lifecycle）
├─ System Tray（App 级单例）
│  ├─ 单击图标 → 打开/聚焦管理中心
│  ├─ 打开管理中心
│  └─ 退出 SpinePet
├─ Management BrowserWindow（0 或 1，可关闭后重建）
│  └─ 单页纵向滚动 Renderer
│     ├─ 页头：产品名、总状态/错误
│     ├─ 当前桌宠摘要：空态或 active 角色/时装/模型
│     ├─ 添加角色（PRTS）
│     │  ├─ 准确名称输入、查找、查询取消
│     │  ├─ 搜索结果：干员 → 多时装 → 基建模型
│     │  ├─ 整干员全部基建时装下载/取消/重试
│     │  └─ 已安装模型的启动/切换
│     ├─ 我的角色（InstalledCatalog 表格）
│     │  ├─ 角色、皮肤、模型类型
│     │  ├─ 安装有效性、校验失败原因
│     │  └─ 行选择 → 页底启动/切换按钮
│     ├─ 诊断状态：App / Session / Scheduler / Settings / revision
│     └─ 页脚：关闭语义提示、退出 SpinePet
└─ Desktop BrowserWindow（0 或 1，透明桌宠）
   └─ 原生右键菜单
      ├─ 角色 → 更换角色…（打开管理中心）
      ├─ 皮肤 → 当前角色的本地有效基建时装/模型
      ├─ 尺寸 → 75% / 100% / 125%
      ├─ 活动范围 → 自由活动 / 附近活动
      ├─ 请勿打扰 → checkbox
      └─ 退出
```

结构证据：`src/renderer/management.html:9-87` 定义单页区域；`src/main/product/product-entry.ts:191-210` 创建 900×640、最小 720×520 的管理窗口并关闭菜单栏；`src/main/desktop-menu.ts:31-88` 定义桌宠原生菜单；`src/main/product/product-tray.ts:26-37` 定义 Tray。

### 1.1 Management BrowserWindow

- 普通、不透明、初始隐藏，页面加载完成后才 `show()`/`focus()`；重复打开时复用并聚焦现有窗口，窗口被关闭后下次重新创建（`management-window.ts:39-86`）。
- 默认 900×640，最小 720×520，`useContentSize: true`，隐藏菜单栏（`product-entry.ts:191-210`）。
- 安全边界为 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`（`product-entry.ts:202-208`）。
- 标题栏最小化是普通 Windows 最小化；标题栏关闭会销毁 Management window，但不会退出 Product App。没有 close-to-hide 拦截，也没有专用“最小化到托盘”命令。

### 1.2 Renderer 与 Preload

- Renderer 只消费带 revision 的 `ProductSnapshot`。连接顺序是先订阅、缓存事件，再获取 initial snapshot，最后按 revision 去重合并，避免 get/subscribe 竞态（`management-snapshot.ts:10-35`）。
- Preload 只暴露 `getSnapshot`、`onSnapshot`、`requestExit`、`activate`、`search`、`cancelSearch`、`installCharacter`、`cancelInstall`（`management-preload.cjs:3-29`）；没有 Node、任意 IPC、路径或 URL 能力。
- IPC 只授权当前管理窗口的 `webContents`，命令对象必须匹配精确 schema；非法 sender 或 payload 被拒绝（`product-ipc.ts:33-67`）。

### 1.3 Tray 与原生菜单

- Tray 单击和“打开管理中心”调用同一 `openManagement()`；“退出 SpinePet”只接受第一次请求（`product-tray.ts:26-56`）。
- Product 模式的 host owner 是 `TRAY`；`window-all-closed` 只委托 `DesktopHostLifecycle`，Tray owner 不因所有 BrowserWindow 关闭而退出（`main.ts:150`、`main.ts:2897-2899`、`desktop-host-lifecycle.ts:47-52`）。
- 桌宠菜单切换只列出当前角色、有效、launchable、基建模型；同一皮肤有多个模型时 label 追加稳定 `modelId`（`product-desktop-menu.ts:28-50`）。
- Drag、Session switch、Special、Interact 或 Exit 期间会禁用角色/皮肤切换；失败会打开管理中心显示 Main snapshot（`main.ts:1805-1843`、`product-desktop-menu.ts:53-64`）。

## 2. 页面、功能与交互盘点

| 区域 | 用户可见内容 | 操作 | Main 真值/约束 |
| --- | --- | --- | --- |
| 页头 | “管理中心”、总状态或错误 | 无 | `app.phase`、`session.phase/error`；命令 Promise 也会直接改写同一 DOM 文本 |
| 当前桌宠 | 空态；或角色、时装、基建模型 | 无 | `session.active`；关闭管理中心不会停止 Session |
| PRTS 搜索 | 准确名称输入、查找、取消、结果摘要 | 查找、取消 | 同一时间一个 active search；新查询 supersede 旧查询；Main 保存可信 `searchId` |
| 搜索结果 | 干员、多时装、基建模型、安装状态、能力摘要 | 整干员下载、取消/延迟停止、重试、已安装项启动/切换 | 产品只投影 `modelType === "基建"`；无基建模型的时装仍显示为 unavailable |
| 我的角色 | 本地模型表、有效/失败、失败原因 | 选择有效行；页底启动/切换 | InstalledCatalog 只允许 valid + launchable identity；失败项不可选 |
| Session 操作 | “启动桌宠”或“切换桌宠” | 启动/切换 | 同一时间最多一个 activation/switch；安装成功不会自动启动 |
| 诊断状态 | App、Session、Scheduler、Settings、revision | 无 | 直接暴露内部枚举与 snapshot revision；Scheduler 只读 |
| 页脚 | “关闭窗口不会退出 SpinePet” | 退出 SpinePet | 进入统一 Exit；不是只关管理窗口 |

当前仓库 `assets/characters` 的只读盘点为 11 个角色、25 个基建模型。管理中心不会展示旧正面/背面模型；搜索结果和桌宠皮肤菜单也只使用基建模型。

## 3. 完整功能与状态矩阵

### 3.1 App、设置与 Catalog

| 状态 | 触发 | 当前 UI | 行为/下一步 |
| --- | --- | --- | --- |
| App `BOOTING` | Store 初始值 | 页头“应用正在启动…”；诊断 BOOTING | 加载 settings、扫描 Catalog |
| App `READY` | 启动流程成功 | 诊断 READY | 正常接受搜索、安装、Session 命令 |
| App `DEGRADED` | settings/catalog/window 启动异常 | 诊断 DEGRADED；Catalog 可能 ERROR | 强制尝试打开管理中心；错误主要依赖 status 文本 |
| App `EXITING` | 管理中心/Tray/桌宠菜单退出 | “正在安全退出…”；按钮禁用 | 停止搜索和安装，清理 Session、窗口、Tray、IPC 后退出 |
| Settings `LOADING` | 初始 | “正在加载” | 无设置操作入口 |
| Settings `MISSING` | 首次启动 | “首次启动（使用默认设置）” | 不写空 settings；首次成功激活才保存 `lastActiveModel` |
| Settings `VALID` | v1 JSON 有效 | “已加载” | 启动时尝试一次恢复 `lastActiveModel` |
| Settings `CORRUPT` | JSON/schema 无效 | “设置损坏（已安全回退）” | 使用默认设置并报告错误；不提供 UI 修复/重置 |
| Catalog `LOADING` | 启动扫描中 | “正在扫描受控资源目录…” | 表格/空态等待 |
| Catalog `READY` + empty | 无可见模型 | 空态 | 引导 PRTS 添加角色 |
| Catalog `READY` + entries | 扫描完成 | 表格；显示 valid/invalid 与原因 | valid + launchable 行可选 |
| Catalog `READY` + scanErrors | 部分目录错误 | 拼接所有扫描错误 | 其余有效项仍可用 |
| Catalog `ERROR` | 启动扫描整体失败 | “扫描失败”或 `scanErrors` | App 同时 DEGRADED |

设置持久化边界：`product-settings.json` v1 只定义 `lastActiveModel` 和 `managementWindowBounds`（`product-settings.ts:13-17`）。当前产品只接通 `saveLastActiveModel()`（`product-settings.ts:73-83`）；`managementWindowBounds` 只被解析，没有任何窗口读取或保存调用，因此管理中心每次重建回到默认尺寸/位置。桌宠位置、Home Anchor 和活动范围使用独立 `desktop-positions.json`（`main.ts:1471-1473`、`main.ts:1793-1800`、`main.ts:1854-1859`）。尺寸只在当前 App 生命周期的 scale owner 中保持；手动 DND 也没有设置持久化入口。

### 3.2 搜索

| 状态 | 当前 UI | 可操作性 | 契约 |
| --- | --- | --- | --- |
| `IDLE` | 输入准确角色名称 | 查找 | 空输入由 Renderer 拦截 |
| `SEARCHING` | “正在查询…” | 查找禁用、取消显示 | AbortController；新请求 supersede 旧请求 |
| `SUCCEEDED` | 角色、时装、基建模型、数量摘要 | 可下载；已安装项可启动/切换 | Main 生成可信 `searchId`，Renderer 不获得 URL/路径 |
| `NOT_FOUND` | Main 的未找到消息，红色 | 可重新输入查找 | 与网络/解析失败区分 |
| `FAILED` | 经过公共文案映射的失败，红色 | 可重试查找 | 网络、重定向、页面结构、meta 损坏分别归类 |
| `CANCELLED` | “已取消查询…” | 可再次查找 | 迟到结果不再发布 |

源码：状态定义在 `product-state.ts:31-55`；迁移在 `product-search-controller.ts:56-169`；面向用户的脱敏错误映射在 `product-search-controller.ts:250-264`。

### 3.3 整干员基建时装批量安装

| 批量状态 | 当前 UI | 取消语义 | 后续 |
| --- | --- | --- | --- |
| `IDLE` | “下载该干员全部基建时装” | 无 | Main 根据可信 searchId 重建整个干员 selection |
| `QUEUED` | “正在准备安装”；完成/总数/失败数 | 可取消 | valid + launchable 项标记 `ALREADY_INSTALLED` 并跳过 |
| `DOWNLOADING` | 当前时装、文件数、真实 bytes、总大小或未知、总完成数 | 立即 abort 当前资源流 | partial/staging 不提交 |
| `VERIFYING` | “正在校验资源完整性与 Runtime” | 可取消 | 未通过不更新 pointer |
| `COMMITTING` | “正在安全提交” | 按钮语义变为“完成当前时装后停止” | 不打断原子 pointer 提交；提交后停止剩余项 |
| `INSTALLED` | “全部基建时装已安装” | 无 | Catalog 刷新；不会自动激活、不会写 `lastActiveModel` |
| `PARTIAL` | 已安装/总数、失败数；逐项失败原因 | 无 | “重试缺失或失败的基建时装” |
| `FAILED` | “基建时装安装失败，请重试” | 无 | 重试重新查询 Catalog，只处理缺失/损坏项 |
| `CANCELLED` | “批量安装已取消”及计数 | 无 | 已成功提交项保留，剩余项标记取消 |

逐项状态完整集合：`PENDING`、`ALREADY_INSTALLED`、`DOWNLOADING`、`VERIFYING`、`COMMITTING`、`INSTALLED`、`FAILED`、`CANCELLED`（`product-state.ts:95-104`）。批量 Coordinator 的开始、取消、部分成功和终态见 `character-install-coordinator.ts:50-110`、`character-install-coordinator.ts:128-200`、`character-install-coordinator.ts:299-315`。

`ProductState.download` 仍保留旧的单模型下载状态（`IDLE` 至 `CANCELLED`），但当前 Product entry 没有实例化 `DownloadJobCoordinator`，Renderer 也不读取 `snapshot.download`。当前用户可见真值是 `characterInstall`；P1.3B-1 不应基于 dormant `download` 字段设计第二套进度 UI。

### 3.4 Session 启动、切换、失败与回滚

| Session 状态 | 当前 UI | 状态契约 |
| --- | --- | --- |
| `NONE` | “当前没有运行中的桌宠” | 无 active/target |
| `ACTIVATING` | “桌宠状态：ACTIVATING”；启动/切换禁用 | prepare installed → create runtime；成功后才 ACTIVE 与持久化 |
| `ACTIVE` | 当前角色/时装；“正在运行 基建 模型” | 唯一 active Session；同 identity 切换直接成功、不重建 |
| `SWITCH_PREPARING` | 内部英文枚举 | 旧 Session 仍在；prepare 失败不销毁旧 Session |
| `SWITCH_ACTIVATING` | 内部英文枚举 | 已进入 replacement；旧 Session 已释放，创建目标 |
| `ROLLING_BACK` | 内部英文枚举 | 目标创建失败，真实重新创建旧模型 |
| `ERROR` | `session.error.message` | 首次 activation 失败，无 active Session |
| `DEGRADED` | `session.error.message` | 目标 activation 与旧模型 rollback 均失败，无可声称的 active Session |

首次激活契约见 `desktop-session-coordinator.ts:60-105`。切换成功、rollback success 和 rollback failed 分支见 `desktop-session-coordinator.ts:134-188`。成功 activation/switch 后才保存稳定 identity（同文件 `:89`、`:167`、`:219-240`）。本轮受控实测目标 activation 失败后状态回到 `ACTIVE`，当前角色和 `lastActiveModel` 均保持“寰宇独奏”。

### 3.5 窗口、重开、自动恢复与退出

| 场景 | 当前行为 |
| --- | --- |
| 首次启动、无 `lastActiveModel` | 扫描完成后打开管理中心 |
| 有 `lastActiveModel` 且恢复成功 | 自动恢复桌宠，不强制打开管理中心 |
| 恢复失败 | 打开管理中心；保留原 identity，直到另一次成功激活才覆盖 |
| 管理中心已开时再次打开 | `show()` + `focus()`，不创建第二窗口 |
| 关闭管理中心 | 销毁该 BrowserWindow；Tray、搜索/安装 owner、DesktopSession 继续存在 |
| Tray 单击/菜单打开 | 重建管理窗口，从 Main snapshot 恢复当前状态 |
| 第二实例 | 单实例 owner 接收事件，只重开/聚焦 primary 管理中心 |
| 所有 BrowserWindow 关闭 | Product 为 Tray owner，App 继续运行 |
| 管理中心退出按钮 / Tray 退出 / 桌宠菜单退出 | 汇入 ProductApplication/既有 DesktopExitController 的统一退出链 |

启动/恢复/重开见 `product-application.ts:43-102`；退出见 `product-application.ts:106-135`。本轮实测关闭管理中心后只剩一个 `SpinePet Desktop Preview`；以相同隔离 userData 启动第二实例后只重开一个管理中心，旧 Session 仍为 ACTIVE，没有第二桌宠。

## 4. 真实 Windows 界面截图索引

所有文件位于 `docs/product/screenshots/p1.3b-ui-audit/`，均由本轮真实 Electron Product BrowserWindow 捕获。

| # | 文件 | 状态与证据 |
| --- | --- | --- |
| 01 | [01-first-launch.jpg](screenshots/p1.3b-ui-audit/01-first-launch.jpg) | 全新隔离 userData；READY / NONE / legacy / Settings MISSING；Catalog 空 |
| 02 | [02-prts-search-result.jpg](screenshots/p1.3b-ui-audit/02-prts-search-result.jpg) | 真实 PRTS 查询“阿米娅(医疗)”成功，摘要为 2 套时装 / 2 个基建模型 |
| 03 | [03-multi-skin-list.jpg](screenshots/p1.3b-ui-audit/03-multi-skin-list.jpg) | 同一真实搜索结果的“寰宇独奏”“默认”两套时装，均未安装 |
| 04 | [04-install-failed.jpg](screenshots/p1.3b-ui-audit/04-install-failed.jpg) | loopback 不可达导致两项真实网络失败；0/2、失败 2、可重试 |
| 05 | [05-install-progress.jpg](screenshots/p1.3b-ui-audit/05-install-progress.jpg) | 受控 loopback 流式下载中的真实文件/byte 进度与取消按钮 |
| 06 | [06-install-complete.jpg](screenshots/p1.3b-ui-audit/06-install-complete.jpg) | 两套时装均经校验与提交后显示“已安装（校验有效）” |
| 07 | [07-local-installed-catalog.jpg](screenshots/p1.3b-ui-audit/07-local-installed-catalog.jpg) | “我的角色”出现两个有效本地模型，启动按钮等待表格选择 |
| 08 | [08-active-session-diagnostics.jpg](screenshots/p1.3b-ui-audit/08-active-session-diagnostics.jpg) | 启动后 READY / ACTIVE / legacy；Catalog 仍为两个有效模型 |
| 09 | [09-current-character-active.jpg](screenshots/p1.3b-ui-audit/09-current-character-active.jpg) | 当前角色摘要“阿米娅(医疗) · 寰宇独奏”，桌宠状态 ACTIVE |
| 10 | [10-switch-failure-rollback.jpg](screenshots/p1.3b-ui-audit/10-switch-failure-rollback.jpg) | 切换默认时装时受控 activation 失败；页面显示操作未完成，旧寰宇独奏仍运行 |
| 11 | [11-reopened-management.jpg](screenshots/p1.3b-ui-audit/11-reopened-management.jpg) | 关闭管理中心、Desktop 继续运行、second-instance 重开；完整 snapshot 保留，顶部改为底层 fault message |

## 5. 用户操作流程分析

### A. 首次添加干员

```text
首次启动 → 空态 → 输入 PRTS 准确名称 → 查找
→ 查看干员/时装/基建模型 → 下载该干员全部基建时装
→ 下载/校验/提交 → Catalog 刷新
→ 用户显式启动某套时装 → ACTIVE → 保存 lastActiveModel
```

理解成本：用户必须先理解“搜索结果不是安装”“安装完成不是启动”；安装后同一模型同时出现在搜索结果和“我的角色”，启动入口也同时存在。准确名称要求、`基建模型`、`校验有效`、capability 摘要和 Generation 安全语义没有渐进解释。首次成功后的主要动作不会自动滚入视野或获得焦点。

### B. 整干员全部基建时装批量下载

```text
搜索成功 → 一次点击整干员下载
→ Main 标记有效安装为 ALREADY_INSTALLED
→ 按可信模型顺序逐项 DOWNLOADING → VERIFYING → COMMITTING
→ 每项成功立即成为 committed generation
→ 全成功 INSTALLED；部分失败 PARTIAL；全部失败 FAILED
→ 重试只处理仍缺失/损坏/失败项
```

优点是任务单位与产品概念一致，且 last-known-good 清晰。问题是进度只有一行文本，没有进度条、阶段图示或逐时装展开；总进度、当前文件进度、当前时装和失败数塞在同一行。`COMMITTING` 时“取消”变成“完成当前时装后停止”，语义正确但需要用户临场阅读才能理解。

### C. 已安装角色的时装切换

现有三条路径：

1. 搜索结果中每套已安装时装的“切换”；
2. “我的角色”选择表格行，再点击页面底部“切换桌宠”；
3. 桌宠原生右键“皮肤”菜单直接选择当前角色的本地有效时装。

同一个目标在同页重复两套交互。管理中心不会标出哪一行/哪一个搜索结果就是当前 active；active 时所有模型（包括当前模型）都显示“切换”。Catalog 的选中行只在点击时有视觉 outline，任意 snapshot 重新 render 后行 DOM 被重建，逻辑 `selectedIdentity` 可能仍存在但视觉选中态丢失。原生菜单反而会把当前 identity 设为 checked 且 disabled。

### D. 管理中心关闭后重新打开

```text
标题栏关闭 → Management BrowserWindow 销毁
→ Tray owner、DesktopSession、搜索/安装状态继续存在
→ Tray 单击/“打开管理中心”或 second-instance
→ 新建 BrowserWindow → subscribe-first snapshot handshake
→ 恢复 Main 最新 revision
```

本轮实测通过。新 Renderer 的局部选择状态不会恢复，因此 Catalog 行选择与底部按钮回到未选择；这是合理的临时 UI 状态，但 active identity 应由 Main snapshot 显式高亮而不是依赖局部选择。

### E. 下载取消、失败和重试

```text
DOWNLOADING / VERIFYING 取消 → abort 当前任务 → CANCELLED
COMMITTING 请求停止 → 当前提交完成 → 停止剩余项 → CANCELLED
单项失败 → 记录公开错误 → 继续后续项
→ 最终 PARTIAL 或 FAILED → 用户显式重试缺失/失败项
```

当前流程没有自动重试、后台队列、断点续传或任务历史。失败理由在每项和批量摘要重复；首次网络失败时用户看见两个同文错误。取消后没有“撤销”或清理详情，但契约保证没有伪 committed pointer。

### F. 自动恢复与退出

```text
App 启动 → load settings → scan Catalog
→ 有 lastActiveModel：尝试一次恢复
   ├─ 成功：仅桌宠 + Tray，不强制管理中心
   └─ 失败：打开管理中心，保留旧 identity
→ 用户从任一退出入口请求 Exit
→ App EXITING → 停止搜索/安装 → Session/窗口/Tray/IPC 统一清理 → app.quit
```

当前没有“开机自动恢复”开关、清除最近角色入口或恢复失败的专用解释。用户只能从诊断区看到 Settings 状态，无法查看/编辑实际持久化内容。

## 6. UI/UX 问题与源码证据

### 6.1 高优先级

1. **错误呈现不是 snapshot 的单一函数。** `render()` 先用 `session.error.message` 写顶部状态（`management-renderer.ts:110-140`），`requestActivation()` 的 Promise 随后又用 reason 覆盖（`:270-282`）。本轮同一次失败首次显示“操作未完成：activation-failed”，重开后显示 `[acceptance fault] production activation create #2`。用户文案随窗口生命周期变化，且 snapshot 原始错误可能泄漏内部实现细节。P1.3B-1 应建立 Main error code → 稳定用户文案 → 可展开诊断详情的单一路径。

2. **当前 active 与候选选择没有明确区分。** 搜索结果只根据“是否存在 active Session”统一把所有按钮命名为“切换”（`management-search.ts:36-64`），Catalog 没有 active 列或标记。当前模型也可点击“切换”，虽然 Coordinator 会短路同 identity（`desktop-session-coordinator.ts:138-140`）。应分别表示“当前使用”“选择候选”“切换到此时装”。

3. **Catalog 选择视觉状态会被 snapshot render 擦除。** `renderCatalog()` 每次 `replaceChildren()` 重建全部行（`management-renderer.ts:299-327`）；`data-selected` 只在点击 handler 中设置（`:307-313`），render 不根据 `selectedIdentity` 恢复。逻辑选择可能仍让底部按钮可用，视觉却看不到选了什么。

4. **单页层级导致关键任务跨多个 viewport。** 900×640 真实窗口中，从当前角色、搜索结果、Catalog、Session 操作到退出至少需要多次滚动。CSS 固定七段 grid、24px gap 和 42/48px 大 padding（`management-style.css:12-20`），搜索模型又使用四列最小宽度网格（`:97`）。下载完成后“启动”与本地 Catalog 重复，主操作容易离开上下文。

### 6.2 中优先级

5. **诊断信息占据一级界面但不能帮助普通用户决策。** `READY`、`ACTIVE`、`legacy`、revision 直接常驻（`management.html:74-81`）。应把人类可读健康状态放在 Overview，把 revision/内部枚举移入“诊断信息”。

6. **进度与异步消息缺少可访问语义。** 当前进度是动态 `<small>` 文本，没有 `<progress>`、`role="status"`、`aria-live`、阶段 label 关联或完成后焦点管理（`management-renderer.ts:175-188`）。屏幕阅读器不一定及时获得变化；视觉用户也无法快速扫读总体比例。

7. **错误颜色不一致。** Search failure 明确设置 `data-kind="error"`，Session error 只替换 `#status` 文本，不确保 error kind；真实切换失败截图中顶部错误仍是普通灰色。`status.dataset.kind` 也没有在后续成功状态中统一清理。

8. **管理窗口 bounds schema 是未接通入口。** `managementWindowBounds` 可解析，但 `product-entry.ts` 创建窗口始终使用固定默认值，Controller 没有 bounds load/save。关闭/重开会丢失用户调整的尺寸与位置。

9. **设置入口名不副实。** 当前“设置”只是诊断卡中的 load status，没有任何用户设置页。桌宠尺寸、活动范围、DND 只在原生右键；活动范围与位置被持久化，尺寸与 DND 不持久化，用户很难形成一致心智模型。

10. **搜索需要准确名称且没有发现能力。** placeholder 和 label 都强调准确名称；没有建议、最近搜索、模糊匹配或“未找到时如何修正”的结构化帮助。对首次用户，添加干员的主要入口依赖先验知识。

11. **批量任务的信息密度不平衡。** 总进度、当前时装、文件数、bytes、完成数、失败数全在一行；逐项进行中状态没有独立可视区域，终态错误又在摘要与模型行重复。

12. **行选择可在状态迁移期间重新启用操作按钮。** `render()` 会按 Session transition 禁用底部按钮（`management-renderer.ts:135-139`），但行点击 handler 无条件 `activateButton.disabled = false`（`:307-313`）。若用户在 transition snapshot 后点击行，按钮可被局部重新启用，最终由 Main 返回 `busy`。设计层应让可操作性完全由 snapshot 派生。

### 6.3 已有设计优点，应保留

- Main-owned revisioned snapshot 与 subscribe-first handshake 清晰，关闭/重开不丢后台状态。
- SearchId/IPC/Preload 信任边界窄化；Renderer 不能提交 URL、路径或任意 identity 下载。
- 整干员下载、有效项跳过、部分成功、取消边界、重试和 last-known-good 契约正确。
- 安装与激活解耦；只有成功 activation/switch 才持久化 last active。
- 切换失败真实 rollback，旧 active identity 不被伪装成目标成功。
- Tray-owned lifecycle 与统一 Exit 避免管理窗口决定 App/Session 生死。

## 7. 建议的新信息架构

本节只规划归属和入口，不代表已实现，也不得在 P1.3B-1 创建假按钮或未接通占位功能。

```text
管理中心
├─ 概览 Overview
│  ├─ 当前桌宠（角色、时装、运行/恢复/错误）
│  ├─ 常用操作（仅放已接通能力）
│  └─ 后台任务摘要（搜索/安装/失败）
├─ 干员 Operators
│  ├─ 已安装（角色分组 → 时装）
│  ├─ 添加干员（PRTS 搜索）
│  └─ 干员详情（安装有效性、能力、下载/重试）
├─ 桌面行为 Desktop
│  ├─ 尺寸
│  ├─ 活动范围
│  ├─ 请勿打扰
│  └─ 位置/Home Anchor 与恢复说明
├─ 音频与语音 Audio & Voice（仅在底层能力接通后出现）
│  ├─ 角色原始语音资源与下载状态
│  ├─ 总音量、角色语音音量、静音
│  └─ 语音触发规则
├─ 对话 Conversations（仅在对话能力接通后出现）
│  ├─ 当前 AI 文字对话
│  └─ 对话记录与清理/导出策略
├─ AI 与语音服务 Providers（仅在 provider 契约接通后出现）
│  ├─ LLM Provider / model / connection test
│  ├─ TTS Provider / voice
│  └─ 语音输入 Provider / microphone permission state
└─ 设置与诊断 Settings
   ├─ 启动与恢复
   ├─ 窗口/Tray 行为
   ├─ 数据与隐私（provider 数据去向、历史保存）
   └─ 诊断（App/Session/Scheduler/revision、可复制错误详情）
```

归属原则：

- “干员”拥有角色、时装、基建资源与未来原始语音资源；资源下载状态不要散落到通用设置。
- “桌面行为”拥有现有原生菜单的尺寸、活动范围、DND；管理中心与原生菜单必须操作同一个 Main owner。
- “音频与语音”拥有本地播放行为；“Providers”只拥有外部 LLM/TTS/STT 连接与凭据，不混入角色资源。
- “对话”拥有当前会话和历史；provider 配置不进入对话主流程。
- 尚未接通的模块整项隐藏，不用 disabled 假按钮暗示可用。

## 8. P1.3B-1 视觉与交互设计约束

1. 保持现有 Main-owned snapshot、revision、授权 sender、preload 白名单与 Product IPC 信任边界；视觉层不得复制业务状态机。
2. 只展示产品基建模型；同一时装多个基建 descriptor 必须继续显示稳定 modelId，不隐式任选。
3. 安装单位继续是整干员；必须保留有效项跳过、损坏重装、部分成功、可取消边界、只重试缺失/失败项。
4. 安装完成不得自动启动/切换；只有明确的用户 activation 成功后才能更新 `lastActiveModel`。
5. Session UI 必须区分 current、candidate、target 和 rollback result。失败回滚后旧 active 要持续可见，不能把目标失败表现成无桌宠或目标成功。
6. 所有按钮 disabled/loading/error 必须由最新 snapshot 派生；不允许 DOM 局部状态重新启用 Main 已判定 busy 的命令。
7. 管理中心关闭、Tray 重开、second-instance 重开后，Main 状态和 active 标记必须完全恢复；仅候选 hover/focus 等真正局部状态可以丢失。
8. 900×640 是当前真实基线，720×520 是最小尺寸。核心任务在最小尺寸下不得依赖横向溢出；主操作和任务进度应保持在同一上下文，可考虑分区导航、sticky task bar 或详情面板，但不能增加第二状态 owner。
9. 把用户状态、任务状态、诊断状态分层。默认界面使用中文、人类可读阶段；内部 enum、revision、raw error 进入可展开诊断区。
10. 建立统一错误模型：稳定 error code、用户文案、恢复动作、可复制技术详情。默认不显示绝对路径、内部 fault 文本或未脱敏异常。
11. 下载必须提供语义化总体/当前项进度、未知总量状态、阶段说明、取消边界和完成后的明确下一步；使用 `aria-live`/`role=status`/`progress` 等可访问语义。
12. 表格/列表必须保持键盘导航、焦点可见、active 与 selected 双重状态、snapshot rerender 后的稳定标记；不能只依赖颜色。
13. Scheduler 在本阶段保持 `legacy` 且只读；不得把未来 Scheduler 选择器混入视觉稿并暗示已支持。
14. Tray、桌宠原生菜单与管理中心应共享术语和状态，但保留各自适合的快速入口；原生菜单失败仍应 deep-link 到管理中心的相关错误/任务上下文。
15. 未来语音、AI、LLM Provider、TTS、语音输入和对话历史只做信息架构，不实现占位交互。任何入口必须等对应状态、IPC、持久化、安全与隐私契约接通后再显示。

## 9. 审查结论与停止点

当前产品已经具备真实可用的首次启动、PRTS 查找、整干员基建时装安装、失败/取消/重试、Catalog、显式启动/切换、rollback、自动恢复、Tray 生命周期和统一退出闭环。核心状态所有权与安全边界适合作为 P1.3B-1 的不可回归基础。

P1.3B-1 的重点不应是更换 UI 框架，而应是重新组织信息层级、消除重复入口、统一错误/进度呈现、明确 current/selected/target、把内部诊断降级到次级层，并让关闭/重开后的视觉状态严格由 Main snapshot 重建。

本审查至此停止，等待 Owner 评审；不自动开始 P1.3B-1。

## 10. Owner 审查结论

Owner 已审阅本报告并批准将其作为下一阶段产品设计依据，结论如下：

- P1.3B-0 审查通过。
- 下一阶段优先重构信息架构与用户交互。
- Session 错误呈现、操作可用性以及 `ACTIVE` / `SELECTED` / `TARGET` 区分列入实现验收要求。
- 当前不更换 UI 框架。
- 本轮仅归档审查成果，未开始 P1.3B-1 的设计或实现。
