# 技术债与代码健康审计

审计日期：2026-10-04  
审计范围：`README.md`、`STATUS.md`、`DECISIONS.md`、完整 Git 历史、`src/`、`tests/`、`package.json`、TypeScript/Vite/Vitest 构建配置，以及当前本地依赖树。  
基线提交：`70e8b53 feat: add desktop pet dragging and position memory`

## 结论

当前架构对**已经冻结并完成真实验收的单窗口、单角色实例、单模型会话**是健康且稳定的，可以继续维护；没有发现必须立即修改的 P0 缺陷，因而本轮没有改动任何 production code。

但在进入下一轮会显著扩大状态空间的功能之前，建议先处理下列 P1。特别是角色/皮肤运行时切换、多实例窗口、多显示器或更复杂的输入交互，会直接碰到当前的进程级单例、跨进程双重状态、隐式异步事务和测试代码共址问题。结论不是“需要重写”，而是：**可以安全进入一次小范围的债务收敛阶段；不建议在不收敛 P1 的情况下继续叠加高交叉度功能。**

### 审计摘要

| 等级 | 数量 | 判断 |
| --- | ---: | --- |
| P0 | 0 | 当前没有必须立即修复、会破坏已验收稳定性的明确缺陷 |
| P1 | 8 | 下一功能阶段前应以保行为的小步抽取、协议收敛和补测处理 |
| P2 | 6 | 可记录并随相关文件改动时顺手清理，不应为此单独重构 |

### 已确认的健康部分

- `scale-model.ts` 是 `PRODUCTION_SCALE`、支持的 `userScale` 档位和 `effectiveScale` 公式的唯一常量/计算来源；没有发现另一套相互冲突的比例公式。
- `fsm.ts` 的纯状态转移与自动事件选择有独立单元测试；Interact、Special 使用 Spine completion。Sit 直接循环原始动画，由 Scheduler deadline 决定退出，不使用 animation completion。
- Render Bounds、Normal/Special Window Bounds、Interaction Bounds 在概念和主要实现上已经分离；Special 明确复用 Relax 的交互区域。
- main process 的 movement timer 和已安装的 IPC listener/handler 都有对应的窗口关闭清理；当前单窗口生命周期下没有发现确定的重复注册泄漏。
- 位置文件采用临时文件加 rename 的原子替换；损坏、缺失或非有限坐标会安全回退。
- 依赖版本由 lockfile 固定；`npm audit --omit=dev` 报告 0 个已知 production vulnerability。
- 完整 `npm run verify` 通过：15 个测试文件、69 个单元测试、严格类型检查、生产构建、默认模型 Debug/Desktop smoke、Special 模型 Desktop smoke 均成功。

## P0 — 必须立即修复

无。

本次没有发现满足以下条件的项目：已经可以稳定复现、会造成数据损坏/安全问题/核心功能失效，且必须在继续使用当前版本前修复。审计中发现的竞态和生命周期缺口均需要特定异常路径或未来扩展条件，目前归为 P1。

## P1 — 建议在下一功能阶段前清理

### P1-1：`main.ts` 同时承担应用入口、桌面运行时编排和端到端测试驱动

- **问题位置**：`src/main/main.ts:50-225`、`src/main/main.ts:230-435`、`src/main/main.ts:460-860`、`src/main/main.ts:862-1421`。文件约 1,400 行，既负责 CLI/资源协议/窗口创建，又安装 mouse passthrough、Special window、scale、menu、movement、drag，并内置约 450 行 verify 断言和截图逻辑。
- **实际风险**：下一项跨功能改动通常需要同时修改窗口 controller、IPC handler、verify DTO 和大段顺序式 smoke 代码；清理顺序、错误路径或验证假设很容易相互影响。当前 Git 历史也显示每轮功能都继续向同一入口叠加代码。
- **为什么是技术债而不是单纯代码风格**：调用方必须了解多个 controller 的安装顺序和回调关系，复杂度没有被一个小接口隐藏；删除 `main.ts` 中任一段会把协议知识散回其余段落，说明尚未形成有深度的桌面会话模块。
- **是否已经被测试覆盖**：最终行为被 Electron smoke 广泛覆盖；但 controller 的组合、部分安装失败后的清理、窗口关闭与 IPC 异常路径没有独立覆盖。
- **推荐处理方式**：保持现有 controller 和算法不变，先抽出一个 `DesktopSession`（或同等语义）模块，拥有窗口相关 controller 的安装/释放顺序；再把 verify orchestration 移到测试专用入口。以现有 smoke 作为接口级回归，不重写稳定算法。
- **修改风险**：中。窗口生命周期和 IPC 注册顺序敏感，应逐段搬移，每一步都运行完整 verify；不适合一次性重写。

