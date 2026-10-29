# Arknights-SpinePet-Lab Architecture Extensibility Audit

> 审查基线：`product-p1.2c` / `5c45e1864229a7be1ddff673cae41afb22e3b81a`
>
> 审查日期：2026-10-29
>
> 性质：只读架构审查；未修改生产代码、依赖、Scheduler、Renderer 行为或冻结标签。

## 1. 结论摘要

现有架构不需要整体重写。P1.2C 已形成四个可继续复用的深模块：

- `ProductApplication` 负责产品启动、恢复、管理窗口、Tray 与退出编排；
- `DesktopSessionCoordinator` 负责唯一桌宠 Session 的激活、切换、rollback 与 `lastActiveModel` 提交；
- `InstalledCatalog` + `GenerationStore` 负责可信资源定位、运行时复验和 last-known-good；
- preload + Main IPC 负责 Renderer 隔离、发送者鉴权和 revisioned snapshot。

语音与 AI 的主要缺口不是存储或 Renderer 能力，而是缺少三个稳定 Seam：

1. Renderer 到 Main 的类型化 `DesktopBehaviorEvent`，可靠表达 Interact、Idle 等语义事件；
2. `DesktopSessionCoordinator` 的已提交生命周期事件，表达 activated / switched / rollback / disposed；
3. 独立于 `ProductStateStore` 全量快照的流式会话通道，表达 LLM delta、取消、超时和 TTS 状态。

必须优先处理的明确技术债是桌面窗口生命周期与 Session 切换事务脱节。当前产品右键菜单直接调用 `session.activate()`（`src/main/product/product-entry.ts:169`），切换事务先销毁旧窗口再创建新窗口（`src/main/desktop-switch.ts:103`），而全局 `window-all-closed` 在 `desktopSwitchInProgress` 为 false 时退出应用（`src/main/main.ts:2890`）。Legacy 入口在切换前后设置该全局标志（`src/main/main.ts:1565`），产品右键路径没有。这解释了已复现的“仅桌宠窗口存在时右键切换角色/皮肤导致进程退出；管理中心打开时不退出”。该问题不是语音功能造成，但若不先修复，任何 Session 级音频或 AI 生命周期都会继承错误退出与迟到回调风险。

## 2. 当前架构

### 2.1 主要模块依赖图

```mermaid
flowchart LR
  Entry["product-entry.ts\nComposition Root"]
  App["ProductApplication"]
  State["ProductStateStore\nrevisioned product snapshot"]
  Settings["ProductSettingsStore\nproduct-settings.json"]
  Catalog["InstalledCatalog"]
  Gen["GenerationStore"]
  Session["DesktopSessionCoordinator"]
  Tx["DesktopModelSwitchTransaction"]
  Factory["ProductionDesktopSessionFactory"]
  Desktop["DesktopSession\nSingleDesktopSessionGuard"]
  Host["main.ts Electron host\nwindow/controllers/IPC"]
  DRender["Desktop Renderer\nPixi + Spine + behavior FSM"]
  MWin["ManagementWindowController"]
  MPreload["management-preload.cjs"]
  MRender["Management Renderer"]
  PIPC["product-ipc.ts"]
  Exit["DesktopExitController"]
  Disk[("character-packages\ncommitted generations + legacy")]

  Entry --> App
  Entry --> State
  Entry --> Settings
  Entry --> Gen
  Entry --> Catalog
  Entry --> Session
  Entry --> PIPC
  Entry --> MWin
  App --> Settings
  App --> Catalog
  App --> State
  App --> MWin
  App --> Session
  App --> Exit
  Catalog --> Gen
  Catalog --> Disk
  Gen --> Disk
  Session --> Catalog
  Session --> Tx
  Session --> Factory
  Session --> Settings
  Session --> State
  Factory --> Desktop
  Factory --> Host
  Host <-->|"narrow desktop preload IPC"| DRender
  PIPC <-->|"authorized sender + validated commands"| MPreload
  MPreload <-->|"contextBridge only"| MRender
  PIPC --> State
  Exit --> Desktop
```

依赖方向总体正确：Renderer 不直接访问文件系统、manifest、Generation Store 或 `ipcRenderer`；Main 持有资源、Session、搜索和安装真值。当前最明显的反向压力集中在 `main.ts`：它同时承担 CLI、PRTS 隐藏窗口、生产窗口 build plan、十余组桌面 IPC controller、验收入口和 Electron 全局生命周期。

### 2.2 模块职责与实际调用关系

