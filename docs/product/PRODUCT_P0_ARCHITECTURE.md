# SpinePet Product P0 Architecture

> 状态：方案草案，等待 owner 确认。本文是目标架构和最小实施顺序，不包含生产代码变更。

## 1. 架构决策

P0 采用以下固定结构：

- 一个 Electron App 作为唯一生命周期 owner。
- 一个 app-level 管理中心 `BrowserWindow`，可关闭和重建。
- 零或一个透明桌宠 `BrowserWindow`，继续由一个 `DesktopSession` 拥有。
- 一个 app-level System Tray，不随 DesktopSession rebuild。
- 一个 app-level 状态仓库，Main 是唯一真值源。
- 一个 Session coordinator 负责首次激活、切换、rollback 和退出。
- 一个资源 coordinator 负责 PRTS 解析、installed catalog 和 install jobs，但内部调用既有管线。

不在 renderer 之间直接通信。管理中心 renderer 和桌宠 renderer 只能通过各自独立 preload 与 Main 通信。

```text
                         Electron App
                              │
                    ProductApplication
                  ┌───────────┼───────────┐
                  │           │           │
          ProductStateStore  Tray   ManagementWindow
                  │                       │
        ┌─────────┴─────────┐        management-preload
        │                   │             │
 ResourceCoordinator  DesktopSessionCoordinator
        │                   │
  existing PRTS /      DesktopSessionFactory
  package pipeline          │
                        DesktopSession (0..1)
                             │
                    transparent pet window
```

设计目标是形成三个深模块：

1. `ProductApplication`：对外只有 start/open-management/request-exit 等少量接口，内部隐藏 Electron 生命周期。
2. `ResourceCoordinator`：对外只有 catalog/search/install/cancel，内部隐藏 PRTS、缓存、校验和 job 状态。
3. `DesktopSessionCoordinator`：对外只有 activate/switch/control/dispose，内部隐藏 BrowserWindow、IPC controller、transaction 和 rollback。

删除任一模块时，其复杂度会重新散落到管理中心、Tray、CLI 和测试中，因此这些 seam 有足够 leverage；不要为每个小函数再加一层 pass-through。

## 2. 现有模块复用清单

### 2.1 必须直接复用

| 既有模块 | 文件路径 | P0 用途 | 约束 |
| --- | --- | --- | --- |
| 领域类型 | `src/main/types.ts` | `ModelIdentity`、Character/Skin/Model descriptor、manifest、capabilities。 | 不新增第二套 identity。 |
| PRTS 解析与 URL 约束 | `src/main/prts.ts` | 角色页 URL、HTML 解析、meta 校验、域名白名单。 | 不绕过 `assertPrtsUrl()`。 |
| descriptor 标准化 | `src/main/model-descriptor.ts` | PRTS meta → Character/Skin/Model；manifest → identity。 | 显示名不能替代 identity。 |
| 包管理管线 | `src/main/package-manager.ts` | `selectModel()`、`hydrateResolved()`、`downloadCharacter()`。 | 产品层不得重新实现 atlas/runtime/manifest 流程。 |
| 下载与缓存 | `src/main/fetcher.ts` | 限速、redirect 校验、哈希缓存、临时文件提交、abort。 | 仅允许增加可选进度 hook，不改变下载语义。 |
| manifest 原子存储 | `src/main/manifest-store.ts` | 读取、损坏识别、原子 JSON commit。 | settings store 也可复用相同原子提交原语。 |
| 本地包校验 | `src/main/validator.ts` | 文件、SHA-256、atlas pages、Spine 版本和 capability 一致性。 | installed catalog 不能只读 JSON 不校验。 |
| 本地包加载 | `src/main/local-package.ts` | 启动前验证 manifest 和 Spine 3.8。 | 需要由 catalog 提供实际 manifest path；不能只靠显示名重建路径。 |
| runtime 验证 | `src/main/runtime-validator.ts` | 下载后和激活前的真实 Spine 数据检查。 | 不在管理中心 renderer 加第二套 runtime。 |
| Session 生命周期 | `src/main/desktop-session.ts` | lease、controller cleanup、window destroy、single active guard。 | app 生命周期内共享同一 guard。 |
| Session 切换事务 | `src/main/desktop-switch.ts` | readiness、prepare、dispose、activate、rollback、stop/abort。 | 角色和皮肤切换走同一接口。 |
| 生产激活顺序 | `src/main/desktop-production-activation.ts` | 必要 Main handler 先于 renderer boot。 | 所有首次激活/rebuild/rollback 共用。 |
| 窗口配置 | `src/main/desktop-window.ts` | 透明桌宠 BrowserWindow options 与几何。 | 管理中心另用独立非透明 options。 |
| 位置/Anchor 存储 | `src/main/desktop-position-store.ts` | per-model position/Home Anchor、global Activity Area。 | 不复制到 product settings。 |
| Activity Area | `src/main/desktop-activity-area.ts` | preference、session range、reanchor、movement 约束。 | 不改算法。 |
| DND policy | `src/main/disturbance-policy.ts` | manual/automatic DND 真值与行为决策。 | 管理中心只调用 owner，不直接改 renderer。 |
| fullscreen owner | `src/main/desktop-fullscreen-owner.ts` | Windows fullscreen 检测、DND/visibility 发布。 | app-level 单例，不能每次 Session rebuild 重建。 |
| Presence / visibility | `src/main/desktop-presence.ts` | manualHidden + fullscreenHidden 合并和 showInactive。 | 管理中心只改 manualHidden。 |
| Tray | `src/main/desktop-tray.ts` | Tray 生命周期、visibility 订阅、退出入口。 | 需要扩展 app-level 菜单模型。 |
| Exit | `src/main/desktop-exit.ts` | 幂等退出和 cleanup 顺序。 | 扩展 cancel jobs / save settings hook，不复制退出流程。 |
| Scale | `src/main/desktop-scale.ts`、`src/main/scale-model.ts` | committed scale 与 scale transaction。 | 保持 Special 冲突规则。 |
| 窗口事务 | `src/main/desktop-window-transaction.ts`、`src/main/desktop-special-window-transaction.ts` | Scale/Special 所有权。 | 不从管理中心直接操作窗口。 |
| renderer 与 preload | `src/renderer/desktop-renderer.ts`、`src/renderer/public/desktop-preload.cjs` | 现有桌宠显示和交互。 | P0 不改渲染逻辑；管理中心使用新 preload。 |
| Scheduler | `src/main/scheduler-mode.ts`、`src/main/behavior-scheduler-v2.ts`、`src/main/behavior-scheduler-v2-1.ts` | 继续由现有 renderer query/实现运行。 | 默认 `legacy`；P0 不增加写接口。 |