### P1-2：`desktop-renderer.ts` 同时承担渲染、行为副作用、输入手势、跨进程事务和测试接口

- **问题位置**：`src/renderer/desktop-renderer.ts:313-915` 与 `src/renderer/desktop-renderer.ts:917-1287`。文件约 1,400 行；`boot()` 内维护 scale、FSM、timer、Special、drag、bounds、Pixi 生命周期，并暴露大型 `window.spineDesktop` 测试接口。
- **实际风险**：状态变量之间存在需要人工维持的排序约束，例如 state、stateTimer、lastActivityAt、scaleAnimation、specialStartPromise、activeSpecialCycle、dragPreparation 和 dragInProgress。新增行为或输入模式时，遗漏其中一个更新就可能只在特定时序下失效。
- **为什么是技术债而不是单纯代码风格**：这是接口深度不足的问题，而非文件太长本身。行为模块 `fsm.ts` 只封装纯转移，实际副作用协议仍由一个闭包中的大量共享可变状态承担，调用者需要知道隐藏的先后关系。
- **是否已经被测试覆盖**：正常路径覆盖很强，包括 FSM、缩放、拖拽、Special 十次扩窗复位和真实 WebGL；异常 IPC、异步失败、快速交错输入和页面 teardown 未覆盖。
- **推荐处理方式**：不改变 FSM 或动画语义，先把 `boot()` 内逻辑按现有 seam 抽成少量有状态模块：behavior runtime、scale transaction、Special transaction、pointer/drag session。对外只保留命令与状态快照，不把内部 Promise 和计时细节暴露给调用者。
- **修改风险**：中高。该文件承载最多已验收细节，必须用“抽取不改行为”的方式分批完成；禁止顺便重新设计动画或坐标模型。

### P1-3：比例公式单一，但 `userScale` 的运行时所有权分散在 main 与 renderer

- **问题位置**：`src/main/scale-model.ts:1-61`、`src/main/main.ts:616-665`、`src/renderer/desktop-renderer.ts:382-393`、`src/renderer/desktop-renderer.ts:679-806`。
- **实际风险**：main 保存菜单/移动使用的 `userScale`；renderer 同时保存 committed `userScale`、视觉插值 `displayUserScale` 和 `scaleTarget`。两端依靠 IPC 调用顺序、Special 双重拒绝和 renderer 侧手工 rollback 保持一致。未来加入持久化、切换模型或新的缩放入口时，可能出现菜单选中值、移动速度和渲染倍率短暂或永久分叉。
- **为什么是技术债而不是单纯代码风格**：虽然数学定义没有重复来源，但业务状态存在两个 owner，且正确性依赖没有显式类型表达的事务顺序，这是隐式耦合。
- **是否已经被测试覆盖**：三档比例、平滑插值、固定窗口、anchor、Sit correction、Move speed 和 Special 拒绝都被覆盖；IPC 失败、并发选择和 renderer reload 后重同步没有覆盖。
- **推荐处理方式**：明确一个 committed scale owner。建议 main 拥有用户选择，renderer 只拥有视觉过渡值；用一个 typed request/result 描述提交版本和当前目标。保留 `calculateEffectiveScale()` 及现有数值，不改视觉行为。
- **修改风险**：中。容易引入肉眼可见闪帧或移动速度偏差，需要保留现有 scale smoke 作为验收门槛。