| 模块 | 当前实现与调用证据 | 扩展性判断 |
|---|---|---|
| `ProductApplication` | `start()` 先安装 IPC、second-instance handler 和 Tray，再加载设置、扫描 Catalog、恢复 Session；`requestExit()` 复用同一 Promise 并取消 startup（`src/main/product/product-application.ts:43`, `:106`）。 | 接口小、依赖可替换，适合继续作为 App-level 生命周期 owner。 |
| `DesktopSessionCoordinator` | `activate()` 调用 `catalog.prepareInstalled()`、`factory.create()`，成功后才更新 ACTIVE 并保存 identity；切换由 `DesktopModelSwitchTransaction` 执行并处理 rollback（`src/main/product/desktop-session-coordinator.ts:58`, `:132`, `:216`）。 | 事务语义可复用；缺少对外 lifecycle event Seam。 |
| `DesktopSession` | `SingleDesktopSessionGuard.acquire()` 保证进程内唯一 lease；Session 集中登记 controller disposer，并在 `abort()` 销毁窗口和释放 lease（`src/main/desktop-session.ts:16`, `:43`）。 | 是挂接 Session-scoped 订阅和清理的正确位置。 |
| Spine Renderer | `enterState()` 和 `dispatch()` 在 Renderer 内驱动 FSM、动画、移动和计时；Interact 完成来自 Spine animation listener（`src/renderer/desktop-renderer.ts:1023`, `:1083`）。 | 行为真值存在，但没有产品级事件输出；文件已达 2297 行，不应再直接塞入音频/AI 编排。 |
| `ProductStateStore` | 单一 `ProductState` 包含 app/session/catalog/search/download/characterInstall/scheduler；更新时深拷贝并用 `JSON.stringify` 比较五个大切片（`src/main/product/product-state.ts:164`, `:205`, `:254`）。 | 适合低频产品摘要；不适合 token/audio-frame 高频流。 |
| `ProductSettingsStore` | V1 仅含 management bounds 和 `lastActiveModel`；写入通过 `#writeTail` 排序并原子 rename（`src/main/product/product-settings.ts:28`; `src/main/manifest-store.ts:45`）。 | 原子性好；没有 schema migration，新增设置前必须补演进路径。 |
| `InstalledCatalog` | `scan()` 并行扫描 legacy 与 committed generation，验证、按 stable identity 去重并只保存 launchable manifest 映射；`prepareInstalled()` 再读 manifest 和执行 runtime validator（`src/main/product/installed-catalog.ts:72`, `:102`）。 | 可继续作为 Model 资源真值；不能直接承担角色语音、人格和聊天记录。 |
| `GenerationStore` | 新包进入 staging，验证 manifest/runtime 后 rename 为 generation，再原子提交 `committed.json`；`scan()` 只信 pointer（`src/main/product/generation-store.ts:20`, `:73`, `:84`, `:103`）。 | last-known-good 边界成熟；语音若进入包契约也必须通过可信 manifest，不能用旁路 sidecar。 |
| 产品 IPC / Preload | `installProductIpc()` 校验唯一管理窗口 sender，并严格解析命令；management preload 只暴露窄方法（`src/main/product/product-ipc.ts:30`; `src/renderer/public/management-preload.cjs:1`）。窗口启用 `contextIsolation + sandbox`（`src/main/product/product-entry.ts:202`）。 | 安全基础可复用；LLM 流式数据应使用独立通道而非扩张通用 command/full snapshot。 |
| Management Renderer | 通过 revisioned snapshot handshake 接收状态，迟到 revision 被丢弃（`src/renderer/management-snapshot.ts:10`）。 | 适合管理状态；对话 UI 应独立成模块或窗口，避免继续集中到当前 373 行 DOM renderer。 |
| `DesktopExitController` | 幂等退出，先停止 rebuild/listener、保存位置，再处置 pending/active Session、Tray 和 app（`src/main/desktop-exit.ts:17`, `:27`）。 | 是未来音频/AI shutdown 的统一汇合点，不应另建退出路径。 |

### 2.3 启动、激活、切换和退出生命周期

```mermaid
sequenceDiagram
  participant App as ProductApplication
  participant Settings as ProductSettingsStore
  participant Catalog as InstalledCatalog
  participant Coord as DesktopSessionCoordinator
  participant Factory as ProductionDesktopSessionFactory
  participant Session as DesktopSession
  participant Renderer as Desktop Renderer
  participant Exit as DesktopExitController

  App->>Settings: load(signal)
  App->>Catalog: scan(signal)
  alt lastActiveModel exists
    App->>Coord: activate(identity)
    Coord->>Catalog: prepareInstalled(identity)
    Catalog->>Catalog: manifest + hash + runtime revalidation
    Coord->>Factory: create(prepared)
    Factory->>Session: acquire unique lease / install handlers
    Factory->>Renderer: boot
    Coord->>Settings: saveLastActiveModel(identity)
  else missing or restore failed
    App->>App: open management window
  end

  Note over Coord,Session: switch: prepare -> dispose old -> activate new -> rollback if needed

  App->>Exit: requestExit()
  Exit->>Coord: stop rebuild / stop listeners
  Exit->>Session: save position / dispose
  Exit->>App: destroy tray / quit
```