### 2.2 需要从 `main.ts` 抽出的既有实现

以下能力存在于 `src/main/main.ts`，但现在是私有函数或闭包；应移动而不是复制：

| 当前实现 | 当前位置 | 目标 seam |
| --- | --- | --- |
| 隐藏 BrowserWindow 加载角色页 | `resolveViaPage()` | `PrtsCharacterResolver.resolveByName()` |
| 角色发现和 meta hydration | `discover()` | `ResourceCoordinator.search()` |
| 模型下载入口 | `prepare()` / `prepareSwitch()` | `ResourceCoordinator.install()` / `prepareModel()` |
| prepared model 加载 | `loadPreparedDesktopModel()` | `DesktopModelPreparation.loadInstalled()` |
| 完整 Session activation | `openSwitchableDesktopPreview()` 内部 `activate()` | `DesktopSessionFactory.create()` |
| active runtime adapter | 内部 `ActiveDesktopRuntime` | 导出的 `ActiveDesktopRuntime` adapter，仍满足 `SwitchableDesktopSession` |
| DND / Activity Area / context menu wiring | activation 闭包 | Session factory + app-level control owner |
| Tray 与 exit 装配 | `openSwitchableDesktopPreview()` | `ProductApplication.start()` |

CLI 的 `resolve/fetch/desktop/verify-*` 可以继续作为 `ProductApplication` 或底层模块的适配器；不能让 CLI 决定产品状态模型。

## 3. 推荐文件与模块结构

以下为实施阶段建议，不在本轮创建：

```text
src/main/product/
  product-application.ts          # Electron lifecycle owner
  product-state.ts                # revisioned AppSnapshot store
  product-settings.ts             # versioned atomic settings
  product-paths.ts                # injected userData/cache paths
  installed-catalog.ts            # manifest discovery + validation
  resource-coordinator.ts         # search/install/cancel jobs
  resource-errors.ts              # typed error mapping
  desktop-session-coordinator.ts  # 0..1 session + switch transaction
  desktop-session-factory.ts      # extracted production activation
  management-window.ts            # app-level BrowserWindow lifecycle
  management-ipc.ts               # validated IPC handlers
  tray-controller.ts              # app-level menu composition

src/renderer/management/
  index.html
  management-renderer.ts
  management-style.css
  management-types.ts

src/renderer/public/
  management-preload.cjs
```

`src/main/main.ts` 最终只负责 privileged scheme 注册、`app.whenReady()`、单实例事件和选择 CLI/product adapter。它不再直接包含 Session factory 的数百行 wiring。

## 4. App-level 状态

### 4.1 Snapshot

建议 Main 对管理中心暴露一个完整、可序列化的快照：