### P1-4：窗口、交互和 ground 几何概念清楚，但事务与辅助计算仍散落重复

- **问题位置**：`src/main/desktop-window.ts`、`src/main/desktop-drag.ts`、`src/main/main.ts:535-657`、`src/main/main.ts:692-837`、`src/main/main.ts:873-935`、`src/renderer/desktop-renderer.ts:415-467`、`src/renderer/desktop-renderer.ts:513-614`、`src/renderer/desktop-renderer.ts:1422-1443`。
- **实际风险**：主显示器 2px inset 在 movement、drag、启动恢复和 smoke 中重复构造；desktop anchor 在 main 与 renderer 用不同表达式重算；Special 扩窗需要两端各自更新 content bounds、viewport offset、Pixi surface 和 interaction bounds。任一新窗口功能都可能只更新其中一条路径。
- **为什么是技术债而不是单纯代码风格**：同一不变量由多个模块共同维护，修改点不是局部的；这会直接导致历史上已经发生过的 DPI/窗口尺寸漂移类回归。
- **是否已经被测试覆盖**：当前 600×650、150% DPI、三档 scale、拖拽/Move clamp、Special 十次复位覆盖很强；不同 workArea 原点、运行中 display 变化、事务中途失败未覆盖。
- **推荐处理方式**：保留 Render/Window/Interaction 三类 bounds，不合并概念。集中抽取 `placementArea` 和 desktop anchor 计算；把 Special 的 main/renderer 往返定义成单一窗口事务接口，明确 begin/commit/rollback 快照。
- **修改风险**：中高。几何代码高度敏感，但可以先去除重复计算并增加属性测试，不需要重写坐标系统。

### P1-5：FSM 是纯函数，但行为副作用仍可绕过状态转移，异步 completion 缺少会话令牌

- **问题位置**：`src/main/fsm.ts:77-122`、`src/renderer/desktop-renderer.ts:518-677`、`src/renderer/desktop-renderer.ts:816-889`、`src/renderer/desktop-renderer.ts:932-1155`。
- **实际风险**：`enterState()` 可被 drag recovery 和 verify 代码直接调用，绕过 `transitionPetState()`；animation listener 与异步 Special promise 通过闭包读取当前状态，没有 transition revision/cancellation token。当前保护规则足以覆盖正常流程，但新增可抢断行为后，旧 completion 或失败后的 Promise 可能对新状态执行副作用。
- **为什么是技术债而不是单纯代码风格**：状态图只描述“允许去哪”，没有拥有“进入/退出时必须完成或撤销什么”；真正的接口包含未显式建模的 timer、window movement、track listener 和 async window transaction。
- **是否已经被测试覆盖**：纯转移优先级、循环 Sit 的 Scheduler deadline、Interact/Special completion 和不可抢断规则已覆盖；过期 completion、事务取消、异常重试和 direct-enter 合法性未覆盖。
- **推荐处理方式**：保留现有状态和转移表，给每次 transition 分配 revision；completion/异步事务提交前校验 revision。将所有生产状态变化收口到 dispatch，测试用例通过显式 test driver 触发，不直接调用 `enterState()`。
- **修改风险**：中。若处理不慎会改变已验收的混合和 completion 时机，应先补过期 callback 的定向测试。

### P1-6：拖拽的离窗与异常清理路径不完整

- **问题位置**：`src/renderer/desktop-renderer.ts:816-900`，尤其 `mousedown` 清除自动 timer、`mouseleave` 只清 pointer，以及 `gestureCompletion` 出错后不保证重置 `dragPreparation`/`dragStart`。
- **实际风险**：在按下后尚未越过阈值时离开窗口、IPC prepare/start/end 失败，或系统丢失 mouseup 时，gesture 可能保持 active，自动行为 timer 已清除，main 仍保留 prepared drag；桌宠可能停止自动行为或后续手势复用陈旧状态。
- **为什么是技术债而不是单纯代码风格**：这是资源/状态生命周期没有成对结束的真实失效路径，而非偏好的事件写法。
- **是否已经被测试覆盖**：click/drag threshold、三档 scale、150% DPI、Special 禁拖拽和正常 end 已覆盖；`mouseleave`、`blur`、lost mouseup、IPC reject 和 cancel 的 finally 语义未覆盖。
- **推荐处理方式**：先增加手势取消测试，再提供单一 `cancelGesture(reason)`，在 `mouseleave`/`blur`/页面隐藏和所有 catch/finally 路径中同时清 renderer gesture、main preparation、mouse capture，并恢复自动调度。
- **修改风险**：低到中。范围可控，但需要确认 Windows 下拖到屏幕边缘时不会把合法 drag 误取消。