关键边界：`lastActiveModel` 只在真实 `factory.create()` 或切换事务成功后提交；位置、Home Anchor 和 Activity Area 由现有 desktop position 路径维护，与 Product Settings 分离。未来语音/AI 不应改变这两个既有持久化语义。

### 2.4 当前数据流

1. 管理 Renderer 只提交 stable `ModelIdentity`、requestId 或 Main-owned searchId；不提交路径和下载 URL。
2. `product-ipc.ts` 校验 sender 和 payload，调用 Main-owned coordinator。
3. `InstalledCatalog` 将 stable identity 解析为经过复验的本地包；Renderer 永远看不到绝对路径。
4. `DesktopSessionCoordinator` 将 `PreparedDesktopModel` 交给唯一 Production factory。
5. Desktop preload 将指针、拖拽、窗口事务和调试消息送回 Main；行为状态本身仍只在 Renderer 内。
6. `ProductStateStore` 将低频产品状态作为完整 revisioned snapshot 广播给管理窗口。

## 3. 角色语音接入方案

### 3.1 可靠事件来源

当前可用的语义真值是 `PetState` / `PetEvent`（`src/main/fsm.ts:3`, `:7`），不是动画显示名：

- 点击触发 `INTERACT_REQUESTED`（`src/renderer/desktop-renderer.ts:1153`）；
- Spine 非循环动画完成后触发 `INTERACT_COMPLETE`（`:1073`）；
- 进入 Idle 由 `enterState("IDLE")` 统一发生（`:1023`）；
- 模型切换成功由 `DesktopSessionCoordinator` 在 transaction success 后更新 ACTIVE（`src/main/product/desktop-session-coordinator.ts:155`）。

现有 `recordBehaviorTimeline()` 不能作为语音事件源。它发送格式化字符串，且只在 Scheduler `v2.1` 时产生（`src/renderer/desktop-renderer.ts:1028`）；默认 Scheduler 是 `legacy`。解析日志字符串还会把显示名、时序和产品行为耦合在一起。

最小新增接口应是单一类型化消息：

```ts
interface DesktopBehaviorEvent {
  sessionRevision: number;
  sequence: number;
  from: PetState;
  to: PetState;
  trigger: PetEvent;
  occurredAtMonotonicMs: number;
}
```

Renderer 在 transition 真正生效后发出；Main 必须校验 IPC sender 属于当前 `DesktopSession`，并用 Main 已知的 Session identity 绑定角色，不能信任 Renderer 自报 identity。`sessionRevision + sequence` 用于丢弃旧窗口迟到事件和重复消息。

角色/皮肤切换事件不应从 `ProductStateStore` 反推。应给 `DesktopSessionCoordinator` 增加窄订阅 Seam，至少发布：`activated`、`switch-started`、`switch-committed`、`rollback-committed`、`deactivated`。只有 committed 事件可以切换语音上下文。

### 3.2 音频执行进程

建议职责拆分：

- Main 中的 `AudioPlaybackCoordinator` 持有身份、策略、队列、静音、音量、DND、Session revision、AbortSignal 和退出清理；
- 独立、隐藏、sandboxed Audio Renderer 只负责 Web Audio/HTML media 解码与播放，通过窄 preload 接收 Main 已授权的 opaque asset handle；
- Desktop Renderer 只发布行为事件，不直接播放，不持有语音队列；
- Management/Conversation Renderer 只发用户命令和展示状态，不获取文件路径。

不建议直接在 Spine Renderer 播放：该窗口在角色切换中会被销毁，TTS/聊天播放也不天然依附可视桌宠窗口；同时会继续增加 2297 行 Renderer 的职责。不建议把播放策略放进隐藏 Audio Renderer：DND、Session commit、退出与身份真值都在 Main。

隐藏 Audio Renderer 必须作为 App-level 资源显式注册到统一退出流程，并有独立崩溃恢复上限；它不能被用作掩盖 `window-all-closed` 切换缺陷的“常驻窗口”。

建议的输出 Adapter 保持小接口：

```ts
interface AudioOutputPort {
  play(request: TrustedAudioRequest, signal: AbortSignal): Promise<"completed" | "interrupted">;
  setGain(gain: number): void;
  setMuted(muted: boolean): void;
  dispose(): void;
}
```

生产 Adapter 是 Audio Renderer，测试 Adapter 是可控 fake。排队、优先级和冷却都留在 Main coordinator，不泄漏到输出 Adapter。

### 3.3 资源与 Character / Skin 关联

当前 `CharacterManifest` schema 1/2 只正式描述 skeleton、atlas、textures、files、动画和 capabilities（`src/main/types.ts`）；`InstalledCatalog` 的定位键是完整 `ModelIdentity`。原始语音通常属于 Character，少数可由 Skin 覆盖，不应绑定显示名称或假设一个 Skin 只有一个模型。

建议建立稳定的 `CharacterMediaIdentity` 和可信解析规则：