```ts
interface ProductSnapshot {
  revision: number;
  app: {
    phase: "BOOTING" | "READY" | "DEGRADED" | "EXITING";
    managementWindowOpen: boolean;
  };
  session: {
    phase:
      | "NONE"
      | "ACTIVATING"
      | "ACTIVE"
      | "SWITCH_PREPARING"
      | "SWITCH_ACTIVATING"
      | "ROLLING_BACK"
      | "ERROR";
    active?: ModelSummary;
    target?: ModelSummary;
    blockedReason?: "busy" | "drag-active" | "interact-active" | "special-active";
  };
  controls: {
    visibility: DesktopVisibilitySnapshot;
    disturbance: DisturbanceSnapshot;
    activityAreaMode: "FREE" | "NEARBY";
    userScale: 0.75 | 1 | 1.25;
    scheduler: "legacy" | "v2" | "v2.1"; // read-only
  };
  catalog: InstalledModelSummary[];
  searches: SearchSummary[];
  installs: InstallJobSnapshot[];
  notices: ProductNotice[];
}
```

规则：

- 每次可观察状态变化由 store 原子更新并递增 `revision`。
- App Phase 和 Session Phase 的枚举是全产品唯一状态词汇；`PRODUCT_P0_USER_FLOWS.md` 使用同一组值。App Phase 不编码 Session 状态。
- 管理中心不得“先 get、后 subscribe”。renderer 必须先同步注册 `product:snapshot-changed` 监听并缓冲事件，再 invoke `product:get-snapshot`，然后按 revision 应用 initial snapshot 与缓冲事件；进入 steady state 后只接受更大 revision。
- `management-preload.cjs` 提供一个 `connectSnapshots(listener)` 深接口，内部完成 listen-first、buffer、get、merge 和 unsubscribe，避免每个 renderer 调用者重复协议。
- 事件可以携带完整 snapshot；P0 数据量小，优先正确性而非复杂 patch protocol。
- renderer 忽略 `revision <= currentRevision` 的迟到事件。
- DesktopSession renderer 不订阅 product snapshot，继续使用现有专用 IPC。
- 下载 job 和 Session transaction 的 requestId / revision 独立，迟到 completion 必须验证 owner。

### 4.2 Ownership

| 状态 | 唯一 owner |
| --- | --- |
| active/pending DesktopSession | `DesktopSessionCoordinator` |
| DesktopSessionGuard | `ProductApplication` 创建一次并注入 factory |
| fullscreen detector + disturbance state | `ProductApplication` |
| manual/fullscreen visibility | `ProductApplication` |
| Activity Area preference | app-level preference；active Session 持有 session adapter |
| install jobs | `ResourceCoordinator` |
| installed catalog | `InstalledCatalog` |
| last-active settings | `ProductSettingsStore` |
| management BrowserWindow | `ManagementWindowController` |
| Tray | app-level tray controller |

任何 renderer 都不是持久状态 owner。

## 5. 管理中心 IPC

### 5.1 安全原则

- 管理中心窗口使用 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`。
- 新建 `management-preload.cjs`；只暴露列出的命令和订阅函数。
- 所有 Main handler 验证 sender 是否为当前 management window 的 `webContents`。
- 所有输入运行时校验；identity、枚举、字符串长度和 requestId 不信任 renderer。
- 管理中心不能调用 `desktop:*` IPC；桌宠 renderer 不能调用 `product:*` IPC。
- 错误返回稳定 code + 用户安全 message；stack 只写本地日志/详情，不跨默认 UI 泄漏。

### 5.2 建议接口

| Channel | 方向 | 请求 | 返回 / 事件 | 说明 |
| --- | --- | --- | --- | --- |
| `product:get-snapshot` | invoke | 无 | `ProductSnapshot` | 窗口启动的第一步。 |
| `product:snapshot-changed` | Main → renderer | 无 | `ProductSnapshot` | revision 单调。 |
| `product:search-character` | invoke | `{ requestId, name }` | `{ accepted: true }` 或 typed rejection | 按准确 PRTS 名解析；结果进 snapshot。 |
| `product:cancel-search` | invoke | `{ requestId }` | `{ cancelled: boolean }` | abort 对应 resolver/hydration。 |
| `product:install-model` | invoke | `{ requestId, searchId, identity }` | `{ jobId }` | Main 验证 searchId 存在、未失效且包含该 identity；不能相信 renderer 拼出的 URL/path。 |
| `product:cancel-install` | invoke | `{ jobId }` | `{ cancelled: boolean }` | 使用现有 AbortSignal。 |
| `product:activate-model` | invoke | `{ requestId, identity }` | accepted/rejected | 无 Session 时 activate，有 Session 时 switch。 |
| `product:retry-last-action` | invoke | `{ noticeId }` | accepted/rejected | SHOULD；Main 保存可重试动作，不让 renderer重构参数。 |
| `product:set-manual-hidden` | invoke | `{ hidden }` | `CommandResult` | 修改 app-level visibility。 |
| `product:set-manual-dnd` | invoke | `{ enabled }` | `CommandResult` | 调用 fullscreen owner。 |
| `product:set-activity-area` | invoke | `{ mode }` | `CommandResult` | 无 active Session 时只保存 preference；有 Session 时调用 current adapter。 |
| `product:set-user-scale` | invoke | `{ userScale }` | `CommandResult` | 复用现有 scale transaction；busy reason 原样映射。 |
| `product:show-pet` | invoke | 无 | `CommandResult` | 等价 manualHidden=false；无 Session 时 rejected。 |
| `product:request-exit` | invoke | 无 | `{ accepted: true }` | 进入幂等 exit flow。 |

不提供 `set-scheduler`。`snapshot.controls.scheduler` 只读，值来自现有 `schedulerModeFromEnvironment()`。

### 5.3 CommandResult

```ts
type CommandResult<T = undefined> =
  | { ok: true; value: T; revision: number }
  | {
      ok: false;
      code: ProductErrorCode;
      message: string;
      retryable: boolean;
      detailsId?: string;
      revision: number;
    };