### P1-7：Electron 协议和资源路由仍是进程级单窗口/单模型设计

- **问题位置**：`src/main/main.ts:51-53`、`src/main/main.ts:121-157`、`src/main/main.ts:460-849`、`src/renderer/public/desktop-preload.cjs`、`src/renderer/desktop-renderer.ts:144-163`。
- **实际风险**：`activeAssetRoot` 是全局可变值；所有桌面窗口共用固定 IPC channel；`ipcMain.handle()` 和 `removeHandler()` 是进程级操作。若未来同时打开两个模型、debug 与 desktop 并存，或窗口重建重叠，后创建窗口会改写资源根，handler 注册会冲突，旧窗口 dispose 还可能移除新窗口 handler。
- **为什么是技术债而不是单纯代码风格**：正确性依赖“进程内永远只有一个相关窗口和一个 active model”的隐含前置条件；该条件没有被模块接口或运行时 guard 表达。
- **是否已经被测试覆盖**：当前 CLI 每进程单窗口路径充分覆盖；多窗口、窗口重建重叠、不同模型同时加载完全未覆盖。
- **推荐处理方式**：如果下一阶段仍保证单实例，先把该不变量显式检查并记录；在真正需要多实例前，将资源 URL 加入 session/model token，并改为一次注册的 IPC dispatcher，按 `event.sender` 查找 session，而不是每窗口注册/全局移除 handler。
- **修改风险**：中。当前行为可保持不变；不要在尚无多实例需求时引入通用消息总线。

### P1-8：角色包、位置键和 smoke 基线尚未真正覆盖通用多角色契约

- **问题位置**：`src/main/model-descriptor.ts:13-45`、`src/main/local-package.ts:6-20`、`src/main/desktop-position-store.ts:12-14`、`tests/runtime-validator.test.ts`、`package.json:14-17`、`src/main/main.ts:970-1418`。
- **实际风险**：本地目录和位置 key 使用 character/skin/model 显示名，`safePathSegment()` 是有碰撞可能的替换；manifest 已有 `internalId/skinId/modelId` 却未用于持久化身份。完整 verify 的两个 desktop smoke 都是阿米娅，main smoke 还直接断言 `Relax/Move/Interact/Sit/Sleep/Special` 字面名称，因此不能证明 catalog 的别名与其他角色几何在真实 renderer 中成立。单元测试还依赖 Git 忽略的本地角色资产，干净 checkout 不能独立复现全部 `npm test`。
- **为什么是技术债而不是单纯代码风格**：身份稳定性决定用户位置是否串档/丢失，测试夹具可获得性决定回归门槛是否可复现；二者都会直接影响后续角色/皮肤扩展。
- **是否已经被测试覆盖**：descriptor 使用通用 fixture，位置隔离测试覆盖显示名三元组；真实 runtime/smoke 只覆盖同一角色的默认与 Special 皮肤，未覆盖稳定 ID 迁移、路径碰撞、catalog 别名和无本地资产环境。
- **推荐处理方式**：新增 schema v2 位置 key，优先使用 `internalId + skinId + modelId`，保留一次旧 key 读取迁移；本地包目录至少加入稳定 ID 或无歧义编码。把依赖真实资产的测试明确分成 local acceptance suite，普通单元测试使用可提交的最小合法 fixture 或在缺资产时给出显式 skip/准备说明。再选择至少一个非阿米娅模型进入可重复 smoke 基线，但不要开发角色切换 UI。
- **修改风险**：中。需兼容已有用户位置和缓存目录，不能直接更名或删除旧数据。

