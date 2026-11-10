# Character Voice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. If the user chooses delegation, use superpowers:subagent-driven-development instead. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为现有 Windows 桌宠接入可下载的角色原声、手动试听、有效点击语音和低频闲聊，不影响原有驻留与模型切换。

**Architecture:** 主进程持有语音上下文、可选资源安装、语种事务及单通道仲裁；App 生命周期内唯一隐藏 AudioHost 执行受控本地资源的解码和播放。语音页及 SYSTEM 仅发送意图；桌宠通过既有合法 sender 的事件适配层提供被接受的交互和环境状态，不增加动作状态机职责。

**Tech Stack:** TypeScript、Electron 44.5.1、Chromium Web Audio / HTMLAudioElement、Vitest、现有 PRTS fetcher 与原子 JSON 提交。无新增音频引擎依赖。

**Spec:** `docs/superpowers/specs/2026-11-08-character-voice-design.md`

**Implementation status (2026-11-09):** 产品核心路径已接入；类型集中在各职责模块中，产品编排为 `voice-service.ts` 与 `product-voice.ts`。实际完成、验证证据与未达成的实机／性能项目以 `docs/product/VOICE_IMPLEMENTATION_PROGRESS.md` 和 `docs/product/VOICE_ACCEPTANCE.md` 为准，不能将下方原始验收清单全量视为 PASS。

## Global Constraints

- 用户要求：遇到不确定的问题需向用户询问再做决定；这优先于执行技能中自行裁决歧义的建议。
- 2026-11-09 已确认：战斗、养成提示、标题、节日纪念不下载／展示／播放；信赖及晋升后交谈进入随机池；上一句结束后随机等待 3～5 分钟；启动／切换干员后问候、拖动结束回应，同角色换装不报到。
- 已确认：当前生效语音集至少一条完成校验且可解码，即可 PARTIAL 提交语种；其他失败不能回退已提交选择。
- 已确认：SYSTEM 默认语种只主动处理当前继承角色；未激活角色下次使用时处理，不批量下载。
- 已确认：有效操作在上一句结束后可立即再次回应；类别字段为空时可使用经核验的完整标题＋完整条件备用表，未知项排除。
- 已确认：配套皮肤允许同角色 ID 范围内完整名称唯一精确匹配，并须核实 PRTS 模型表确有该皮肤；默认包与专属包按 variant 隔离，不模糊匹配。
- 语音是可选资源，不能阻塞 Spine 模型提交、驻留或失败回滚。
- 不增麦克风、AI 对话、语音合成、战斗语音或未确认的动作映射。启动与切换干员后的一次问候已获授权。
- 不改变现有 Scheduler 缺省、Spine 比例、立绘编辑和冻结的点击／拖动语义。
- HTTPS PRTS 来源校验覆盖每次请求和重定向；未知元数据规则安全降级，不猜文件编号或时装路径。
- 最多 2 个音频下载，模型下载优先；单文件 20 MiB，时长 180 秒，单包暂存 512 MiB；瞬断最多重试 2 次，退避 1 秒、3 秒。
- 默认启用、音量 35%、自动闲聊开启、普通话优先；回退日语→英语→韩语→来源其他语种。网络失败不视为语种不存在。
- 优先级试听 > 点击交互 > 自动闲聊；全局一个播放通道；替换约 80ms 淡出，停止目标不超过 100ms。
- 交互使用一个通道、播放中同级请求丢弃，无积压；闲聊从任意语音结束或资格恢复起随机等待 180000～300000ms，取消旧每小时 3 次限制及旧的额外冷却。
- 热缓存最多 6 段、PCM 总量最多 24 MiB；合法超预算长句用同一通道流式播放。
- 用户要求的现有成果已提交为 `f58c58d`；语音实现继续当前目录，不重置、不顺带重构。新工作单独记录文件及验证结果。

## Review Focus

1. 快速 A→B→A、语种连选及迟到播放回执：Task 4 / 5 必须证明旧 epoch、requestId、voiceSetKey 不再提交或发声。
2. 音频失败与可选下载失败：Task 3 / 5 必须证明角色仍处于可驻留 ACTIVE，模型不回滚。
3. 基础↔精英二只是立绘变化：Task 5 必须证明正在播放的声音保留，AudioHost 不重建。
4. 管理窗口关闭／最小化而桌宠仍在：Task 5 / 6 证明停止试听、解除抑制且重新安排闲聊，桌宠语音资格仍有效。
5. 系统时钟跳变、挂起与解锁：Task 4 / 5 假时钟及真实电源事件验证无补播且恢复后重新等待 3～5 分钟。

## 接管基线与执行约束