```

即使 invoke 返回成功，renderer 仍以 snapshot 为最终状态；返回值只用于即时按钮反馈。

## 6. ResourceCoordinator

### 6.1 外部接口

```ts
interface ResourceCoordinator {
  scanInstalled(signal?: AbortSignal): Promise<InstalledCatalogSnapshot>;
  search(request: SearchRequest): Promise<SearchResult>;
  install(request: InstallRequest): Promise<InstalledModel>;
  cancel(jobId: string): boolean;
  prepareInstalled(identity: ModelIdentity, signal: AbortSignal): Promise<PreparedDesktopModel>;
  dispose(): void;
}
```

实现内部可以由较小模块组合，但这些内部 seam 不暴露给 IPC。

### 6.2 Installed catalog

扫描规则：

1. 只在注入的 `characterPackagesRoot` 内递归寻找 `manifest.json`。
2. 跳过临时/staging 目录。
3. 对每个 manifest 调用现有 `validateManifestFile()`；有效后再用 `modelIdentityFromManifest()` 建 key。
4. 同 identity 多份时按明确的 committed generation/pointer 选择；不能按目录遍历顺序猜测。
5. 单项错误形成 `INSTALLED_INVALID`，不让整个 scan 失败。
6. catalog 只返回摘要和 manifest path token；不向 renderer 暴露绝对本地路径。

当前没有该能力，必须新增；测试不能只拿 fixture manifest 当作 catalog 实现。

### 6.3 Search

`PrtsCharacterResolver` 负责抽出现有 `resolveViaPage()`：

```ts
interface PrtsCharacterResolver {
  resolveByName(name: string, signal: AbortSignal): Promise<ResolvedCharacter>;
}
```

生产 adapter 继续使用隐藏、sandboxed BrowserWindow 读取 PRTS 角色页，再调用 `parseCharacterPage()` 和 `hydrateResolved()`。测试 adapter 可以提供固定 HTML/meta。由于已有生产与测试两个 adapter，这个 seam 是真实的。

Search result 存在 Main 内部，以不可预测的 `searchId` 索引并记录创建 revision/失效条件。安装请求必须同时引用 `searchId` 与该结果中的 identity；Main 做成员验证后从保存的 descriptor 取资源信息。renderer 不能提交资源 URL、assetPath 或 localPackagePath。

### 6.4 下载进度

不另写下载器。给现有 `downloadCharacter()` / `downloadCached()` 增加可选 observer：

```ts
interface PackageProgressObserver {
  onPhase(phase:
    | "CHECKING_CACHE"
    | "DOWNLOADING_CORE"
    | "READING_ATLAS"
    | "DOWNLOADING_TEXTURES"
    | "INSPECTING_RUNTIME"
    | "VALIDATING"
    | "COMMITTING"): void;
  onFileStarted(file: { name: string; index: number; total?: number }): void;
  onFileCompleted(file: { name: string; index: number; total: number; cacheHit: boolean }): void;
}
```

P0 必须提供阶段和文件完成计数。精确 byte progress 只有在使用 response stream 且 `Content-Length` 可信时才显示；不得用虚假百分比。若总纹理数要等 atlas 解析后才知道，UI 从“不确定总数”平滑切换到确定总数。

observer 为可选参数，CLI 和现有测试不传时行为完全不变。

### 6.5 安装提交与 last-known-good

当前文件级临时写和 manifest 原子写不足以保证整包代际原子。P0 的产品安装必须满足：

- 新 job 在 staging/generation 目录执行现有 `downloadCharacter()`。
- runtime 和 manifest 校验成功后，才让 installed catalog 的 committed pointer 指向新 generation。
- 失败或取消只清理该 job 的 staging；已 committed generation 保持可启动。
- 切换事务的 rollback 始终引用已 committed、已验证 generation。

这是已经批准的正式存储方向，不是重新实现 PRTS/atlas/Spine 管线。generation store 必须安排为独立开发切片，不能与 P1.0 应用外壳混做；完成条件包括断点/取消、文件写入失败、manifest 提交失败、校验失败和旧 generation rollback 的故障注入验收。

## 7. DesktopSessionCoordinator

### 7.1 外部接口

```ts
interface DesktopSessionCoordinator {
  snapshot(): SessionSnapshot;
  activateInitial(model: PreparedDesktopModel): Promise<SessionCommandResult>;
  switchTo(request: ModelSwitchRequest): Promise<SessionCommandResult>;
  setActivityArea(mode: ActivityAreaMode): Promise<CommandResult>;
  setUserScale(scale: UserScale): Promise<CommandResult>;
  saveCurrentPlacement(): Promise<void>;
  stop(): void;
  dispose(): void;
}
```

它拥有：

- 当前 `ActiveDesktopRuntime | undefined`。
- current `DesktopModelSwitchTransaction`（只有首个 Session 激活后才创建）。
- pending preparation AbortController。
- 单调 command revision。
- 现有 shared `CommittedUserScale`、Activity Area preference、visibility、fullscreen owner 的引用。

### 7.2 初次激活

1. 再次校验 prepared model 属于 committed installed catalog。
2. 状态 `NONE → ACTIVATING`。
3. `DesktopSessionFactory.create(prepared)` 创建 Session。
4. 成功：设置 current，创建 `DesktopModelSwitchTransaction`，发布 `ACTIVE`，原子保存 last-active identity。
5. 失败：factory 必须 abort pending Session；状态回 `NONE/ERROR`；不保存 identity。

### 7.3 Session rebuild / 切换

继续使用现有事务，不改变顺序：

```text
request
  → current.beginSwitch()
  → current.savePosition()
  → ResourceCoordinator.prepare/install target
  → current.dispose()
  → DesktopSessionFactory.create(target)
     ├─ success → commit current + last-active
     └─ fail    → DesktopSessionFactory.create(previous committed generation)
                    ├─ success → report activation-failed, keep old identity
                    └─ fail    → DEGRADED + controlled exit option