## P2 — 可以记录但暂不修改

### P2-1：debug 与 desktop renderer 重复实现 atlas 加载、纹理规范化和 bounds 采样

- **问题位置**：`src/renderer/debug-renderer.ts:296-407`、`src/renderer/desktop-renderer.ts:1289-1420`，另有 `src/main/atlas.ts` 的较小解析器。
- **实际风险**：atlas 格式兼容修复或 ImageBitmap 生命周期修复需要同步多处；两个 renderer 可能对同一资源得出不同结果。
- **为什么是技术债而不是单纯代码风格**：这是有历史兼容语义的复制实现，发生差异会影响真实渲染，而不仅是代码外观。
- **是否已经被测试覆盖**：两个真实 renderer smoke 和 atlas page 单测会发现部分差异；解析边界条件与资源释放未系统覆盖。
- **推荐处理方式**：下次修改 atlas/runtime loader 时抽取 renderer-safe 共享模块；保持 debug 和 desktop 的不同 bounds 策略为显式参数。
- **修改风险**：中。当前实现稳定，不值得单独为去重而触碰。

### P2-2：renderer 监听器、ResizeObserver 和 preload subscription 没有显式 teardown

- **问题位置**：`src/renderer/desktop-renderer.ts:306-311`、`src/renderer/desktop-renderer.ts:468`、`src/renderer/desktop-renderer.ts:892-915`；preload 已返回 unsubscribe，但调用方没有保存。
- **实际风险**：当前每窗口只 boot 一次且关闭即销毁 renderer，不会持续泄漏；若将来支持同页 reload/hot switch，可能重复订阅、重复 dispatch 或保留 Pixi/observer 资源。
- **为什么是技术债而不是单纯代码风格**：生命周期契约只靠“页面只初始化一次”的隐含假设。
- **是否已经被测试覆盖**：窗口关闭时 main 侧清理被实际 smoke 间接覆盖；renderer reload/二次 boot 未覆盖。
- **推荐处理方式**：仅在引入 renderer reload 或模型热切换前，增加统一 dispose，保存 unsubscribe、disconnect observer、清 timer、移除 DOM listener 并 destroy Pixi app。
- **修改风险**：低到中。

### P2-3：旧的通用 renderer 入口仍参与生产构建，但当前 main process 不加载它

- **问题位置**：`src/renderer/index.html`、`src/renderer/renderer.ts`、`src/renderer/style.css`、`vite.config.ts:8-13`。
- **实际风险**：增加构建时间、产物噪声和维护者误判；该入口使用与当前 debug/desktop 不同的 file URL 加载与 fit 逻辑。
- **为什么是技术债而不是单纯代码风格**：它是上一实现路径的可执行残留，并且仍生成 bundle，不只是未引用的函数。
- **是否已经被测试覆盖**：没有脚本加载 `index.html`，也没有对应测试。
- **推荐处理方式**：确认没有外部手工入口后，在一次独立清理提交中删除该 input 与三个文件；不要与运行时重构混做。
- **修改风险**：低。

### P2-4：正式包中保留了 acceptance test hook 与 debug timing 入口

- **问题位置**：`src/main/main.ts:1423-1458` 的 `verify-*` 命令、`src/renderer/desktop-renderer.ts:238-290` 与 `917-1239` 的 `window.spineDesktop`、`SPINEPET_DEBUG_TIMING`/`behaviorTiming=debug`。
- **实际风险**：生产 bundle 包含大量只用于验证的可调用逻辑，扩大接口面积和 bundle；误设环境变量会改变行为节奏。
- **为什么是技术债而不是单纯代码风格**：测试接口已成为生产模块接口的一部分，测试与实现不能独立演进。
- **是否已经被测试覆盖**：这些 hook 正是当前 smoke 的驱动，覆盖充分；“正式启动不暴露测试接口”没有覆盖。
- **推荐处理方式**：与 P1-1/P1-2 一起迁移到独立 verify renderer/driver 或构建条件。debug timing 本身有明确 opt-in 且默认安全，可保留但应使用显式 CLI verify 配置，不依赖普通 desktop 环境变量。
- **修改风险**：中。当前 smoke 强依赖这些 hook，不能先删后补。