- 2026-11-09：`npm.cmd test -- --reporter=dot` 为 75 files / 533 tests PASS；`npm.cmd run check` PASS。
- 测试首次在 sandbox 内因 esbuild 读取父目录权限失败；同命令经批准在 sandbox 外成功。不得把该首次失败记作产品回归。
- 工作目录 `C:/Users/67554/Documents/ChatGPT/Arknights-SpinePet-Lab`，分支 `codex/product-p1.3b`。用户要求先提交现有成果，再继续实现；已保存基线，在原目录继续。
- 本计划不代表功能已实现或实机验收已通过。新代码先 RED 再 GREEN，任务结束记录证据；所有任务完成才交付功能。

### Task 1: 建立真实来源契约与规范化清单

**Files:** Create `src/main/voice/voice-types.ts`, `src/main/voice/voice-source.ts`, `tests/voice-source.test.ts`, `tests/fixtures/voice/`，以及 `docs/product/VOICE_SOURCE_CONTRACT.md`。

**Interfaces:**
- `VoiceCatalog` 记录准确 characterId、来源 URL、语音集及显式 skinId 关联、实际音频 locale、条目类别／条件、原文和翻译。
- 增加 `src/main/voice/voice-policy.ts` 与 `tests/voice-policy.test.ts`，使用确认后的类别白名单生成保留引用和自动触发资格；Task 3 安装引用与 Task 6 列表／试听共同查询它。特殊日期类别即使条件为空，也不能进入自动池；晋升后交谈与晋升提示分开处理。
- `VoiceClip` 包含稳定 clipId、category、title、condition、texts、经来源规则求值的 mediaUrl；不从连续编号生成不存在的条目。
- `parseVoicePage(html: string, characterId: string, sourcePage: string): VoiceCatalog`；未知规则返回有诊断的 unsupported 结果。
- `resolveVoiceSelection(catalog: VoiceCatalog, skinId: string, preferredLocale: string): VoiceSelection`；输出实际集、语种、回退理由与条目引用。

- [ ] Step 1: 用受限来源抓取夕、缪尔赛思、阿米娅和医疗异格、实际部分语种样本；记录抓取时间、URL、摘要及播放器规则依据。fixture 只保留解析需要的元数据，避免提交整段台词或音频素材。
- [ ] Step 2: 写 RED 用例：实体解码、非连续编号、繁体文本不构成配音、直接链接、逐条覆盖、解锁条件、恶意链接、异格身份隔离、同名时装不模糊关联。
- [ ] Step 3: `npm.cmd test -- tests/voice-source.test.ts`，预期因模块未实现失败；实现上述接口后同命令 PASS。
- [ ] Step 4: 原始样本必须能解释实际播放 URL。若来源没有可靠 skin 标识关联，遵守默认语音降级；任何新增产品取舍先询问用户。

### Task 2: 独立偏好及语种提交事务

**Files:** Create `src/main/voice/voice-settings.ts`, `src/main/voice/voice-selection.ts`, `tests/voice-settings.test.ts`, `tests/voice-selection.test.ts`。复用 `src/main/manifest-store.ts`，不修改旧 settings 格式。

**Interfaces:**
- `VoiceSettingsStore.load()` / `save(settings)` / `flush()` 操作独立 `voice-settings.json`；schemaVersion、enabled、volume、autoChatEnabled、defaultLocale、characterOverrides。
- `VoiceSelectionController.request(characterId: string, locale: string): Promise<void>`、`cancel(characterId: string): void`；明确分离 pending、偏好与实际生效值。
- 媒体可用阈值从 Task 3 的已验证引用查询得出；不能仅以文件存在认定可播放。

- [ ] Step 1: 写 RED 测试：默认 35%、范围和 schema 校验、并发串行写入、保存失败保留旧值、无 override 继承、快速连选最后意图生效。
- [ ] Step 2: 写 RED 测试：一条 READY 即 PARTIAL 提交；零条可播放则不提交；失败／取消保留旧偏好；默认改变只处理当前继承角色；明确 override 不变。
- [ ] Step 3: 运行两个新测试文件观察 RED，复用既有原子提交实现，再运行至 PASS；类型检查 PASS。

### Task 3: 受限资源安装与原子缓存

**Files:** Create `src/main/voice/voice-assets.ts`, `src/main/voice/voice-installer.ts`, `tests/voice-assets.test.ts`, `tests/voice-installer.test.ts`。如需通用限流扩展，仅小改 `src/main/fetcher.ts` 并补 `tests/fetcher.test.ts`。

