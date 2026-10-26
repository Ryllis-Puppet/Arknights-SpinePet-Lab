# SpinePet Product P0 Requirements

> 状态：方案草案，等待 owner 确认。本文只定义产品化范围，不授权实现。

## 1. 基线与约束

- 审计基线：commit `eb5ede8aa5eef9176c9894ee5088c0e23d3197cd`，tag `debt-convergence-v2-final`。
- Scheduler 默认值必须保持 `legacy`；P0 不提供动态切换 Scheduler 的设置。
- Technical Debt Convergence v2 已冻结。P0 不重写 Spine 渲染、PRTS 解析/下载/校验管线、Scheduler、DND、Activity Area 或 DesktopSession 的既有行为。
- 本阶段只新增产品设计文档；不修改生产代码，不开始 Windows 打包，不修改冻结标签。
- 产品运行模型为一个 Electron App、一个 app-level 管理中心 `BrowserWindow`、至多一个透明桌宠 `BrowserWindow`、一个 app-level System Tray、一个活动 `DesktopSession`。
- “存在测试”只说明行为有验证证据，不等于存在可被管理中心直接调用的产品接口。

## 2. 能力分级定义

| 标记 | 含义 |
| --- | --- |
| **已有可复用接口** | 生产模块已导出稳定的函数、类或类型；新编排层可以直接调用。 |
| **只有 CLI / 测试入口** | 能力可以从命令行、acceptance 或测试夹具触发，但没有管理中心可调用的产品接口。 |
| **需要薄封装** | 核心行为存在，但被私有函数、Electron 细节或隐式状态包裹；应抽出窄接口，不复制实现。 |
| **尚未实现** | 代码库中没有对应生产能力。 |

## 3. 现有能力盘点

### 3.1 应用启动入口与 Electron 生命周期

| 能力 | 结论 | 证据与限制 |
| --- | --- | --- |
| Electron 启动 | **只有 CLI / 测试入口** | `package.json` 的 `spinepet` 脚本启动 `electron dist/main/main.js`；`src/main/cli.ts` 解析命令。没有无参数产品首页入口。默认会尝试 `desktop 阿米娅(医疗)`。 |
| App ready / window close | **需要薄封装** | `src/main/main.ts` 使用 `app.whenReady().then(main)` 和全局 `window-all-closed` 标志。生命周期逻辑与 CLI、验收、大量桌宠编排混在单文件中。 |
| 单实例应用 | **尚未实现** | 未发现 `app.requestSingleInstanceLock()`、second-instance 聚焦或重复启动协调。 |
| 首次启动 / 无角色状态 | **尚未实现** | 当前启动要求本地 manifest 已存在，否则直接失败；没有管理中心空状态。 |
| 管理中心窗口 | **尚未实现** | 现有窗口只有 debug、透明桌宠和临时角色名输入框。 |

结论：Electron 生命周期本身存在，但产品入口尚未形成。P0 需要 app-level `ProductApplication` 编排接口，CLI 仅作为兼容适配器保留。

### 3.2 DesktopSession 创建、销毁和重建

| 能力 | 结论 | 证据与限制 |
| --- | --- | --- |
| 单 Session 租约 | **已有可复用接口** | `src/main/desktop-session.ts` 的 `SingleDesktopSessionGuard.acquire()`、`DesktopSession.begin/start/install/stopControllers/dispose/abort`。 |
| 生产激活顺序 | **已有可复用接口** | `src/main/desktop-production-activation.ts` 的 `activateProductionDesktopSession()` 固定“先装必要 handler，再启动 renderer”。 |
| 切换事务与回滚 | **已有可复用接口** | `src/main/desktop-switch.ts` 的 `DesktopModelSwitchTransaction` 支持 busy 拒绝、prepare、旧 Session dispose、新 Session activate、激活失败回滚、退出时 abort。 |
| 完整生产 Session factory | **需要薄封装** | 真实 `BrowserWindow` 创建、IPC controller 安装、位置恢复、renderer boot、Presence、菜单等全部嵌在 `src/main/main.ts` 的 `openSwitchableDesktopPreview()` / 内部 `activate()` 中，未导出。 |
| 无活动 Session 到首个 Session | **尚未实现** | `DesktopModelSwitchTransaction` 构造时要求已有 initial session；首次启动空态需要 app-level coordinator。 |
| Session 状态查询 / 订阅 | **尚未实现** | 没有面向管理中心的 `idle/preparing/activating/active/error/exiting` 快照。 |