```

必须保持：

- prepare 期间旧桌宠继续运行，只暂停新的自动行为。
- renderer 内不热替换 skeleton。
- drag/interact/special 拒绝原因原样保留。
- `transaction.stop()` 会 abort in-flight prepare；退出后 completion 不得重建 Session。
- 新旧 Session 共用同一个 `SingleDesktopSessionGuard`。
- Session activation 继续调用 `activateProductionDesktopSession()` 确保 IPC handler 顺序。

### 7.4 DesktopSessionFactory

从 `src/main/main.ts` 移出的 factory 应完整拥有现有生产 wiring：

- `installAssetProtocol()` 的 active asset root 更新。
- 透明 `BrowserWindow`。
- mouse passthrough、Presence、Special、Scale、DND、Movement、Drag、context menu、timeline controller。
- 位置和 Home Anchor 加载/保存。
- renderer load、ready diagnostics、runtime error 检查。
- fullscreen settled 后 presentation。

factory 返回满足现有 `SwitchableDesktopSession<PreparedDesktopModel>` 的 adapter，并额外提供 app-level controls。不要把这些 controller 逐个暴露给管理中心。

## 8. 管理中心窗口与 Tray

### 8.1 ManagementWindowController

接口建议：

```ts
interface ManagementWindowController {
  open(): Promise<void>;
  close(): void;
  focus(): void;
  isOpen(): boolean;
  dispose(): void;
}
```

- 首次启动默认打开；后续启动若上次角色有效恢复则不强制弹出，恢复失败或无可恢复角色时自动打开。P1.0 尚无角色恢复，因此产品模式启动总是打开。
- 用户关闭窗口时只销毁/隐藏该窗口，不退出 App。
- 重开时创建新 renderer，IPC subscription disposer 跟随窗口销毁。
- 保存 bounds 为 SHOULD HAVE；恢复时按当前 display workArea 夹取。
- 管理中心绝不持有 DesktopSession 或 install job；窗口销毁不影响后台 owner。

### 8.2 app-level Tray

现有 `DesktopTrayController` 已证明 Tray 可跨 Session rebuild。P0 可选择：

- 扩展其构造参数，接收 `openManagement` 和 `hasActiveSession`；或
- 保留 `DesktopTrayHandle` adapter，新建更通用的 `ProductTrayController`。

推荐第二种，因为菜单已从“Desktop visibility controller”升级为“App navigation controller”，删除旧模块后复杂度不会消失。仍复用 `DesktopVisibilityState` 和 Electron Tray handle 创建代码。

菜单刷新由 app snapshot 驱动；无 active Session 时“显示/隐藏桌宠”禁用。Tray click 默认打开管理中心，context menu 提供完整操作。

### 8.3 Electron 生命周期

- `app.requestSingleInstanceLock()` 为产品版本 MUST HAVE；second instance 调用 management `open/focus`，不得创建第二套 ProductApplication/Tray。
- 不再依赖“所有窗口关闭即退出”。只允许统一 `DesktopExitController` 调用 `app.quit()`。
- macOS 生命周期不在 P0；Windows 上 Tray 是 resident owner。
- `will-quit` 仍做最终幂等 dispose，但正常路径必须提前完成 settings/placement 保存。

## 9. 错误模型

### 9.1 错误码

```ts
type ProductErrorCode =
  | "INVALID_REQUEST"
  | "PRTS_CHARACTER_NOT_FOUND"
  | "PRTS_NETWORK_ERROR"
  | "PRTS_RESPONSE_INVALID"
  | "DOWNLOAD_FAILED"
  | "DOWNLOAD_CANCELLED"
  | "DISK_WRITE_FAILED"
  | "MANIFEST_INVALID"
  | "ASSET_HASH_MISMATCH"
  | "ATLAS_INVALID"
  | "SPINE_VERSION_UNSUPPORTED"
  | "RUNTIME_VALIDATION_FAILED"
  | "MODEL_NOT_INSTALLED"
  | "SESSION_BUSY"
  | "SESSION_DRAG_ACTIVE"
  | "SESSION_INTERACT_ACTIVE"
  | "SESSION_SPECIAL_ACTIVE"
  | "SESSION_ACTIVATION_FAILED"
  | "SESSION_ROLLBACK_FAILED"
  | "APP_EXITING"
  | "INTERNAL_ERROR";