- 必需键：`characterId`；
- 可选覆盖：`skinId`；
- cue 使用稳定枚举/字符串（如 `interact`, `idle`, `switchIn`），但文件名不是 cue；
- 解析优先级：skin override → character default → unavailable；
- 当前 Session 的完整 `ModelIdentity` 只提供运行上下文，不成为语音包去重键。

第一版若语音随模型 generation 一起分发，必须把 voice index 纳入新版 manifest 和 validator，并由 committed pointer 保护，不能将未校验 sidecar 文件塞进 generation。若后续语音包需要独立更新，应增加 `CharacterMediaCatalog`/media generation store；在出现第二个真实实现后再提取共用的 staging/pointer 原子提交 primitive，不应现在先做抽象框架。

### 3.4 播放策略

Main coordinator 至少需要四类明确策略：

- 音量：全局 master gain，可选 character voice/TTS 分通道；
- 静音：即时生效但不修改正在运行的 Session；
- 打断：用户主动点击 > AI TTS > 自动 Idle；角色切换和退出强制停止旧 scope；
- 队列：自动 Idle 使用 drop/coalesce；Interact 使用短队列或 replace；TTS 按同一回复顺序播放。

所有播放都带 `sessionRevision` 或 `conversationId` scope。旧 Session、旧 AI request 或被取消任务的迟到完成回调只能结算自己的 Promise，不能开始下一段音频。

### 3.5 Scheduler、DND 与 Session 冲突

语音应观察行为，不驱动 Scheduler。第一阶段保持 Scheduler `legacy` 默认，避免语音播放完成反向触发 FSM。

当前 DND policy 仅控制 Auto Move/Special，并明确允许用户交互（`src/main/disturbance-policy.ts:34`）；没有音频语义。必须单独定义：

- 自动 DND/fullscreen：禁止自动 Idle 和自动 TTS 播放；
- 手动 DND：默认抑制所有自动语音，用户主动试听是否允许由设置明确决定；
- 隐藏桌宠：默认停止/抑制自动语音；
- Interact 是否发声不能简单等同于 `allowsUserInteraction: true`。

Session 切换时，旧语音在 `switch-started` 可暂停或继续，但必须在 `switch-committed` 停止旧 identity；rollback commit 则恢复旧 identity 的新事件订阅，不重放已中断音频。

## 4. AI 对话接入方案

### 4.1 Main-owned 模块边界

建议新增一个深模块 `ConversationCoordinator`，Main 持有：

- 当前 request、AbortController、deadline 和 sequence；
- persona/history 的 stable character 归属；
- Provider Adapter、可选 TTS Adapter、SecretStore Adapter；
- 并发、上下文长度、成本与重试策略；
- 对 Renderer 发布的安全 view model。

最小 LLM Provider Adapter：

```ts
interface LlmProviderPort {
  stream(
    request: NormalizedChatRequest,
    signal: AbortSignal,
  ): AsyncIterable<NormalizedChatDelta>;
}
```

Provider 特有 model name、HTTP、鉴权、错误码和 usage 格式留在 Adapter。Coordinator 只处理规范化 message、delta、finish reason 和 usage。不要让 Renderer 提交 provider URL、API key 或任意 headers。

### 4.2 对话窗口与 IPC

对话 UI 建议使用独立 Conversation Renderer（独立窗口或 P1.3 shell 内独立 renderer module）与窄 preload：

- Renderer → Main：`sendMessage(requestId, conversationId, text)`、`cancel(requestId)`、明确的 voice/mic command；
- Main → Renderer：request-scoped `started/delta/completed/failed/cancelled/usage`；
- 每个 delta 带 `requestId + monotonically increasing sequence`；
- sender 必须是当前 Conversation Window；输入长度、ID 和命令 shape 严格校验；
- 窗口关闭时按产品策略 cancel 或 detach，但重开不能重复请求。

不要把 token delta 写入 `ProductStateStore`。当前 store 每次更新会深拷贝 Catalog/安装列表，并通过 `JSON.stringify` 比较整块状态；token 级更新会产生不必要 CPU、GC 和完整 snapshot IPC。Product State 最多保留低频摘要，例如 `conversationOpen`、`activeCharacterId`、`speaking`。

现有 `connectRevisionedSnapshots()` 的“先订阅、再取初始 snapshot、丢弃旧 revision”模式可复用于对话摘要；流式正文应使用独立 request stream 和序号。

### 4.3 取消、超时和角色切换

- 每个 send 创建独立 AbortController；用户取消、窗口关闭、App Exit、provider timeout 都汇合到同一 signal；
- Coordinator 丢弃 request revision 不再 current 的迟到 delta；
- timeout 分连接首字节和总时长，不在 Renderer 用计时器猜测；
- 默认每个 conversation 只允许一个 active generation；重试生成新 requestId；
- 角色切换不应篡改已发请求的 persona。请求和记录固定绑定发出时的 `characterId`；
- 推荐默认策略：文字回复可继续并明确标注原角色，角色切换立即取消旧角色 TTS/自动朗读。若产品选择“切换即取消回复”，也应作为 coordinator policy，不由 UI 临时实现。