结论：底层 Session 生命周期和切换事务可复用；P0 不应复制它们，只应抽出 `DesktopSessionFactory` 和 `DesktopSessionCoordinator` 两个窄接口。

### 3.3 角色、皮肤、模型的标识与存储结构

| 能力 | 结论 | 证据与限制 |
| --- | --- | --- |
| 稳定模型 identity | **已有可复用接口** | `src/main/types.ts` 的 `ModelIdentity { characterId, skinId, modelId }`；`src/main/model-descriptor.ts` 的 `modelIdentityFromManifest()`。 |
| Character → Skin → Model 描述 | **已有可复用接口** | `CharacterDescriptor`、`SkinDescriptor`、`ModelDescriptor` 和 `normalizePrtsCharacter()`。 |
| 本地包 manifest | **已有可复用接口** | `CharacterManifest` schema v2 保存资源、哈希、Spine 版本、animations、capabilities；`localManifestPath()` 以显示名/皮肤名/模型类型形成目录。 |
| 已安装模型目录枚举 | **尚未实现** | 生产代码没有递归寻找 `manifest.json`、去重、校验并形成 installed catalog 的模块。 |
| 上次选中角色 | **尚未实现** | 没有 last-active identity 持久化。 |
| 产品数据根目录 | **需要薄封装** | 当前固定为 `<projectRoot>/assets/characters`，适合实验仓库，不适合打包后的只读安装目录。需要注入 `ProductPaths.characterPackagesRoot`，产品模式使用 Electron `userData`。 |

Identity 规则：所有持久引用、切换请求和状态同步必须使用 `characterId + skinId + modelId`；显示名只用于 UI 和 v1 位置数据迁移，不能作为产品主键。

### 3.4 PRTS 资源搜索、解析、下载与校验管线

| 能力 | 结论 | 证据与限制 |
| --- | --- | --- |
| 角色页 URL / HTML 解析 | **已有可复用接口** | `src/main/prts.ts` 的 `characterPageUrl()`、`parseCharacterPage()`。只支持按准确 PRTS 中文角色名解析，不是模糊搜索。 |
| 角色页加载 | **需要薄封装** | `src/main/main.ts` 的私有 `resolveViaPage()` 用隐藏 `BrowserWindow` 读取页面 HTML。 |
| meta 获取与标准化 | **已有可复用接口** | `hydrateResolved()`、`validateMeta()`、`normalizePrtsCharacter()`。 |
| 模型选择 | **已有可复用接口** | `selectModel()` 支持 skin id/name 和 model kind，默认优先基建/build/base。 |
| 下载、atlas 解析、纹理发现、runtime 检查、manifest 校验 | **已有可复用接口** | `downloadCharacter()` 串联现有完整管线；不得在产品层复制。 |
| CLI resolve/fetch/validate | **只有 CLI / 测试入口** | `src/main/main.ts` 的 `discover()` / `prepare()` 是私有函数；`resolve`、`fetch`、`validate` 只能走命令行。 |
| 下载进度 | **尚未实现** | `downloadCharacter()` 只返回最终结果；没有 phase/file/bytes 回调或事件。 |
| 取消 | **已有可复用接口** | `downloadCharacter()`、runtime/validator/fetcher 已接受 `AbortSignal`。需要由 job coordinator 暴露。 |

P0 的“搜索”定义为：用户输入准确或可直接解析的 PRTS 角色名，返回该角色的皮肤/模型目录。模糊搜索、全站角色索引和推荐不属于 P0。

### 3.5 资源缓存及错误恢复

| 能力 | 结论 | 证据与限制 |
| --- | --- | --- |
| 文件级缓存 | **已有可复用接口** | `src/main/fetcher.ts` 的 `downloadCached()` 用旧 manifest 的 bytes + SHA-256 判定命中；损坏文件会重下。 |
| 限速与来源限制 | **已有可复用接口** | `fetchPrts()` 串行 350ms 限速；`assertPrtsUrl()` 仅允许 `prts.wiki` 及子域，重定向也复核。 |
| 原子 manifest 写入 | **已有可复用接口** | `src/main/manifest-store.ts` 的 `commitJsonAtomically()` 使用唯一临时文件、fsync、rename，并保留旧 manifest。 |
| corrupt manifest 恢复 | **已有可复用接口** | `downloadCharacter()` 忽略损坏或不可信 manifest 后重建；acceptance 有恢复证据。 |
| 整包 last-known-good 事务 | **需要薄封装 / 加固** | 文件逐个提交，manifest 最后原子提交，但整个模型目录不是代际原子切换。产品安装 coordinator 必须保证失败任务不破坏已安装的可用代际。 |
| 自动重试、离线状态、错误分类 | **尚未实现** | 当前错误多为原始 `Error`；无 retry policy、用户可操作错误码或离线快照。 |
| 缓存管理 UI / 删除 | **尚未实现** | P0 不要求删除或空间管理。 |