**Interfaces:**
- `VoiceAssetStore` 用 `characterId + voiceSetId + locale + clipId` 索引引用，用 SHA-256 索引内容；清单与模型 generation 独立。
- `install(selection: VoiceSelection, signal: AbortSignal, report: (snapshot: VoiceInstallSnapshot) => void): Promise<VoiceInstallSnapshot>`；状态遵循 NOT_INSTALLED / QUEUED / DOWNLOADING / VERIFYING / READY / PARTIAL / FAILED / CANCELLED / UNSUPPORTED。
- 注入 `verifyMedia(path: string, signal: AbortSignal): Promise<{duration: number}>`，使用 Task 4 的真实 Chromium 解码，避免文件头测试冒充解码测试。
- `getVerifiedResource(resourceId: string)` 只返回已提交且完整性匹配的受信任媒体，渲染端不接收任意磁盘路径。

- [ ] Step 1: 写 RED 测试覆盖断网、超时、404、HTML 冒充音频、损坏、声明与实际超限、磁盘不足、取消与重试；断网仅重试 2 次且 404 不重试。
- [ ] Step 2: 写 RED 测试覆盖原子提交失败旧包不变、去重、重启保留提交文件并清理自有暂存、取消任务不撤销已安装角色、READY 与 PARTIAL 区分。
- [ ] Step 3: 运行新测试观察 RED；实现有界读取、暂存／验证／提交和缺失文件补包；运行新测试与现有 fetcher／manifest-store 测试至 PASS。

### Task 4: 单一 AudioHost、播放仲裁与闲聊调度

**Files:** Create `src/main/voice/audio-host.ts`, `src/main/voice/voice-coordinator.ts`, `src/main/voice/voice-scheduler.ts`, `src/renderer/audio.html`, `src/renderer/audio-renderer.ts`, `src/renderer/public/audio-preload.cjs`, `tests/audio-host.test.ts`, `tests/voice-coordinator.test.ts`, `tests/voice-scheduler.test.ts`；Modify `vite.config.ts` 增加 audio 入口。

**Interfaces:**
- `AudioHost.play(request: VoicePlaybackRequest)`, `stop()`, `verifyMedia(...)`, `dispose()`；请求与回执携带 epoch、requestId、voiceSetKey。
- `VoiceCoordinator` 提供 `setContext(...)`、`setEnvironment(...)`、`preview(clipId: string)`、`interact()`、`stop()`、`dispose()` 与只读快照订阅；注入 clock、RNG、host 和资源查询。
- `VoiceScheduler` 只计算到期与候选，不接触窗口、Spine 或网络。使用单调时间记录间隔，挂起显式使机会失效。

- [ ] Step 1: 写 RED 测试：试听替换／重复停止、点击打断闲聊而不打断试听、同级交互丢弃、不积压／不叠音、失败释放通道、音量 0／disabled 禁止试听。
- [x] Step 2: RED→GREEN 假时钟测试：3～5 分钟边界，从任意上一句结束计时、超过每小时 3 次仍可触发；资格丢失／挂起／时钟倒退后重新等待；0／1／2／5 条候选及最近三条规避。实现 `VoiceChatScheduler` 与 `VoiceShuffleBag`，10 项测试 PASS。
- [ ] Step 3: 写 RED 测试：切换／取消／迟到回执、host 崩溃最多重建一次、退出释放全部通道、锁屏与挂起停止全部、DND 仅允许新的显式试听。
- [ ] Step 4: 实现唯一隐藏窗口、窄 preload、本地受限媒体传输、关闭 Node／启用隔离、明确自动播放策略；禁外部导航。Web Audio 增益淡出不叠音，6 段／24 MiB LRU，超预算使用单一 HTMLAudioElement 流式路径。
- [ ] Step 5: 新测试及 `npm.cmd run check` PASS；真实 Electron 验证解码、后台播放、默认设备变化与退出，不把 mock 当听测。

### Task 5: App、桌宠事务与角色安装接入

**Files:** Modify `src/main/product/product-entry.ts`, `src/main/product/character-install-coordinator.ts`, `src/main/product/desktop-session-coordinator.ts`, `src/main/product/management-window.ts`, `src/main/main.ts`, `src/renderer/desktop-renderer.ts`, `src/renderer/public/desktop-preload.cjs`；Create `src/main/voice/voice-runtime.ts`, `tests/voice-runtime.test.ts`，扩充对应现有测试。

**Interfaces:**
- App 持有一个 VoiceRuntime，启动加载独立偏好、退出停止 host／安装任务并 flush。
- 桌宠窄 IPC 仅发出已被 Click Policy 接受的事件与 behavior／drag／menu 环境快照；在 Main 验证当前 BrowserWindow sender 和 session token。pointerdown 和拖动不发声。
- 安装器以父 jobId／AbortSignal 关联语音子任务；默认集身份确认后准备，专属集仅模型已安装或提交成功后加入。模型提交不 await 语音；组合任务等待语音队列结清。