### 4.4 API Key、隐私与记录

API key 不得进入 `ProductSettingsStore`、`ProductStateStore`、Renderer、日志或 crash message。新增 `SecretStore` interface，由 Main 的 OS-backed credential Adapter 实现；测试使用内存 Adapter。设置只保存 provider id、model preference 和“凭据是否已配置”布尔摘要。

Persona 与会话历史用 stable `characterId` 关联，可选 `skinId` override；绝不使用角色显示名作为主键。历史记录应与 settings 分开存储，并在实现前明确：

- 本地保留周期、删除入口、最大条数/字节；
- 是否保存用户语音转写和生成音频；
- 发往 provider 的 persona/history 范围；
- 敏感日志 redaction；
- 多 provider 时的数据去向提示。

### 4.5 TTS 与用户语音

TTS Adapter 接收规范化文本和 voice profile，返回可取消的音频流/可信 asset handle；播放仍进入同一个 `AudioPlaybackCoordinator`，不能另建第二套播放器。流式回复可按完整句子切片，但必须维持 sequence，取消后不得播放已经迟到合成的片段。

麦克风采集应发生在获得显式用户操作和权限的 sandboxed Conversation/Audio Renderer，Main 只接收有界、带 requestId 的音频 chunk 或文件 handle，再交给 STT Adapter。必须提供可见 listening 状态、立即停止、最大录音时长和 DND/退出清理。Desktop Renderer 不应申请麦克风权限。

### 4.6 网络、性能与成本控制

- 网络：Main-only provider Adapter、allowlisted endpoint/config、connect/read deadline、有限重试且不重试已产生可见输出的请求；
- 隐私：发送前展示 provider 和数据范围，默认不上传桌面状态、路径、安装清单或历史全文；
- 性能：流式 delta 合并后按 UI 帧/短间隔批量发送，避免 token 一个 IPC；
- 成本：每次请求限制输入字符、history token budget、最大输出、并发和自动触发；展示 usage/cost estimate 时必须来自 provider usage 或明确标为估算；
- 自动行为：Idle 语音与 AI 主动消息必须有冷却、每日/会话预算和全局关闭开关，不能由 Renderer 无限触发网络调用。

## 5. 扩展性问题与代码证据

### 5.1 C — 应优先修复的明确技术债

#### C1. Session 切换与 Electron `window-all-closed` 脱节

- 位置：`src/main/desktop-switch.ts:103`、`src/main/main.ts:126`, `:1565`, `:2890`、`src/main/product/product-entry.ts:169`。
- 当前：transaction 在新 Session 创建前 `previous.dispose()`；全局窗口关闭 handler 依赖可变布尔 `desktopSwitchInProgress`。Legacy wrapper 设置它，产品右键菜单直接调用 coordinator，没有设置。
- 风险：真实右键角色/皮肤切换可使应用正常 exit code 0 退出；未来音频窗口、AI request 和 Session event 可能留下错误取消或迟到回调。隐藏音频窗口可能偶然掩盖而不是修复问题。
- 最小方案：引入 Main-owned `DesktopHostLifecycle.beginSessionReplacement()` lease/token；`window-all-closed` 查询 lease，而不是入口专属布尔。让所有 coordinator switch/rebuild 路径通过同一 host Seam。不要靠常驻隐藏窗口。
- 回归：仅桌宠窗口时的菜单切换、管理窗口开/关两种情况、activation fail + rollback、rollback fail、Exit 交叉、SingleDesktopSessionGuard。
- 时机：P1.3 UI/UX 或任何语音/AI Session 绑定前。

#### C2. `main.ts` 的应用级可变状态和生产 build plan 过度集中

- 位置：`src/main/main.ts:125-129` 的 `quitWhenWindowsClose`、`desktopSwitchInProgress`、`desktopExitInProgress`、asset protocol globals；`openSwitchableDesktopPreview()` 从 `:1453` 开始；多个 IPC installer 位于 `:640-:1233`。
- 当前：同一文件组合 CLI、PRTS hidden BrowserWindow、Session plan、window/presence/drag/scale/special/menu/behavior IPC、验收脚本和 app lifecycle，共 2893 行。
- 风险：入口之间漏装 lifecycle guard 已经产生 C1；加入音频/AI 后更容易重复退出、错误 sender scope 和清理顺序。
- 最小方案：先提取 `DesktopHostLifecycle`（window replacement/exit）和 `ProductionDesktopSessionPlanBuilder`（组装现有 controllers）；保留现有 controller 和 Factory，不改变 activation 顺序。
- 回归：Production factory order、所有 desktop IPC sender 检查、switch/rollback、CLI `desktop/verify-*`、Product startup/exit。
- 时机：C1 同批或紧随其后；不是整体重写 `main.ts`。