```

### 9.2 映射原则

- 底层模块继续抛出具体 Error；`resource-errors.ts` 在 seam 处映射，不把用户文案散落到 fetcher/validator。
- 保留 `cause` 和 detailsId 供日志/诊断，但 UI 默认只显示可操作信息。
- `AbortError` 映射为 cancelled，不显示红色失败。
- 失败状态必须包含 `retryable`；重试动作由 Main 保存，不由 renderer 猜测。
- 任何未识别错误映射为 `INTERNAL_ERROR`，同时记录上下文、job/session revision 和 identity（不记录敏感路径到默认 UI）。

## 10. 推荐界面与模块对应

| 界面区域 | Main 模块 | 数据 / 命令 |
| --- | --- | --- |
| 我的角色 | InstalledCatalog | catalog snapshot、validate/repair、activate |
| 添加角色 | ResourceCoordinator | search result、install job、cancel/retry |
| 当前桌宠 | DesktopSessionCoordinator | active/target、activate/switch、busy reason |
| 显示/隐藏 | DesktopVisibilityState | manual/fullscreen/effective snapshot |
| DND | DesktopFullscreenOwner | manual + auto + effective snapshot |
| Activity Area | ActivityAreaPreference + current session adapter | FREE/NEARBY、reanchor result |
| 尺寸 | CommittedUserScale + current scale controller | 75/100/125、transaction rejection |
| Scheduler | scheduler-mode | 只读值；无命令 |
| Tray | ProductTrayController | open management、toggle visibility、exit |
| 退出 | DesktopExitController | stop jobs、save、dispose、quit |

## 11. 最小开发步骤与验收

每一步应单独提交并可回滚。开始前从冻结 tag 建立独立产品化分支；本设计不创建分支或提交。

### Step 1 — P1.0 最小应用外壳

改动：新增 `product-state.ts`、`product-paths.ts`、`product-settings.ts`、最小 ProductApplication、单实例锁、管理中心 BrowserWindow/preload/IPC/空状态和 app-level Tray；不接 DesktopSession、搜索或下载。

测试：

- settings missing/corrupt/schema mismatch/atomic commit。
- last-active 只在明确 commit 时更新。
- path 注入可用临时目录测试；生产目标路径为 userData。
- snapshot revision 严格单调，订阅 dispose 后不再通知；listen-first bootstrap 不丢更新。
- 窗口创建、关闭、Tray 重开、IPC sender/输入验证、second-instance 聚焦。

验收：真实 Windows 完成“启动产品模式 → 管理中心出现 → 关闭 → Tray 重开 → Tray 退出”；完整 `npm run verify` 通过；`scheduler-mode.ts` 无差异。

预计范围：6–10 个新 main/renderer 文件、4–7 个测试文件，`main.ts` 只增加产品入口分流，不抽取 DesktopSessionFactory。

### Step 2 — InstalledCatalog 与资源 coordinator

改动：新增 manifest 扫描、search job、install job、typed errors；抽出 `resolveViaPage()`；给既有下载函数增加可选 progress observer。安装请求验证 searchId + identity。此步先不改变包提交格式。

测试：

- 多角色/皮肤/模型扫描、重复 identity、坏 JSON、缺文件、hash 错误。
- 搜索 abort、非法角色页、非法 PRTS redirect。
- progress phase 顺序和 file count；cache hit 也产生完成事件。
- 同 identity 去重，不同 identity 可按策略串行或有限并行。P0 推荐全局串行，匹配现有限速。

验收：使用真实已缓存 fixture 完成 scan → prepare；伪造/过期 searchId 和不属于结果的 identity 均被 Main 拒绝。

预计范围：4–6 个新 main 文件，修改 `package-manager.ts`、`fetcher.ts` 的可选 observer/存储注入，5–8 个测试文件。

### Step 3 — generation + committed pointer（独立切片）

改动：在不重写下载/校验管线的前提下新增 staging generation、committed pointer 和旧 generation 保留策略。

测试与验收：在下载每个阶段、文件写入、manifest 写入、pointer 切换、校验和取消点做故障注入；每次失败后旧 committed generation 仍能加载；成功提交后迟到 job 不能改回 pointer。

预计范围：独立设计、独立提交、独立 acceptance；不得与 P1.0 合并。

### Step 4 — 抽出 DesktopSessionFactory / Coordinator

改动：从 `main.ts` 搬移生产 activation 和 active runtime adapter；实现无 Session 初次激活；复用 `DesktopModelSwitchTransaction`。

测试：

- initial activation success/failure 无 lease 泄漏。
- prepare fail 保留旧 Session。
- activation fail rollback；rollback fail 进入 DEGRADED。
- stop/exit abort late prepare；旧 completion 不覆盖新 snapshot。
- 单 guard 下从不出现两个 active Session。
- controls 只作用于 current revision。

验收：现有 `verify-desktop`、`verify-switch`、Special transaction、fullscreen、Tray exit 全部继续通过；真实生产切换至少 50 次无资源泄漏回归。

预计范围：2–4 个新 main 文件，`main.ts` 大幅减行但语义搬移，既有 desktop 模块原则上不改；4–6 个测试文件。

### Step 5 — 完整管理中心功能和 IPC

改动：新增 ProductApplication、ManagementWindowController、management preload、management renderer、IPC validation。

测试：

- first launch、restore success/failure、窗口 close/reopen、sender validation、payload validation。
- 迟到 snapshot 和迟到 command completion 不回退 UI。
- 管理中心重建 10 次无 listener 泄漏，Session revision 不变。
- no active Session 时关闭窗口，Tray 仍能重开。

验收：手工完成流程 A、B、C、G、H；管理中心 DevTools/renderer 无 Node 全局，任意自造 IPC payload 被拒绝。

预计范围：5–8 个新 renderer/main 文件，Vite 增加一个入口，3–5 个测试文件。

### Step 6 — Tray 和用户控制接线

改动：app-level Tray 菜单；管理中心接 DND、Activity Area、visibility、scale；Scheduler 只读。

测试：

- 无 Session/有 Session 的菜单 enabled 状态。
- manualHidden 与 fullscreenHidden 合并不回归。
- DND 快照和 Activity Area 持久化。
- Special 中 scale、switch 继续拒绝。
- Tray 重新打开管理中心不会 rebuild Session。

验收：真实 Windows Tray 执行 open/hide/show/exit；全屏中恢复不抢焦点；Scheduler 默认仍为 legacy。

预计范围：修改/替换 Tray controller 1–2 个文件，管理 UI 2–3 个文件，3–5 个测试文件。

### Step 7 — 端到端产品流程与退出

改动：整合 search/install/activate、notices、exit hooks；只修复产品编排问题。

测试：

- 自动化覆盖 A–I；失败注入覆盖 network/hash/runtime/activation/rollback/settings-save。
- 下载中退出、切换中退出、管理中心关闭时下载继续。
- exit 幂等、迟到事件失效、临时 generation 清理。

验收：无 CLI 完成完整首次安装和重启恢复；真实 Windows 退出后 60 秒进程检查无残留；完整 `npm run verify` 通过。

预计范围：2–4 个编排/验收文件和文案调整；不触碰 Spine renderer/Scheduler 算法。

### Step 8 — Windows 打包（明确延期）

本步骤不属于 P0 当前实施，也不得在本轮开始。后续独立阶段才选择 packager、asar/unpack、图标、签名、installer、升级和卸载策略。

## 12. 测试分层

| 层级 | 测试面 | 不应测试的内容 |
| --- | --- | --- |
| ProductState / settings | 纯状态与原子持久化接口 | Electron UI。 |
| ResourceCoordinator | temp root + fake resolver / real validator | 直接断言私有 job map。 |
| DesktopSessionCoordinator | fake factory + real switch transaction | 重测 Spine animation 内部。 |
| Management IPC | fake BrowserWindow/webContents + payload validation | 通过任意 ipcMain 全局调用绕过 sender。 |
| Electron integration | 真 BrowserWindow/preload/IPC、真实 Session lifecycle | 把 Vitest mock 当作产品通过证据。 |
| Windows acceptance | 真 Tray、透明窗口、全屏、退出残留 | 在未打包阶段宣称 installer 通过。 |

模块的 interface 是主要测试面。抽取完成后，新测试应通过 ProductApplication、ResourceCoordinator 和 DesktopSessionCoordinator 验证行为，而不是继续调用 `main.ts` 私有函数。

## 13. 风险与缓解

| 风险 | 等级 | 影响 | 缓解 / 验收门槛 |
| --- | --- | --- | --- |
| `main.ts` 抽取时改变生产 activation 顺序 | 高 | rebuild 再现 handler race、透明窗口空白。 | 保留 `activateProductionDesktopSession()`；搬移前后 production acceptance 对照；50 次 rebuild。 |
| 同目录更新破坏 last-known-good | 高 | 新下载失败后 rollback 也无法读旧包。 | generation + committed pointer；故障注入证明旧代际仍可启动。 |
| 资源根仍在安装目录 | 高 | 打包后不可写或升级丢资源。 | ProductPaths 注入；产品 canonical root 使用 userData；打包前硬门槛。 |
| 双 renderer IPC 串线 | 高 | 管理窗口可操纵桌宠内部事务，或旧窗口迟到命令污染状态。 | 独立 channel/preload、sender 校验、revision/requestId。 |
| 关闭管理中心触发 app 退出 | 中 | 桌宠和下载中断。 | 统一 app exit，禁用通用 window-all-closed quit；G/H acceptance。 |
| 下载进度与真实工作不一致 | 中 | UI 卡住或倒退。 | 阶段事件单调；未知总数不伪造百分比；job revision。 |
| 搜索被误解为模糊搜索 | 中 | 用户期待不符。 | UI 明示“输入准确 PRTS 角色名”；模糊索引 Deferred。 |
| settings 与 position 双写竞态 | 中 | last-active 与 placement 不一致。 | 各自单 owner；退出顺序固定；last-active 仅激活成功提交。 |
| Activity Area controller 被 Session rebuild 丢失 | 中 | 菜单与管理中心状态不一致。 | preference app-level，session adapter 每次 activation 重绑；snapshot 验证。 |
| userScale 持久化扩大 transaction 风险 | 中 | Special/Scale 回归。 | 已延期；P0 保持重启 100%，未来单独设计并重跑 Stage 3 tests。 |
| fullscreen helper 与无 Session 生命周期 | 中 | 首次空态也启动 helper 或退出残留。 | owner 决策：App 级始终运行或 active Session 才运行，但只能有一个；两态都测试。推荐 App 启动即运行，保证 DND snapshot 一致。 |
| hidden BrowserWindow 解析 PRTS 易受页面变化影响 | 中 | 搜索失败。 | 抽出 resolver adapter、typed error、保留 HTML parser tests；不猜资源 ID。 |
| 现有 asset protocol 使用单一全局 active root | 中 | 切换/rollback 时 root 迟到更新。 | 只允许 SessionCoordinator 在 activation transaction 中更新；旧 webContents 销毁后再切换；revision guard。 |
| Windows installer 未存在 | 已知缺口 | 无法面向终端用户分发。 | 独立 packaging 阶段；P0 文档不得标记为完成。 |

## 14. 预计改动范围

若按上述最小方案实施，预计：

- 新增 main 产品模块约 10–14 个文件。
- 新增 management renderer/preload 约 4–6 个文件。
- 新增/调整测试约 15–25 个文件，另加 1 个产品 acceptance 入口。
- 修改 `src/main/main.ts` 以搬移编排、选择 product/CLI adapter；该文件是最大 diff。
- 小幅扩展 `src/main/package-manager.ts`、`src/main/fetcher.ts` 的可选 observer 和安装目标注入。
- 可能扩展或替换 `src/main/desktop-tray.ts`；复用 `DesktopTrayHandle` 和 visibility 状态。
- 修改 `vite.config.ts` 增加 management 入口，修改 `package.json` 增加产品开发启动/验收脚本。
- 不应修改 `src/renderer/desktop-renderer.ts` 的 Spine 渲染、FSM 或 Scheduler 逻辑；若编排接线必须改动，应保持极小且单独审查。
- 不应修改 `src/main/scheduler-mode.ts` 的默认值。
- 不触碰 tag `debt-convergence-v2-final`，不加入第三方游戏素材。

粗略代码范围为“中等规模产品外壳 + 高风险入口抽取”，不是简单加一个窗口。最大的风险不在管理 UI，而在保持 Session activation、回滚和资源提交的冻结语义。

## 15. Owner 已确认的产品决策

1. P0 搜索只支持准确 PRTS 角色名，模糊搜索延期。
2. generation + committed pointer 为正式方向，独立开发并做故障注入验收。
3. userScale 持久化延期。
4. 管理中心关闭不取消下载。
5. 单实例锁为产品版本 MUST HAVE。
6. 旧 `assets/characters` 只能显式导入、校验并复制；禁止自动迁移。
7. Scheduler 默认 `legacy`，管理中心只读显示实际运行模式。
8. Windows installer 延期。