- [ ] Step 1: 写 RED 集成测试：语音失败不影响 ACTIVE；父取消只取消本任务语音，已提交模型不撤销；已安装项也补包；模型失败不新增该时装语音。
- [ ] Step 2: 写 RED 集成测试：真实模型切换先冻结／停止，再随成功提交统一 context；回滚恢复资格不续播；基础↔精英二仅立绘改变，不递增 epoch、不停止当前声音。
- [ ] Step 3: 写 RED 测试：管理窗口关闭／最小化清除试听抑制；DND、隐藏、SLEEP、lock-screen、suspend 的停止规则，resume 无补播。
- [ ] Step 4: 实现 App 生命周期订阅与现有事务适配，所有异步操作有失效保护；现有 coordinator、安装、点击／拖动测试与新集成测试 PASS。

### Task 6: 语音页、SYSTEM、托盘与右键菜单

**Files:** Create `src/main/voice/voice-ipc.ts`, `src/renderer/management-voice.ts`, `tests/voice-ipc.test.ts`, `tests/management-voice.test.ts`；Modify `src/main/product/product-entry.ts`, `src/main/product/product-tray.ts`, `src/main/product/product-desktop-menu.ts`, `src/renderer/public/management-preload.cjs`, `src/renderer/management-renderer.ts`, `src/renderer/management-style.css` 和对应菜单测试。

**Interfaces:**
- 独立 voice IPC：get-snapshot、set-preferences、request-locale、download／cancel／retry、preview(clipId)、stop、set-preview-page(active)。Main 校验 sender、类型、字段范围及可访问角色。
- `management-voice.ts` 负责 VOICE 页 HTML 与意图绑定，沿用已有自定义 select，不让 renderer 接收远程 URL 或路径。
- 菜单使用同一 enabled 偏好实现“语音静音”；“停止当前语音”只在播放时可用。

- [ ] Step 1: 写 RED 测试：未授权 sender、任意路径／URL payload、过时角色、无效音量和未知命令拒绝；保存失败 UI 不显示成功。
- [ ] Step 2: 详情底部 VOICE 与 CHANGE OPERATOR 同行；保留左立绘；语音页只显示实际语种、专属／回退说明、可滚动列表和局部下载反馈，台词点击展开。
- [ ] Step 3: SYSTEM 增加总开关、始终可见的键盘音量、自动闲聊、默认语种；静音试听给明确启用／调音提示，不暗改设置。
- [ ] Step 4: 绑定进入／离开语音页及最小化／关闭生命周期；托盘和右键菜单同步更新；下载阶段各自展示结果，不恢复底部常驻状态栏。
- [ ] Step 5: 新测试、菜单回归、类型检查 PASS；截图检查中文／长英文名、列表空态／失败／下载中；键盘完成播放、停止、展开和返回。

### Task 7: Windows 验收、性能证据与交付记录

**Files:** Create `scripts/verify-voice.mjs`, `tests/acceptance/voice.test.ts`, `docs/product/VOICE_ACCEPTANCE.md`；Modify `README.md`, `PRODUCT.md` 仅更新实际交付能力与验证结果。

- [ ] Step 1: 真实来源与音频验证矩阵覆盖夕、缪尔赛思及新枝、阿米娅／异格、部分语种实际角色、长句／缺失条目；媒体只入忽略的本地缓存，故障只注入 fixture。
- [ ] Step 2: `npm.cmd test`、`npm.cmd run check`、`npm.cmd run build`、`npm.cmd run test:acceptance` PASS；声音故障场景同时断言模型正常运行。
- [ ] Step 3: Windows 实测管理页关闭／最小化、真实 Tray 静音、全屏 DND、锁屏、挂起／恢复、设备切换、App 退出无残留声音。
- [ ] Step 4: 至少 100 次角色／时装切换及重复开关语音页，记录播放器最大数量 1、热缓存内存稳定性；统计本地预热点击 P95 起声、停止延迟、接入前后同模型切换 P50/P95 和事件循环延迟。起声目标 ≤200ms、停止目标 ≤100ms、切换 P95 增幅目标 ≤10%。
- [ ] Step 5: 自查整份设计覆盖，记录未达成项，不能将目标当测量结论；需要真实听测的结果与自动测试证据分开报告。保留用户既存修改，不擅自合并、发布或提交整个目录。

## Plan self-review

来源与身份／外观规则由 Task 1 覆盖；偏好与部分提交由 Task 2 覆盖；可选资源生命周期由 Task 3 / 5 覆盖；单通道、预算、调度和环境事件由 Task 4 / 5 覆盖；UI／IPC／菜单由 Task 6 覆盖；性能和 Windows 验收由 Task 7 覆盖。以上任务按接口顺序执行，来源样本无法支持的语义不得通过猜测补齐。