### 3.6 角色和皮肤切换机制

| 能力 | 结论 | 证据与限制 |
| --- | --- | --- |
| 角色/皮肤切换 | **已有可复用接口** | `DesktopModelSwitchTransaction`；生产路径已经执行 prepare → commit/rebuild → activation rollback。 |
| 切换触发 | **只有现有桌宠菜单入口** | `src/main/desktop-menu.ts` 提供“更换角色…”和皮肤菜单；角色输入是临时 modal HTML。没有管理中心接口。 |
| 旧桌宠保活 | **已有可复用接口** | prepare 失败会 `cancelSwitch()`，旧 Session 继续；新激活失败会重建旧 prepared model。 |
| busy 原因 | **已有可复用接口** | `busy / drag-active / interact-active / special-active / prepare-failed / activation-failed / rollback-failed / exiting`。 |
| 管理中心命令与状态反馈 | **尚未实现** | 没有请求 ID、统一状态事件或面向 UI 的错误映射。 |

### 3.7 用户设置、位置及 Home Anchor 持久化

| 能力 | 结论 | 证据与限制 |
| --- | --- | --- |
| 每模型桌面位置 | **已有可复用接口** | `src/main/desktop-position-store.ts` 按稳定 identity 保存并支持 v1 显示名 key 迁移。 |
| Activity Area | **已有可复用接口** | 全局 `FREE/NEARBY` 保存；`DesktopActivityAreaSession` 负责会话内范围。 |
| Home Anchor | **已有可复用接口** | 按稳定 identity 保存；拖拽结束和 FREE→NEARBY 更新。 |
| 写入序列化与恢复 | **已有可复用接口** | 同文件更新排队，临时文件 rename；坏配置回退默认；位置按主显示器 workArea 夹取。 |
| last-active identity / 首次启动标记 | **尚未实现** | 需要新的 product settings schema。 |
| userScale 持久化 | **尚未实现 / DEFERRED** | `CommittedUserScale` 只跨 Session rebuild，重启恢复 100%。owner 已决定 P0 不持久化。 |
| 手动 DND / 手动隐藏持久化 | **不应在 P0 持久化** | 当前仅进程内。为避免应用启动后不可见，P0 每次启动都恢复 `manualHidden=false`、`manualDnd=false`。 |

### 3.8 System Tray 与已有菜单功能

| 能力 | 结论 | 证据与限制 |
| --- | --- | --- |
| app-level Tray 生命周期 | **已有可复用接口** | `src/main/desktop-tray.ts` 的 `DesktopTrayController` 在 Session rebuild 外创建并在 app exit 销毁。 |
| 显示/隐藏桌宠 | **已有可复用接口** | 复用 `DesktopVisibilityState`，Tray 菜单文本随 manualHidden 更新。 |
| 正常退出 | **已有可复用接口** | Tray 调用 `DesktopExitController.requestExit()`。 |
| 重新打开管理中心 | **尚未实现** | 当前 Tray 菜单只有标题、显示/隐藏桌宠、退出。 |
| 无活动桌宠时的 Tray 菜单 | **需要薄封装** | 当前 controller 构造依赖桌宠 visibility state；P0 应让 Tray 读取 app-level 快照并在无 Session 时禁用桌宠显示/隐藏。 |

### 3.9 Scheduler、DND、Activity Area 的用户控制接口

| 能力 | 结论 | 证据与限制 |
| --- | --- | --- |
| Scheduler 选择 | **只有 CLI / 环境入口** | `schedulerModeFromEnvironment()` 支持 `legacy/v2/v2.1`，默认 `legacy`；renderer 启动 query 固定本 Session 模式。没有运行时切换接口。 |
| Scheduler 产品设置 | **P0 不实现** | 管理中心只读显示 `legacy`，不提供选择器，避免改变冻结默认或引入隐式 rebuild。 |
| 手动 DND | **已有可复用接口** | `DesktopFullscreenOwner.setManualDnd()` 和 `DisturbanceState`；现有桌宠右键菜单可切换。 |
| 自动全屏 DND | **已有可复用接口** | `DesktopFullscreenOwner`、`WindowsFullscreenDetector`；不由用户关闭。 |
| DND 管理中心接口 | **需要薄封装** | 现有状态可 snapshot/subscribe，但没有 app-level 命令与 IPC。 |
| Activity Area 模式 | **已有可复用接口** | `ActivityAreaPreference`、`DesktopActivityAreaSession.changeMode()`、持久化函数。 |
| Activity Area 管理中心接口 | **需要薄封装** | 当前切换闭包嵌在桌宠菜单安装逻辑中；需要由 Session coordinator 统一拥有。 |