### P2-5：构建和质量门槛仍有产物与效率噪声

- **问题位置**：`package.json:12-18`、`vite.config.ts`、`tsconfig.base.json`。
- **实际风险**：`verify` 在顶层 build 后又为三个 smoke 各自 build，共构建四次；Vite 持续警告共享 `index` chunk 约 608 kB；没有 lint/no-unused 门槛，旧入口和未使用导出不易被自动发现。
- **为什么是技术债而不是单纯代码风格**：验证耗时和信号噪声会降低运行完整回归的意愿，缺少 unused 检查会让残留继续积累。
- **是否已经被测试覆盖**：构建成功；bundle size、unused code 和 verify 时长没有阈值。
- **推荐处理方式**：以后让 smoke 复用同一次 build；把 bundle warning 记录为桌面本地应用的已接受值或按真实加载边界拆包；增加只报告明确问题的 lint/no-unused 检查。
- **修改风险**：低。不要为了消除体积警告替换已验收的 Pixi/Spine runtime。

### P2-6：错误日志可诊断性不均衡，部分恢复性错误被静默吞掉

- **问题位置**：`src/main/desktop-position-store.ts:16-24,49-57`、`src/renderer/desktop-renderer.ts:304-311,616-618`。
- **实际风险**：损坏的位置文件会静默回退；renderer 异步错误只进入内存 `runtimeErrors`，正常 desktop 会话没有持久日志或用户可见恢复提示。出现偶发问题时难以区分配置损坏、IPC 失败和 WebGL/runtime 错误。
- **为什么是技术债而不是单纯代码风格**：故障信息没有跨越模块接口，生产问题无法可靠定位；某些 async 失败还可能让状态停留在 Special/drag 中。
- **是否已经被测试覆盖**：损坏位置回退和 verify 时 runtimeErrors 为空有覆盖；正常模式下错误上报、恢复和日志上下文未覆盖。
- **推荐处理方式**：定义少量结构化错误类别和上下文；对可恢复的配置损坏记录一次 warning，对事务失败执行 rollback 并输出 state/session 信息。暂不引入完整日志框架。
- **修改风险**：低；事务 rollback 部分应与对应 P1 一起做。

## 专项问题回答

### 职责边界

- main process 与 renderer 的平台职责方向基本正确：BrowserWindow/workArea/persistence 在 main，Spine/Pixi/动画 bounds 在 renderer。
- 真正的问题是两边都承担了跨层事务编排，并通过未集中定义的 IPC 协议共同维护状态。behavior、interaction、scale、window、persistence 已有小模块，但顶层 session 仍然偏浅，复杂度留在入口调用者。

### Scale 来源

- 常量与公式只有一个来源：`scale-model.ts`。
- 运行时状态有多个副本：main `userScale`、renderer `userScale`、`displayUserScale`、`scaleTarget`。这是 P1-3，而不是公式重复。

### Bounds 与 ground anchor

- 四种语义目前没有被错误合并：Render、Normal/Special Window、Interaction、Relax ground/pose correction 各有用途。
- 风险来自相同不变量分散计算和 Special 跨进程事务，而不是当前数值不一致。完整 smoke 已证明当前默认模型和 Special 模型在 150% DPI 下成立。

### 行为状态与交互竞态

- 纯 FSM 没有发现错误优先级；Special 和 Interact 的不可抢断规则明确。
- 隐式耦合集中在 `enterState()` 的副作用和没有 revision 的异步 completion，以及 drag 的异常取消路径。当前正常流程稳定，扩展抢断行为前应处理 P1-5/P1-6。

### IPC、listener、timer 与 callback 生命周期

- main 侧当前注册均有对应 dispose，movement interval 会清除，没有发现当前单窗口路径的确定泄漏。
- renderer 侧依赖“一页只 boot 一次”；当前成立，未来热切换前需增加 teardown。
- process-global `ipcMain.handle/removeHandler` 和 asset root 是更重要的多窗口扩展风险。