#### C3. 缺少稳定的行为事件 Seam

- 位置：`src/renderer/desktop-renderer.ts:1023-1098`；`recordBehaviorTimeline()` 位于 `:1028`；`src/renderer/public/desktop-preload.cjs:52`。
- 当前：Interact/Idle 真值只在 Renderer closure；唯一外发是 v2.1-only 的字符串 timeline。
- 风险：语音模块只能复制 FSM、解析日志或侵入 Renderer；legacy Scheduler 下无法工作；迟到事件无法与 Session 区分。
- 最小方案：增加一个 typed behavior-event preload method 和 Main Session-scoped controller，使用 session revision + sequence；保留 timeline 仅作诊断。
- 回归：Interact exactly-once、Interact completion、Idle entry、MOVE→IDLE、pagehide 后无事件、旧 Session 迟到消息丢弃、legacy/v2.1 一致。
- 时机：任何自动语音、丰富行为或 AI 主动交互前。

### 5.2 B — 增加语音/AI 前必须补充的边界

#### B1. Session committed lifecycle event

- 位置：`src/main/product/desktop-session-coordinator.ts:58-190`。
- 当前：状态更新可供 UI 查看，但没有小型订阅接口；消费者若订阅 Product State 会看到 PREPARING/ROLLING_BACK 等中间态并自行推断。
- 风险：音频身份过早切换、rollback 后绑定错误、AI TTS 对旧角色发声。
- 最小方案：Coordinator 在事务真正提交后发布 immutable event；事件不允许消费者驱动 Session。
- 回归：初次激活、same identity、switch success、prepare fail、activation fail + rollback、rollback fail、exit race。
- 时机：语音 coordinator 之前。

#### B2. Settings schema migration 与秘密分离

- 位置：`src/main/product/product-settings.ts:8-18`, `:108`。
- 当前：只接受 version 1，其他版本全部作为 corrupt 回退默认；无迁移函数。
- 风险：加入音量、静音、provider preference 后升级可能丢失 `lastActiveModel`/bounds；误把 API key 放入明文 JSON。
- 最小方案：建立 `parseV1 → migrate → current` 的显式链和 feature namespace；继续复用原子写/排队。Key 使用独立 Main-only `SecretStore`。
- 回归：V1 到新版、未来 version 拒绝、corrupt、atomic failure、write ordering、旧 `lastActiveModel` 保留。
- 时机：第一项可持久化音频/AI 设置前。

#### B3. Character media 可信资源接口

- 位置：`src/main/types.ts` 的 `CharacterManifest`；`src/main/product/installed-catalog.ts:72-125`；`src/main/product/generation-store.ts:84-160`。
- 当前：可信包契约只覆盖模型 runtime；Catalog 映射完整 ModelIdentity。
- 风险：语音 sidecar 绕过 hash/path/symlink 校验，或按显示名/任意目录取文件。
- 最小方案：增加 versioned media manifest + validator + `CharacterMediaCatalog.resolve(characterId, skinId, cue)`；选择随 model generation 或独立 media generation 必须明确，不能目录遍历猜测。
- 回归：character fallback、skin override、missing cue、hash mismatch、symlink/path escape、staging 不可见、pointer corrupt、旧 manifest 兼容。
- 时机：导入/下载第一份真实语音资源前。

#### B4. 对话流与 Product State 分离

- 位置：`src/main/product/product-state.ts:164-258`、`src/main/product/product-ipc.ts:30-75`。
- 当前：所有产品状态通过完整 snapshot 广播；每次更新深拷贝并 stringify 大切片。
- 风险：LLM token/TTS 进度造成高频全量 IPC、GC 和管理 UI 重绘；通用 command 继续膨胀。
- 最小方案：独立 `ConversationCoordinator` + request stream + conversation preload；Product State 只保留摘要。
- 回归：delta ordering、batching、cancel、timeout、late result、window close/reopen、unauthorized sender、payload limits、Exit。
- 时机：AI UI 或 provider 接入前。

#### B5. 统一音频 lifecycle 进入 Exit

- 位置：`src/main/desktop-exit.ts:27-53`、`src/main/product/product-application.ts:120-134`。
- 当前：退出能清理 Desktop Session/Tray，但尚无 app-level audio/conversation participant。
- 风险：隐藏 Audio Renderer、TTS、provider request、mic capture 残留。
- 最小方案：给退出编排注入有序 participant（先禁止新请求/abort，再停止播放/录音，最后销毁窗口）；最终仍由现有 `DesktopExitController`/Product exit 路径 quit。
- 回归：每个阶段抛错仍继续清理、幂等 exit、启动恢复交叉、无 Electron/Helper/provider fixture 残留。
- 时机：创建第一个 app-level audio/conversation 对象时。