### 3.10 Windows 打包与启动能力

| 能力 | 结论 | 证据与限制 |
| --- | --- | --- |
| Windows 本地开发启动 | **已有但仅开发用途** | `scripts/spinepet.mjs` 可缺失时先 build，再从 `node_modules` 启动 Electron；Windows acceptance 已验证真实窗口和 Tray。 |
| TypeScript/Vite 产物 | **已有可复用构建** | `npm run build` 输出 `dist/main` 和 `dist/renderer`。 |
| 可分发 exe / installer | **尚未实现** | 没有 electron-builder/forge 配置、安装器、签名、发布元数据或 unpack 策略。 |
| 开机启动 / 开始菜单 / 卸载 | **尚未实现** | 无相应配置。 |
| 打包可写资源路径 | **尚未实现** | 当前资源写入 project root；打包前必须迁移至 `userData`。 |

结论：P0 设计可以为打包预留路径和生命周期 seam，但本轮不得开始打包。

## 4. P0 产品目标

P0 要把“实验命令”收敛为一个可启动、可恢复、可管理的桌面应用，同时保持桌宠运行内核不变。

### 4.1 MUST HAVE

1. 首次启动必须打开管理中心；没有保存角色时显示明确空状态，不自动猜测或下载阿米娅。后续启动若上次角色有效恢复，默认不强制弹出管理中心；恢复失败时自动打开。
2. 建立 installed catalog：从产品资源根扫描 manifest，逐项验证，只把有效模型标为“可启动”；损坏项单独展示“需要修复”。
3. 保存并恢复最后一次成功激活的稳定 `ModelIdentity`。恢复失败时管理中心仍可用，不让整个 App 退出。
4. 管理中心可选择已安装角色、皮肤、模型并启动；任意时刻最多一个 active DesktopSession。
5. 管理中心可按准确 PRTS 角色名解析远端目录，选择皮肤/模型并执行现有下载、runtime 检查和校验管线。搜索结果由 Main 生成 `searchId`；安装请求必须同时携带 `searchId` 和 identity，且由 Main 验证该 identity 属于该搜索结果。
6. 下载具有可取消的 job、阶段进度、文件完成计数和明确终态；重复点击不会并发安装同一 identity。
7. 下载或校验失败不切换 active identity，不销毁当前桌宠，不把失败包列为可启动；用户可以重试。
8. 角色/皮肤切换复用现有 `DesktopModelSwitchTransaction`，保留 busy 拒绝、prepare 保活和 activation rollback 语义。
9. 管理中心显示并可控制：桌宠显示/隐藏、手动 DND、Activity Area；Scheduler 只读显示 `legacy`。
10. 关闭管理中心只关闭/隐藏该窗口，桌宠和 Tray 继续运行；Tray 可重新打开并聚焦管理中心。
11. Tray 是 app-level 单例，至少包含：打开管理中心、显示/隐藏桌宠、退出 SpinePet。
12. 正常退出依次停止新任务、取消下载、阻止 rebuild、保存最后成功 identity 和桌面 placement、释放 Session、销毁 Tray、退出 Electron。
13. 管理中心 renderer 只能通过独立 preload 的白名单 IPC 访问 Main；不得获得 Node 或任意 IPC 能力。
14. 产品状态通过带 revision 的 app-level snapshot 同步。管理中心必须先注册事件监听并缓冲事件，再读取完整 snapshot，最后按 revision 合并，避免 snapshot 获取与订阅之间丢更新。
15. 单实例锁是产品版本 MUST HAVE；第二次启动不得创建第二个产品实例，只聚焦或重新打开既有管理中心。
16. 保持 Scheduler 默认 `legacy`，管理中心只读显示当前 Session 实际运行模式，不改变 Spine 资源、渲染和现有行为逻辑。
17. generation + committed pointer 是正式安装存储方向，必须作为独立开发切片实现并通过断电点/取消/写入失败/校验失败故障注入；不得与首个应用外壳混做。
18. 旧 `assets/characters` 只能经用户显式导入、完整校验和复制进入产品数据根；禁止自动迁移或原地引用。