### 临时代码与 feature flag

- `SPINEPET_DEBUG_TIMING` 是显式 opt-in，默认不会污染正式计时；本身不是 P0/P1。
- 大型 smoke hook 已混入正式 main/renderer bundle，应随顶层模块收敛迁出，但当前不能直接删除，因为它提供了关键回归保护。

### 角色、皮肤、model key 与位置 schema

- descriptor 已经适合表达 `Character → Skin → Model`，capability 也由真实 animation 推导，这是健康基础。
- 缓存路径和位置持久化仍以显示名为主，没有利用 schema v2 的稳定 ID；进入真正的角色/皮肤切换前应迁移。

### 依赖与项目结构

- `@pixi-spine/all-3.8@4.0.6`、`pixi.js@7.4.3` 与当前 Spine 3.8 资产是经过真实验收的兼容组合，不建议仅为“新版本”升级。
- 当前安装树：Electron 44.5.1、TypeScript 5.9.3、Vite 7.3.6、Vitest 3.2.7；production audit 为 0 vulnerability。
- 最大结构风险不是依赖老旧，而是两个约 1,400 行入口和真实资产测试不可移植。

## 推荐清理顺序

以下顺序强调保行为，不要求大规模重构：

1. 先为 drag cancel/IPC reject、过期 completion、单实例 invariant 和稳定 ID migration 补定向测试。
2. 将 verify driver/DTO 从 production session 中移出，但保留同样的 Electron smoke 断言。
3. 抽取 main 的 `DesktopSession` 生命周期，让 controller 统一安装与释放。
4. 收口 committed userScale、IPC channel/type 和 placement/anchor 计算。
5. 再按现有 seam 抽取 renderer 的 behavior、Special、scale、drag session；每次只移动一个职责并跑完整 verify。
6. 最后处理旧 renderer 入口、重复 atlas loader、verify 重复 build 和 lint/no-unused 等 P2。

## 验证记录

执行命令：

```text
npm.cmd run verify
```

结果：通过。

- Vitest：15 files passed，69 tests passed。
- TypeScript：main 与 renderer strict check 通过。
- Vite production build：通过；存在约 608 kB shared chunk warning，不影响正确性。
- Debug Player smoke：阿米娅默认基建，6 animations / 1,227 frames / 0 runtime errors。
- Desktop smoke：默认基建的透明、DPI、bounds、scale、FSM、drag、mouse passthrough 全部通过。
- Special smoke：寰宇独奏基建 Special 21.567s，10 次动态窗口扩展/恢复无漂移，0 runtime errors。
- `npm audit --omit=dev`：0 vulnerabilities。

第一次在受限沙箱执行 Vitest 时，esbuild 因无权读取配置解析所需的父目录而启动失败；同一条命令在允许的正常执行环境中完整通过。该失败属于审计执行环境限制，不是项目缺陷。

## Debt Convergence v1 Resolution

本轮遵循“抽取，不重写；显式化，不重新设计”，没有发现或修复 P0，没有改变已验收的视觉/交互语义，也没有升级 Spine、PixiJS 或 Electron。

### P1-1 — partially resolved

新增 `DesktopSession` 生命周期壳与显式 single-session guard。BrowserWindow 关闭、controller 逆序 dispose、启动失败回滚、租约释放和 cleanup error 上报不再由 `main.ts` 分散维护。PRTS、movement、drag、Special geometry、scale 算法和大型 verify driver 仍留在原模块；完整拆出 desktop runtime/acceptance driver 风险较高，留待独立阶段。`main.ts` 从基线约 1,407 行增至约 1,493 行，增长来自 typed scale/session 接入与保留 smoke driver，而非新增产品行为。

### P1-2 — partially resolved

为 renderer 增加统一 drag lifecycle/cancel 路径和 transition revision guard，解决本轮直接相关的异常交叉逻辑；没有完整拆分 behavior、scale、Special、pointer/drag session。`desktop-renderer.ts` 从基线约 1,408 行增至约 1,449 行。该文件仍是中高风险入口，后续只应按现有测试 seam 分阶段移动职责。