### 5.3 A — 当前结构已满足，无需先改

| 项目与位置 | 当前实现 | 风险与影响 | 最小方案 | 回归范围 | 时机 |
|---|---|---|---|---|---|
| Stable identity 与成功后持久化：`src/main/model-descriptor.ts`；`src/main/product/desktop-session-coordinator.ts:216` | `modelIdentityFromManifest()` 产生 stable identity；真实 activation/switch commit 后才保存。 | 若新模块改用显示名会产生跨皮肤、重命名和恢复错误；现有实现本身无缺陷。 | 不修改；persona/history 使用 `characterId`，语音可加 `skinId` override。 | 继续保留 activation、switch、rollback、restart 和旧非基建 identity 测试。 | 所有新模块从设计第一天遵守。 |
| Session 唯一性与清理：`src/main/desktop-session.ts` | Guard 保证唯一 lease；`installDisposer()` 统一 Session-scoped 清理。 | 绕过它会产生双订阅或旧窗口事件；现有容器可直接承载新 disposer。 | 不改接口；behavior event controller 通过现有 disposer 登记。 | 唯一 Session、create failure、window close、abort、重复 dispose。 | 增加行为事件时复用。 |
| 资源 last-known-good：`src/main/product/generation-store.ts:84-160`；`src/main/product/installed-catalog.ts:72-125` | staging/validation/rename/pointer 后才可见，启动前再次校验。 | 旁路写入会失去保护；模型资源本身无需重构。 | 不修改既有语义；新 media 使用同等级可信 contract。 | pointer failure、staging residue、corrupt manifest、legacy、restart。 | 新媒体存储设计时作为硬约束。 |
| 产品启动与取消：`src/main/product/product-application.ts:43-134` | Startup AbortController、stale 检查、单一 exit Promise。 | 新模块若另挂 app 事件会产生退出竞态；现有模式充分。 | 不改；把新 app-level participant 注入现有编排。 | startup/restore × exit、second instance、management reopen。 | 创建 audio/conversation coordinator 时。 |
| Renderer 隔离：`src/main/product/product-entry.ts:197-205`；两个 preload | context isolation、sandbox、无 Node；preload 只暴露窄 bridge，Main 鉴权 sender。 | 新通用 IPC 或 key/path 暴露会破坏安全边界；当前实现无需放宽。 | 每个新 feature 增加专用 typed bridge，保持现有 webPreferences。 | unauthorized sender、payload shape/length、window replacement。 | 每个新 IPC 同步执行。 |
| FSM 纯函数：`src/main/fsm.ts:128-178` | `transitionPetState()`/`selectAutomaticEvent()` 无 Electron 依赖。 | 复制状态机将使语音触发与动画漂移；原函数可直接作为语义来源。 | 不改 FSM；只在 transition commit 后发布 event。 | 所有 state/event pair、legacy/v2.1 parity。 | C3 实施时复用。 |
| Revision handshake：`src/renderer/management-snapshot.ts:10-43` | 先订阅再取 snapshot，缓冲并拒绝旧 revision。 | 适合低频摘要，不适合 token 流；当前逻辑无缺陷。 | 不改；conversation summary 可复用，正文用 request stream。 | 初始获取竞态、乱序、重复 revision、unsubscribe on failure。 | P1.3 状态 shell 或 AI 摘要接入时。 |

### 5.4 D — 可以延后

| 项目与位置 | 当前实现 | 风险与影响 | 最小方案 | 回归范围 | 时机 |
|---|---|---|---|---|---|
| D1 大型 Renderer：`src/renderer/desktop-renderer.ts`（2297 行） | Pixi/Spine boot、input、FSM binding、窗口事务和验收 hook 同处一个文件。 | 继续直接加入音频/AI 会加剧耦合；现在整体重写又会扩大成熟行为的回归面。 | 先完成 C3；出现第二种新输入/行为时，再逐步拆 input、behavior binding、presentation。 | 全部 Electron/WebGL acceptance、拖拽、scale、special、scheduler、interaction bounds。 | C3 后按功能触发，不作为独立大重构。 |
| D2 行为注册表：`src/main/fsm.ts`；`src/renderer/desktop-renderer.ts:1023-1080` | `PetState`/`PetEvent` union 和显式分支覆盖六种行为。 | 大量新增行为会形成多处同步修改；当前显式结构仍清晰、安全。 | 当至少两种真实新行为进入计划时，再引入 behavior definition/capability table。 | FSM matrix、animation capability、scheduler selection、missing animation。 | “更丰富行为”阶段，不阻塞语音/AI。 |
| D3 Generation 全局锁：`src/main/product/generation-store.ts:22`, `:92-99` | module-global `activeInstallKeys` 阻止同 identity 并发安装。 | 多隔离 Store/worker 会共享进程状态，测试局部性较差；当前单实例产品正确。 | 出现第二个并发 owner 后注入 lock registry；不改变 pointer contract。 | 同/异 identity 并发、cancel、异常释放、两个 store root。 | 导入 worker 或第二资源 store 落地时。 |
| D4 Management Renderer 组件化：`src/renderer/management-renderer.ts`（373 行） | 原生 DOM renderer 支撑角色、搜索、安装和 snapshot。 | 直接加入完整对话会使状态和 DOM handler 集中；当前规模尚可。 | P1.3 先定义 feature view model，再按“我的角色 / 添加角色 / 对话”拆模块；不要求更换 framework。 | snapshot rendering、keyboard/accessibility、close/reopen、各 feature 状态隔离。 | P1.3 对话 UI 进入实现时。 |