### 4.2 SHOULD HAVE

1. 保存管理中心窗口位置/尺寸。
2. 下载失败提供“一键重试”，并区分网络、PRTS 未找到、校验、Spine 版本、磁盘和取消。
3. 启动恢复失败时提供“修复资源”和“选择其他角色”，并保留失败诊断详情复制入口。
4. 管理中心显示安装体积、版本/验证时间和 capability 摘要。

### 4.3 DEFERRED

- 多桌宠或多个 DesktopSession。
- AI 行为生成、对话或自动编排。
- 复杂动态预览、管理中心内嵌 Spine 实时渲染。
- 新动画资产生成、转换或编辑管线。
- 模糊/全文角色搜索、推荐、云端角色索引。
- Scheduler 模式切换、参数编辑或 Scheduler 重写。
- userScale 持久化；P0 保持重启恢复 100%，后续若实现必须复用现有 Scale/Special 事务。
- 资源删除、磁盘配额、跨设备同步。
- 自动更新、遥测、账号系统。
- Windows installer、签名、开机启动和发布；另立阶段。
- 多显示器位置模型升级；P0 保持当前主显示器语义。

## 5. P0 持久化契约

### 5.1 `product-settings.json`（新）

建议位置：`app.getPath("userData")/product-settings.json`，原子写入，schema versioned。

最小字段：

```ts
interface ProductSettingsV1 {
  version: 1;
  lastActiveModel?: {
    identity: ModelIdentity;
    characterName: string;
    skinName: string;
    modelType: ModelKind;
  };
  managementWindowBounds?: Rectangle;
}
```

规则：

- 只在 Session 激活成功后提交 `lastActiveModel`；搜索、下载完成但未启动不能覆盖。
- settings 损坏时回到首次启动空态，并保留可读错误日志；不得删除角色包。
- `manualDnd`、`manualHidden` 不落盘。
- `userScale` 不落盘，重启保持现有 100% 默认。
- Scheduler 不写入 settings；P0 始终使用既有环境解析，未指定时为 `legacy`。

### 5.2 `desktop-positions.json`（复用）

- 继续由 `src/main/desktop-position-store.ts` 管理 position、global Activity Area mode 和 per-model Home Anchor。
- 不把这部分复制进 `product-settings.json`。
- 退出和切换继续通过现有 `saveDesktopPlacement()` 保存。

### 5.3 角色包根目录

- 产品目标位置：`app.getPath("userData")/character-packages/`。
- 所有资源模块通过注入的 root 工作，不自行调用 `app.getPath()`。
- 开发 CLI 可以继续使用仓库 `assets/characters/` 以保持既有语义；产品模块不得硬编码 project root。
- 产品模式不得自动迁移或原地引用旧目录。未来导入只能由用户显式触发，逐包校验后复制到产品根，且源目录保持不变。

## 6. 产品级成功标准

P0 方案实现完成后，必须能够在不使用 CLI 的情况下完成：首次启动 → 搜索准确角色名 → 下载/校验 → 启动桌宠 → 关闭管理中心 → Tray 重开 → 切换皮肤 → 正常退出 → 再次启动恢复上次角色。

同时必须证明：

- 全程最多一个 active DesktopSession。
- 失败下载、失败校验、busy 切换和激活失败不会无提示地丢失旧桌宠。
- 管理中心重开后的状态与 Main 真值一致。
- 默认 Scheduler 仍为 `legacy`。
- 现有 Spine renderer、PRTS 管线、DND/Activity Area 和桌宠交互回归测试保持通过。

## 7. 当前能力缺口摘要

1. 缺少 app-level 产品编排模块；`src/main/main.ts` 职责过度集中。
2. 缺少管理中心及其独立 preload/IPC。
3. 缺少首次启动、无 Session、恢复失败等产品状态。
4. 缺少 installed catalog 和 last-active identity。
5. 缺少下载 job、进度事件、错误分类和用户重试接口。
6. 完整 Session factory 尚未从 `main.ts` 抽出。
7. Tray 无“打开管理中心”，且菜单模型只面向已有桌宠。
8. DND/Activity Area 的控制闭包未上移到 app-level owner。
9. 当前角色包路径不适合 Windows 安装目录。
10. 没有 Windows 分发能力；该项明确不属于本轮实现。