### P1-3 — resolved

main process 的 `CommittedUserScale` 成为唯一 committed owner；renderer 仅持有视觉 target/display 值。typed request/result、Special reject、IPC failure resync、menu state 和 reload snapshot 均有定向测试。现有 75%/100%/125%、Move speed、Interaction Bounds、Sit correction、Special Window Bounds 和 `productionScale=0.5` 均由完整 smoke 验证未变。

### P1-4 — deferred

本轮未重写或合并 Render / Window / Interaction Bounds 与 ground anchor，也未改变 placementArea/DPI/Special 事务。现有几何 smoke 继续通过；集中抽取 placement/anchor 和进一步统一 Special transaction 仍是后续独立工作。

### P1-5 — resolved

所有实际状态进入推进 transition revision；Move timer、Spine completion 与 Special async transaction 提交前校验捕获的 revision。旧 Interact、旧 Special、drag 后迟到 callback 与正常 completion 均有回归测试，现有 FSM 状态图和优先级未改。完整 renderer 职责拆分仍计入 P1-2，不影响此竞态项关闭。

### P1-6 — resolved

统一 gesture cancellation 已覆盖 threshold 前 mouseleave、drag 中 blur、visibility change/page teardown、lost mouseup，以及 prepare/start/update/end IPC reject。取消会成对清理 renderer/main drag 状态、mouse ownership 和行为暂停；后续 click、drag 与 Relax/Move 调度恢复有测试。合法拖到屏幕边缘仍由真实 Electron smoke 保持。

### P1-7 — resolved for the current single-session product invariant

在写入 `activeAssetRoot` 或注册 process-global IPC 前获取 session 租约；第二个 active desktop session fail fast，dispose 后可重建，旧租约不能释放新 session。没有引入多实例 IPC bus；真正的多窗口/多模型并存仍明确不支持，若产品需求改变必须重新设计 session-scoped asset/IPC routing。

### P1-8 — partially resolved

`ModelIdentity`、position schema v2、v1 display-key 无损迁移、同名不同 internal ID 隔离、损坏数据 fallback、测试分层和塑心非阿米娅真实 desktop smoke 均已完成。现有素材缓存目录继续使用兼容显示名路径，未做会使缓存失效的破坏性重命名；stable-ID package directory migration 明确 deferred。

### 新增技术债

未引入新的 P0/P1。新增的 local acceptance wrapper 复用构建产物中的 `localManifestPath`，没有复制路径编码规则。既有 P2（renderer teardown、旧入口、测试 hook、bundle warning、重复 build、日志系统与依赖版本）均保持原记录状态，本轮未顺带处理。

### 收敛后验证

- 普通 suite：16 files / 105 tests，且不依赖游戏素材。
- Local runtime acceptance：1 file / 2 tests。
- Electron acceptance：阿米娅默认 Debug Player、默认 desktop、寰宇独奏 Special desktop，以及塑心「无我唯识」非阿米娅 desktop 全部通过；两项 Special 均连续 10 次动态窗口往返无漂移，0 runtime errors。
- TypeScript strict check 与 Vite production build 通过；约 608 kB chunk warning 是保留的 P2。
- PRTS 素材继续由 `.gitignore` 排除，没有素材进入 Git。

## Post-audit Stage Freeze Note

后续“通用角色 / 皮肤切换 + DesktopSession rebuild + Special 可拖拽”阶段已完成人工验收并冻结。该阶段没有重新执行技术债审计，也不改变上述债务分级；仅更新一项已过时的交互前提：Special 不再全局阻止 placement drag。当前状态模型明确允许 `Behavior=SPECIAL`、`Placement=DRAGGING`、`Window=SPECIAL_EXPANDED`、`Session=RUNNING` 同时成立，同时继续禁止 Special 期间的角色/皮肤 session 切换。既有统一 cancel、transition revision、stale callback guard、single-session guard 与动态窗口事务仍是该交互成立的安全边界。