## 6. 最小必要重构清单

按顺序建议：

1. 修复 C1：用 host lifecycle replacement lease 统一所有 Session 切换路径。
2. 增加 typed `DesktopBehaviorEvent`，由 Session-scoped Main controller 鉴权、排序和清理。
3. 为 `DesktopSessionCoordinator` 增加 committed lifecycle event；不改变 transaction 和 persistence 顺序。
4. 给 Product Settings 增加 migration chain，并建立 Main-only `SecretStore` interface。
5. 定义 `CharacterMediaManifest`/Catalog 与验证策略，再导入第一份真实语音。
6. 实现 Main-owned `AudioPlaybackCoordinator` + sandboxed Audio Renderer Adapter，并接入 DND/visibility/Exit。
7. 实现独立 `ConversationCoordinator`、Provider Adapter 和 request stream；Product State 只加摘要。
8. 最后接 TTS 和麦克风 Adapter，共用 Audio coordinator 与统一取消/退出。

以上每一步都可独立提交和验收；不要求先重写 `main.ts` 或 Spine Renderer。

## 7. 对 P1.3 UI/UX 的约束和建议

1. UI 只消费 view model：不得显示/传回绝对路径、manifest、provider key、下载 URL 或内部 generation id。
2. “角色”仍以 `characterId` 为稳定主语；Skin 是可选上下文，ModelIdentity 只用于桌宠资源启动。
3. 对话状态至少明确区分 `idle / listening / thinking / streaming / speaking / cancelling / failed`，不可用一个 loading 布尔覆盖。
4. 所有长任务提供 cancel；取消的最终状态由 Main 确认，UI 不乐观伪造成功。
5. 提供明确的 mute、master volume、自动 Idle 语音、Interact 语音、TTS 自动朗读和 DND 行为设置；默认自动联网/自动发声应保守。
6. 角色切换时，UI 必须显示当前回复属于哪个 character；不能把旧角色回复无提示地显示成新角色。
7. 麦克风必须有持续可见的 listening indicator、停止入口、权限错误和最大时长提示。
8. 对话 UI 使用独立 module/window bridge；不要把 token stream 塞进当前 Management full snapshot。
9. P1.3 的右键角色/皮肤切换体验在 C1 修复并有 Electron 集成测试前不应继续扩张。
10. 不提供尚未接通 Main-owned coordinator 的“语音/AI”假按钮。

## 8. 建议后续开发顺序

```mermaid
flowchart TD
  C1["修复 Session replacement / window lifecycle"] --> E1["Typed behavior events"]
  E1 --> E2["Committed Session lifecycle events"]
  E2 --> S1["Settings migration + SecretStore seam"]
  S1 --> M1["Character media manifest/catalog"]
  M1 --> A1["AudioPlaybackCoordinator + audio renderer"]
  A1 --> V1["原始语音：Interact / Idle / switch"]
  V1 --> C2["ConversationCoordinator + LLM adapter"]
  C2 --> T1["TTS adapter，共用 audio coordinator"]
  T1 --> STT["显式麦克风权限 + STT adapter"]
  STT --> B1["更丰富行为与主动交互"]
```

每个节点的停止条件：完整 deterministic tests、真实 Electron 生命周期验收、Exit 后无本项目进程残留、Scheduler 默认仍为 `legacy`、旧 CLI 不回归。语音/AI 里程碑不应修改 Generation Store 的已冻结原子提交语义，也不应引入第二套 DesktopSessionFactory。

## 9. 审查边界与基线完整性

- 本报告基于真实源代码调用关系，不把文件名当作设计证据。
- 未执行功能开发、依赖安装、Renderer 修改、Scheduler 修改或设置 schema 修改。
- 未创建或移动任何冻结标签；审查开始时 `product-p1.2c` 为 annotated tag，tag object `e4656219f7247759c9e970437f0b246a93f79ed0`，peeled commit `5c45e1864229a7be1ddff673cae41afb22e3b81a`。
- 基线已有记录为 59 files / 459 tests PASS。本轮文档审查不把该历史记录冒充新的 verify 运行。
- C1 是审查期间结合实际复现与源码路径确认的缺陷；本轮保持只读，没有修复。
