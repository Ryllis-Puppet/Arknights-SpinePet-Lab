# Decisions

## Stage 3（Frozen）：Scale 与 Special 共享 Session 窗口事务

Scale 与 Special 都会依据 committed scale 或 BrowserWindow normal bounds 作出跨进程提交，因此不能各自只在 Renderer 做局部防护。每个 `DesktopSession` 持有一个最小 `DesktopWindowTransactionGuard`，事务种类只有 `scale | special`，并以单调 transaction ID 校验完成者。先开始者拥有提交顺序：Scale 在 Main 接受新档位后一直持有到 Renderer 完成或取消视觉插值并发送 completion；Special 从 expand 开始一直持有到 normal bounds 真实恢复。Scale 活跃时 Special eligibility 为 false 并保持既有待执行语义；Special 已有效开始时后到 Scale 安全拒绝并由 Renderer 回读 committed scale。旧 ID 的 completion 不能释放新事务，Session dispose 统一释放 guard。

Renderer 是视觉事务 owner：用户提交尺寸时必须先同步建立 pending lease，再等待 IPC；pending 与 transition 都阻止 Special。Main 接受后才更新视觉 target，插值结束才通知 Main 释放。每个异步响应必须通过 scale revision、当前页面/Session 与 transaction ID；reject、取消和 stale response 都清理自己的 lease，且失败后以 Main snapshot 重建视觉 target，避免 committed scale 与显示倍率永久分歧。Special 动画只在 expand 成功、behavior revision 仍有效且 Session 未销毁后开始，因此失败的 expand 不会注册不完整 completion。

Main 是 committed scale 与真实窗口形态 owner。Special transaction 在第一次 mutation 前保存 normal content/window bounds；expand 抛错时立即尝试恢复，成功后释放事务，失败则保留 recovery ownership 供 Renderer 的受限恢复。restore 抛错时同样保留 normal bounds 和事务身份，不能宣称窗口已恢复。Renderer 对同一 transaction 最多执行 2 次普通 restore；每次都在调用前后核对 placement revision，Drag 与响应交叉时重新尝试以保护拖拽后的桌面锚点。两次均失败后只允许一次独立 terminal recovery，它必须使用同一 transaction ID 和 Main 保存的可信 normal bounds；只有真实 `setContentBounds` 成功才同时清理 Main owner 与 Renderer transaction。terminal recovery 仍失败则保持 `recovery-required`，先退出 SPECIAL 行为，再只请求一次当前模型 Session rebuild。rebuild 成功或旧模型 presentation 回滚成功后恢复正常；无法重建时显示不可恢复错误并安全退出。任何路径都不无限重试、不静默卡住、不把 expanded 窗口谎报为 idle；dispose 后旧 recovery timer、BrowserWindow 调用与 completion 均失效。

生产 `DesktopSession` 激活顺序固定为：创建窗口与基础 controller → 注册 Renderer 启动阶段必需的 Main IPC → `loadFile` / Renderer boot → 安装依赖 Renderer diagnostics 的 controller → Presence presentation。首次自主 Move 不能早于 `desktop:request-auto-move` handler；handler 生命周期日志使用单调 Session revision 与 BrowserWindow ID。切换事务只有在新角色完成 presentation 后才 commit；激活失败必须重新创建并呈现旧角色后才可报告“已恢复”。若新旧 presentation 都失败，返回显式 `rollback-failed`，向用户报告并安全退出，不能保留无角色空白窗口。single-session invariant 保持不变，失效 Session 的清理不能删除新 Session 资源。

Stage 3 故障注入只存在于 acceptance CLI：`verify-desktop --stage3-fault <mode>`，可选 `scale-delay / expand-before / expand-after / restore-before / restore-after / restore-fail-all`。它驱动真实 Electron IPC 与 BrowserWindow；`*-after` 在真实窗口 mutation 后拒绝，`restore-fail-all` 连续拒绝所有普通 restore 并验证 terminal recovery。该入口禁止用于 `desktop` 产品命令，也不出现在托盘或设置菜单。生产默认 Scheduler、Special Spine 动画/速度、动态 overflow、地面锚点、Drag 延迟恢复、DND pending/grace 与三档缩放体验保持原设计。

上述事务互斥、expand/restore 异常回滚、terminal recovery、受控 Session rebuild 与旧 Session 隔离规则已通过最终 Windows 人工验收。冻结后保持四项边界：未真实恢复窗口时不得报告 idle；旧事务或旧 Session 的 completion/listener/timer 不得影响新 Session；人工 Drag 后的锚点不得被旧 normal bounds 覆盖；无法恢复时必须明确提示并安全退出。Stage 3 冻结不改变生产 Scheduler 的 `legacy` 默认值。

## Fullscreen helper 使用 App 级恢复 owner

Windows fullscreen probe 是 Electron App 级基础设施，不属于某个角色/皮肤 `DesktopSession`。`DesktopFullscreenOwner` 在桌宠 App 生命周期内只创建一个 `WindowsFullscreenDetector`；Session rebuild 只退订旧窗口并订阅新窗口，继续复用同一个 `DisturbanceState`、`DesktopVisibilityState` 与 helper。App exit 明确 stop owner，使 retry timer、generation 和旧 child callback 在窗口/Session 销毁前失效。

detector 生命周期固定为 `STOPPED / RECOVERING / HEALTHY / DEGRADED`。start 或 helper 故障后先进入 RECOVERING；只有通过结构校验的 foreground-window sample 才进入 HEALTHY，且 fullscreen 结果继续使用既有两次连续样本确认。非主动 child `error/exit` 和同步 spawn failure 统一进入 capped exponential backoff：`1s / 2s / 4s / 8s / 15s / 30s`，之后保持 30s。每个 child 有独立 generation、stdout buffer 和 listener 集合；同一故障的 `error + exit` 只能消费一次，旧 generation 的迟到 stdout 不产生状态变化。

故障后 10s recovery grace 内保留最后可信的自动 fullscreen 状态，避免瞬时 hide/show。10s 内仍无有效采样则 DEGRADED，并 fail-open 释放自动控制：只写 `autoFullscreenDnd=false` 与 `fullscreenHidden=false`，绝不写 `manualDnd/manualHidden`。后续有效采样会重置退避，但自动状态仍必须重新通过既有双采样防抖后才提交给 Disturbance/Presence。

受控 Windows 人工故障注入不增加产品菜单。仅在既有 `SPINEPET_DEBUG_TIMING=1` 下输出 `helper pid` 和 Electron `ownerPid`；结束 helper 前必须核对 PID、父 PID、`powershell.exe` 名称及 `-EncodedCommand`，禁止按名称批量结束 PowerShell。

## Electron + PixiJS WebGL + @pixi-spine/runtime-3.8

阿米娅(医疗)的真实 `3.8.99` 二进制已由 `@pixi-spine/runtime-3.8@4.0.6` 成功解析，并在 PixiJS 7.4.3 WebGL 中完整执行 6 个动画、1,227 个渲染帧。该模型实际包含 weighted mesh、deform、clipping、draw-order、IK 和 transform constraint，且没有 two-color tint 或非 normal blend；因此当前基线采用 Electron 普通调试窗口 + PixiJS WebGL + 固定 3.8 runtime，而不自行实现 Spine parser/renderer。

PRTS 本地纹理的物理像素尺寸小于 atlas 的声明坐标尺寸（阿米娅为 `448×448` 对 `672×672`，另外两个已缓存模型也有相同比例特征）。renderer 在构造 `TextureAtlas` 前把每页纹理规范化到 atlas 声明尺寸，否则 Pixi 会正确拒绝越界 region。这是资源坐标适配，不是隐藏、删除或预渲染异常部件。

## 页面元数据驱动，不猜文件名

角色内部 ID 从 PRTS 角色页的 `#spine-root[data-id]` 读取；模型列表和资源前缀从 PRTS 的 `meta.json` 读取；只有 `.skel` / `.atlas` 后缀由 PRTS 当前生产播放器协议定义。纹理文件完全由下载后的 atlas 内容决定。

## 透明桌面窗口与 DPI

桌面模式使用独立的 Electron renderer 和明确的 logical content geometry，不把调试 UI 隐藏后复用为产品窗口。BrowserWindow 采用 `transparent: true`、`frame: false`、透明背景色、不可由用户拖动调整尺寸和最小化的 `alwaysOnTop`；HTML、body、stage 与 canvas 全链路保持透明。

Pixi renderer 使用透明清屏和浏览器默认的 premultiplied-alpha WebGL 合成，实测 context 为 `alpha=true`、`premultipliedAlpha=true`。角色使用绝对 `productionScale = 0.5` 与 Relax ground reference，窗口不随角色、普通尺寸或动画自动 fit；Normal 固定为 `600×650`，只在 Special 期间临时扩展。renderer resolution 跟随 `devicePixelRatio`，由 `autoDensity` 保持 logical geometry 稳定；Windows 150% DPI 已验证为 `600×650` logical 对应 `900×975` backing pixels，`userScale` 不重复乘 DPR。

## 统一 userScale 模型

尺寸只有一个来源：固定 `productionScale=0.5`、进程内用户档位 `userScale`，以及两者乘积 `effectiveScale`。只允许 75%（小）、100%（中）、125%（大）三档；100% 是已验收的原始生产尺寸。角色身高、body/animation bounds、窗口或 Special overflow 都不得反向决定角色 scale，因此不同角色原始相对体型保留。

Normal Window Bounds 固定为最大档所需的 `600×650`，三档共用距 content 底部 24 logical px 的 ground line。普通尺寸切换不改变 content origin、BrowserWindow geometry 或 Pixi logical/backing surface，因此不会积累坐标换算误差，也不会因画布重建产生空白合成帧；DPR 只负责 logical canvas 到 backing pixels 的映射。

Renderer 在原 Spine 实例和当前 animation track 上更新 `effectiveScale`、placement、Sit correction 与 Interaction Bounds，不 reload skeleton、不重建角色、不重置 FSM。Move 的 BrowserWindow 位移使用 `baseMoveSpeed×userScale`，Spine timing 保持资源原速。运行时入口是角色 Interaction Bounds 内的鼠标右键，main process 弹出原生“尺寸”单选子菜单；右键不触发 Interact，左键语义不变。透明区域继续 mouse passthrough，设置不持久化。

目标档位与当前显示倍率分离：显示倍率通过约 200ms 的指数 ease-out 连续追踪最新目标。每个插值帧同步更新 pet transform、Sit ground correction 和 Interaction Bounds，但普通缩放全程不调用 BrowserWindow/Pixi resize。桌面窗口关闭 background throttling，缩放时钟使用稳定的 16ms 调度，避免失焦或被遮挡时过渡被拉长。Special 自动调度等待现有缩放事务完成。

Special 开始时用当前 `effectiveScale` 变换会话内缓存的 local animation bounds，completion 恢复固定 `600×650` Normal Window Bounds。为避免在扩窗/复位 IPC 事务中引入竞态，Special 播放期间拒绝菜单尺寸切换；状态、scale 与窗口不变，Special 完成后立即恢复可用。

## Render / Window / Interaction Bounds

Render Bounds 是当前 Spine 绘制结果，允许被动画和 Special 特效扩大；Normal Window Bounds 是固定 `600×650` Electron content geometry，Special Window Bounds 只在播放期间按真实 Render Bounds 超界量临时扩大；Interaction Bounds 是独立的角色主体命中矩形。三者不互相替代。每个普通行为使用其真实动画的本地联合 bounds，经角色 position、朝向、`effectiveScale` 与 pose placement 变换到 content logical coordinates；Special 明确复用 Relax bounds，避免外围粒子和光效截获鼠标。

Special Render Bounds 由隔离 Spine probe 以 60fps 采样完整非循环时间轴，并在固定 `effectiveScale` 与当前 facing 下变换到 normal viewport。只对实际超界的 left/right/top/bottom（附 2 logical px 抗锯齿余量）取整扩展。main process 记录 normal content/window bounds 后用一次 `setContentBounds` 扩展；renderer 同步把角色 transform 加上 content-origin offset，因此角色桌面 ground/world anchor 不动。completion 使用记录的 normal content bounds 复位，并显式同步 Pixi logical/backing surface。该协议不使用 `setPosition`，也不从 Special bounds 推导角色 scale。

完整时间轴采样不是逐次播放成本：每次模型 renderer 初始化时只运行一次 probe，并把结果保存在该模型会话的只读 `specialLocalBounds`；所有后续 Special 播放复用同一结果。缓存不写入 manifest 或磁盘，模型/renderer 重新加载时从当前真实 skeleton 重算，以免资源更新后继续使用陈旧 bounds。

BrowserWindow 创建后立即进入 `setIgnoreMouseEvents(true, { forward: true })`。renderer 只上报 Interaction Bounds 和由 Windows forward 提供的 content 内鼠标位置；main process 保存对应屏幕坐标并执行命中判定，进入主体时关闭 ignore，离开时立即恢复 ignore+forward。窗口 Move 和姿态 placement 更新会主动重算命中，因此不依赖过期的 client 坐标；同一稳定动画 bounds 只在变化时上报，避免角色边缘反复 IPC 切换。不使用 GPU alpha readback。

## 桌宠状态与可选 Special capability

行为层保持单一有限状态机：`IDLE / MOVE / INTERACT / SIT / SLEEP`，并定义模型可选的 `SPECIAL` capability；动画名只通过独立 catalog 映射。`Special` 属于部分角色皮肤对应模型才具有的原始动画，catalog 只有在当前模型实际包含 `Special` 时才提供该能力并允许调度 `SPECIAL`。

阿米娅(医疗)默认基建模型的六个原始条目为 `Default / Interact / Move / Relax / Sit / Sleep`，没有 `Special`。其中 `Default` duration 为 `0.000s`，是资源的默认姿态条目，不是桌宠行为，也绝不作为 `Special` fallback；因此当前模型的调度器完全禁用 `SPECIAL`，不播放替代动画。

`Sit` 直接循环播放原始 Spine 动画，不再依赖 completion，也不采用末帧保持。每次进入 `SIT` 至少持续 10 秒，合法用户交互仍可中断；达到下限后由所选 Scheduler 的单一休息决策结束为 `IDLE(Relax)` 或 `SLEEP`。legacy 在 10 秒下限到期时决策，且同一段连续 inactivity 只消费一次 Sit opportunity，回到 Relax 后不得因旧 inactivity 立即重入 Sit；新的有效用户活动才重新开放下一次 legacy Sit。v2.1 保留既有 30–60 秒 Sit deadline 与 cooldown。两者都不得仅因尚未满足 Sleep 条件而把 Sit 延长到 Sleep 门槛。production Sleep 只允许在连续无用户交互至少 300 秒后触发，既有概率、cooldown、wake protection 与 disturbance 规则继续有效。循环边界不派发事件、不刷新 inactivity、不重建休息决策。`Sleep` 继续循环；`Interact` 与可选 `Special` 继续使用 Spine completion。Interaction v1.1 的点击规则不变：点击 `Sit` 或 `Sleep` 会重置 inactivity 并直接回到 `IDLE(Relax)`，不会先播放 Interact。

正式计时与人工验收用缩短计时都集中定义在行为配置中；只有显式设置当前进程环境变量 `SPINEPET_DEBUG_TIMING=1` 才启用缩短值，产品默认保持自然计时。

## Character → Skin → Model descriptor

PRTS `meta.json` 只停留在 resolver 边界。resolver 把 meta 实际列出的内容标准化为 Character、Skin、Model descriptor；不会补猜不存在的模型，也不会在发现阶段下载任何 skin 资源。显式选择不存在的 skin/model 会报错，省略 model type 时依次优先 `基建 / build / base`，最后才使用 meta 中第一个真实模型。

Model descriptor 同时记录角色与皮肤身份、模型类型、meta 提供的 asset path、本地包路径、Spine 版本、animation descriptors 和 capabilities。未下载时 runtime 字段为 unknown；按需下载并用 Spine 3.8 runtime 解析后，capability 只由真实 animation 名称推导为 available/unavailable。行为状态机只消费标准 capability/catalog，不依赖 PRTS JSON 或单个角色。

真实 Special 验收样本为阿米娅(医疗)「寰宇独奏」基建模型。它由 live meta 发现，Skeleton 3.8.99 提供 `Default / Interact / Move / Relax / Sit / Sleep / Special`；其中 `Special` 为 21.567s、非循环，completion 返回 IDLE，播放期间继续沿用既有不可抢断规则。

角色生产缩放固定为 Spine 原素材绝对 `productionScale = 0.5`，并预留 `effectiveScale = productionScale × userScale`（当前 `userScale = 1.0`）。禁止窗口占比 fit、bounds/身高归一化及角色特例。Relax bounds 是 ground reference；Sit 使用隔离的 Spine probe 自动读取完整时间轴终点参考 bounds，计算 `groundDelta = sitBottom - relaxBottom`，再在最终 display placement 层应用 `-groundDelta × effectiveScale`。运行中的循环 Sit 和进入/退出 Sit 的 0.15s mix 都使用当前 blended pose bottom 逐帧执行相同 ground 公式；不修改 skeleton，也不把该规则推断到 Sleep 或其他行为。

## 拖拽、logical 坐标与位置持久化

左键输入先进入独立手势状态，以起点到当前位置的欧氏距离和固定 `6 logical px` 阈值区分 click 与 drag。阈值内 mouseup 才派发 `CLICK`；一旦越过阈值，整个手势只产生 drag start/update/end，绝不再派发 Interact。Special 继续使用 Relax Interaction Bounds 武装同一套手势；短点击不会中断 Special，越过阈值后允许移动当前动态扩展窗口。

Special 拖动不能只移动 expanded content origin：main process 每次接收 drag logical delta 时，同时平移事务中保存的 normal content/window bounds。completion 因此会恢复到拖动后的 normal origin，而不是 Special 开始前的旧位置；位置持久化也写入该 normal origin，不写 expanded origin。若 Special completion 与活动拖拽重叠，renderer 等待 gesture end/cancel 完成后再提交 restore，从而避免 restore 与迟到 drag update 竞争。Spine animation track、transition revision、viewport overflow、角色 scale 与 Interaction Bounds 语义均不改变。

拖拽只移动 BrowserWindow 的 logical content origin。main process 在 mousedown 保存初始 cursor screen point、content bounds 与当时的 Interaction Bounds，后续位置始终等于初始 content origin 加 cursor logical delta。边界夹取要求 Interaction Bounds 完整留在主显示器 workArea，而不要求固定 `600×650` 透明容器完整留屏；这样角色能抵达四边，透明留白可安全越界。自动 Move 使用同一水平边界规则，避免拖放后把角色拉回。不使用 renderer DPR、physical pixels 或增量累加，因此 150% DPI 不重复乘倍率，也不会在阈值跨越时跳位。content width/height、Spine transform、`productionScale`、`userScale`、pose correction 与 Interaction Bounds 的 content-local 几何均不改变。

候选拖拽按下时暂停自动 Move；正式拖拽期间 MousePassthroughController 临时保持窗口捕获，即使 cursor 到达 workArea 边缘也能可靠收到 mouseup。结束后立刻恢复 Interaction Bounds 命中驱动的 ignore/forward 状态，进入 Relax 并设置 1.5s idle cooldown，随后才继续普通自动行为。

持久化记录 normal content origin，而不是可能含平台边框差异的 outer window bounds，也不保存 Special 扩窗几何。键由 character/skin/model 三元组组成，配置原子写入 Electron userData 下的 `desktop-positions.json`；启动时等待 renderer 提供 Relax Interaction Bounds，再按当前主显示器 workArea 重新夹取角色可见区域。verify 模式隔离真实用户配置。本阶段明确不做多显示器迁移。

## 手势取消与状态 transition revision

拖拽候选、正式拖拽和 IPC transaction 共享一个 renderer gesture lifecycle；所有异常出口调用同一 cancel 语义，同时结束 main prepared drag、mouse capture 和行为暂停。`mouseleave` 只在候选阶段取消，正式拖拽继续允许 cursor 到达屏幕边缘；blur、页面隐藏/销毁、丢失 mouseup 与 IPC reject 会强制取消。正常 click/drag 语义及 Interaction Bounds clamp 不变。

每次实际行为状态进入都会推进 transition revision。animation completion、Move timer 和 Special async window transaction 在开始时捕获 revision，只允许当前 revision 的 callback 提交副作用。revision 是现有 FSM 的异步有效性令牌，不改变状态图、优先级、mix 或资源 animation timing。

## Stable ModelIdentity 与 Position Store v2

需要持久化的模型身份统一使用 manifest 的 `internalId + skinId + modelId`，类型名为 `ModelIdentity`；schema v1 manifest 缺少 skin/model ID 时，仅在兼容边界生成稳定 fallback。显示名继续用于 UI 和现有本地缓存路径，不再作为新位置记录的主键。

`desktop-positions.json` schema v2 分开保存 stable-ID positions 与保留的 legacy display-name positions。读取顺序为 v2 stable key 优先；若只存在有效 v1 key，则使用旧位置并原子迁移到 v2，同时不删除旧 key。损坏或非有限记录安全回退。现有素材缓存目录不进行破坏性重命名；stable-ID 新目录与旧缓存双路径迁移留到独立资产管线阶段。

## 单 DesktopSession 与 committed scale owner

当前明确支持一个 Electron process 同时最多一个 active desktop pet session。`SingleDesktopSessionGuard` 在加载模型、写入进程级 asset root 和安装固定 IPC handler 前取得租约；重复创建直接失败。`DesktopSession` 只编排窗口 start/stop、controller 安装后的逆序 dispose、失败回滚和 cleanup error 上报，不吸收任何 movement、drag、Special geometry、scale 或 PRTS 算法。

main process 是 committed `userScale` 的唯一 owner；menu checked state、Move speed、Special 拒绝和 renderer 请求均从同一值决策。renderer 只保留 `scaleTarget` 与 `displayUserScale`，main 接受后才改变目标；IPC 失败时重新读取 main snapshot 并回滚视觉目标。固定 `productionScale=0.5` 与 `effectiveScale=productionScale×userScale` 的数学定义仍由既有 scale module 提供。

## 测试分层与真实素材边界

普通 Vitest suite 不读取 Git ignored PRTS 素材，必须能在干净 checkout 中运行。真实 skeleton/runtime 与 Electron/WebGL 验证属于 local acceptance；缺少 manifest 时明确 skip，并输出对应 `fetch` 命令，不把游戏素材加入 Git。完整 verify 同时保留阿米娅默认/Special 基线，并加入塑心「无我唯识」作为非阿米娅 desktop core smoke，不允许为该角色增加专用 production 分支。

## 角色/皮肤切换使用完整 DesktopSession rebuild

模型切换的稳定请求使用 `ModelSwitchRequest(characterId, skinId, modelId)`；角色名、皮肤名和模型类型只用于查找与 UI。用户输入中文角色名后，先由既有 PRTS resolver 得到真实 Character/Skin/Model descriptor，再生成稳定请求。皮肤菜单直接枚举该 descriptor 的真实 skins，每个 skin 第一版只选择 meta 明确的基建/default model。

切换是 prepare/commit 两阶段事务。prepare 在旧 session 继续存活时复用既有 PRTS 下载、逐文件缓存校验、atlas pages、SHA-256、manifest 与 Spine runtime validation；任何失败都恢复旧 renderer 的自动调度。commit 只在新包完整有效后发生：保存旧 identity 的 normal content position，销毁旧 `DesktopSession`，更新 asset root，创建并验证新 session。若新 session boot 失败，立即用保留的旧 validated package 重建。`SingleDesktopSessionGuard` 在销毁和创建之间继续保证最多一个 active desktop pet session，不引入多 session IPC bus，也不在同一个 renderer/Pixi app 中替换 skeleton。

main process 的同一个 `CommittedUserScale` 实例跨 session rebuild 复用；新 renderer 启动时从它同步 75%/100%/125% 当前档位。位置继续严格按 schema v2 `ModelIdentity` 分离并在新 renderer 提供 Interaction Bounds 后 clamp。capabilities、Render/Interaction/Special bounds、Sit correction 和 movement geometry 均由新 skeleton/session 重新计算，旧模型几何不跨 session 复用。

切换开始前 renderer 原子检查 gesture 与行为状态：Drag、Interact、Special 直接拒绝；Relax/Move/Sit/Sleep 清除新的自动行为 timer 并停止窗口 Move。准备失败会恢复调度；成功销毁窗口后，旧 completion、drag callback 和 IPC listener 随 session dispose 失效。此规则刻意不设计动画中断或 pending-switch 系统。

## Behavior、Placement、Window 与 Session 状态正交

行为状态、放置手势、窗口形态与 session 生命周期是四个独立维度，不再用单一“Special 锁定”概念代替。合法组合包括 `Behavior=SPECIAL`、`Placement=DRAGGING`、`Window=SPECIAL_EXPANDED`、`Session=RUNNING`：Special 时间轴继续播放，drag 只改变 placement，expanded window 跟随移动，session 保持运行。

因此 Special 期间的短左键点击不产生 Interact，也不打断或重新触发 Special；超过 `6 logical px` 阈值才进入 drag。drag 先结束时 Special 继续，completion 在新的 normal origin 恢复；Special 先结束时 restore 等待当前 gesture end/cancel。两种顺序都必须持久化新的 normal origin，且不得回弹、重播、漂移或让 stale callback 覆盖新位置。现有 cancel、transition revision、Interaction Bounds 与动态 overflow 规则继续生效。

这种正交性不扩大 session mutation 权限：Special 期间仍拒绝角色/皮肤切换，且切换仍只能通过完整 `DesktopSession` rebuild 完成。正式冻结的阶段边界为“通用角色 / 皮肤切换 + DesktopSession rebuild + Special 可拖拽”；后续功能必须另立阶段，不在本决策中顺带扩展。

## Interaction v1 的 Presentation Resolver

Drag 继续属于 Placement，不新增 Behavior state。renderer 只通过一个纯 `Presentation Resolver` 把当前 Behavior、Placement、平滑 drag velocity、当前 facing/presentation 和模型 animation catalog 解析成 `animation + facing`。`INTERACT / SIT / SLEEP / SPECIAL` 是 committed behavior，resolver 必须返回各自 animation；只有 `IDLE(Relax) / MOVE` 在 `DRAGGING` 时可以选择 Relax 或 Move presentation。

Drag velocity 使用基于真实 `dx / dy / dt` 的 EMA，时间常数 75ms。Move presentation 进入阈值为 70 logical px/s，退出阈值为 35 logical px/s，并要求 `|vx| > |vy| × 1.25`；因此主要纵向移动不走路，按住停止后平滑速度衰减并退出 Move。facing 只有在横向占优且反向速度达到 110 logical px/s 时才切换。renderer 仅在 resolver 选择的 animation name 真正变化时调用 Spine `setAnimation`，所以 facing flip 只更新 transform，不重启 Move timeline。Drag velocity 不参与 Spine timeScale。

越过既有 6 logical px 手势阈值后，main process 立即停止 Auto Move，Manual Drag 成为 BrowserWindow position 的唯一 writer。旧 Auto Move timer/path 被取消且 drag end 不恢复；Relax/Move 统一落到 Relax 并进入 1.5s cooldown。Committed behavior 的 completion 和 timer 与 placement 独立：Interact 可以在 Drag 中完成为 Relax但不会结束手势，Sit 可以按正常 inactivity 进入 Sleep，Sit/Sleep 松手保持当前 Behavior，Special 沿用既有 wait-for-drag restore transaction。

Dragging 时 renderer 不发送 context-menu 请求，并拒绝 userScale 与 model/session switch；原生菜单打开期间由平台菜单捕获输入，因此不会并存新 drag。此阶段不增加 wake/stand/click 特例、动画资源、角色分支、手势或 Scheduler 规则。

Manual Drag 的 renderer→main position update 使用 latest-wins coalescing，而不是为每个 mousemove 创建并发 IPC。任意时刻只允许一个 update invoke 在途；新 screen point 覆盖单个 pending point，当前 invoke 完成后直接提交最新坐标。drag end 丢弃中间 pending point，等待在途 update 后由 end request 按最终 cursor 重算绝对 content bounds。该策略不丢最终位置，也不改变基于初始 cursor/content bounds 的 DPI-safe 几何，只消除 BrowserWindow 更新稍慢时累积历史坐标造成的追赶延迟。

Windows 上的透明桌面窗口在隐藏状态设置 `alwaysOnTop` 后，`show()` 可能未保留可见层级。所有正式 desktop 启动路径因此统一先显示窗口，再立即重新声明 `setAlwaysOnTop(true)`；创建参数仍保留 `alwaysOnTop: true`。隐藏 acceptance 窗口的 `isAlwaysOnTop()` 返回值不能代表实际显示后的层级，不再作为验收条件；启动顺序由纯窗口 seam 回归覆盖，真实启动由桌面可见性检查确认。

Desktop Presence v1 不新增 fullscreen detector。Disturbance Policy 的 `autoFullscreenDnd` 是唯一自动隐藏来源；manual DND 只参与 effective behavior DND，不参与窗口可见性。首次显示必须等待 detector 首个稳定双采样结果，session rebuild 从共享 DisturbanceState 继承当前 fullscreen 状态。正常启动保留 `show() -> setAlwaysOnTop(true)`，fullscreen 恢复固定为 `showInactive() -> setAlwaysOnTop(true)`，并以 revision、session dispose 与 destroyed-window guard 防止 stale restore。hide/show 不调用 close/destroy/setBounds，不触发位置保存或 renderer/Spine 重建。隐藏时 mouse passthrough 强制开启，Chromium background throttling 临时恢复为 allowed；恢复前再关闭 throttling，使既有 Special completion/revision transaction 在可见帧恢复后继续，而不是用固定 timer 伪造 completion 或重播动画。

## Stage Freeze — Desktop Presence v1

Desktop Presence v1 已通过完整自动验证与真实 Windows 人工验收并冻结。冻结规则为：只有主显示器上的真正 fullscreen 能自动隐藏；普通最大化和 manual DND 不隐藏；恢复必须使用 `showInactive()` 且在显示后重新声明 topmost；hide/restore 保留 DesktopSession、renderer、Spine asset、位置、userScale、ModelIdentity、Interaction Bounds 与当前 Special/Drag/Interaction transaction。Presence 不获得 Behavior Scheduler、FSM、PRTS 下载、位置持久化或角色专用逻辑的职责。后续托盘、设置、多显示器、屏幕共享检测、应用名单或 renderer hot swap 均不得混入本阶段。

## Desktop Control v1 的 App/Session 生命周期与可见性所有权

Tray 是 Electron App 级资源，不属于 `DesktopSession`。进程只创建一个 Tray；session rebuild 只替换窗口、renderer 和 session-scoped controller。Tray 菜单不缓存某个窗口引用，而是修改共享的 `DesktopVisibilityState`，因此窗口暂时不存在、已销毁或正在 rebuild 时的操作也不会调用 stale BrowserWindow。

可见性来源只有 `manualHidden` 与 `fullscreenHidden`，最终值严格为二者 OR。Tray 只写 manual source，fullscreen detector 只写 fullscreen source，只有当前 Session 的 `DesktopPresenceController` 订阅合并状态并执行 hide/show。隐藏转移仍执行 mouse suppression 与 background throttling；恢复仍固定为 `showInactive() → setAlwaysOnTop(true)`。manual hidden 不进入 Disturbance Policy，不改变 `manualDnd`、`autoFullscreenDnd`、Scheduler、FSM 或动画时间线；它不持久化，进程重启恢复 false。

安全退出是显式且幂等的 App transaction。第一步标记 exiting 并 stop model-switch transaction，之后不再接受 prepare/activate；第二步 quiesce active 与 pending Session 的 detector、IPC 和 controller，但保留窗口以完成位置状态读取；第三步原子保存 active ModelIdentity 的用户放置 normal origin（Activity Area v1 同时保存 Home Anchor，而非 Auto Move 瞬时位置）；随后 abort pending/active Session、销毁 Tray，最后调用 `app.quit()`。`window-all-closed` 在该 transaction 中不得抢先退出。异步 prepare/activate 若迟到，只能返回 exiting 或清理自己的 pending Session，不能创建第二窗口或恢复旧 UI。

## Desktop Activity Area v1 的范围策略与 Home Anchor 所有权

Activity Area 位于 Disturbance Policy 与 Auto Move Controller 之间，只解释已经获准的 Move 请求。Scheduler v2.1 继续决定是否希望 Move，Disturbance Policy 继续决定当前是否允许；Activity Area 只返回合法方向与水平原点区间，Auto Move Controller 沿既有速度、Facing 和逐帧 BrowserWindow writer 执行。FREE 不改变既有路径；NEARBY 使用 Relax Interaction Bounds 的已缩放 logical width，半径为其两倍，不接收 userScale 参数，避免二次缩放。

Home Anchor 是 Relax 主体 bounds 中心映射到桌面 world 坐标后的点，不是 BrowserWindow origin。每个 DesktopSession 持有当前 ModelIdentity 的 anchor state，但全局 FREE/NEARBY preference 跨 session 共享。只有成功 Manual Drag End 与用户明确 FREE→NEARBY 能提交新的 Home Anchor；Auto Move planning/execution 是只读的。退出与切角保存 home placement/anchor，不保存 Auto Move 的瞬时窗口位置，因此连续自主移动不会让重启位置漂移。

Position Schema 继续标记为 v2；`activityAreaMode` 与稳定 identity keyed `homeAnchors` 是向后兼容的可选数据。旧 v1/v2 文件缺字段时默认 FREE，并从恢复后的 Relax 主体中心建立 anchor。同一文件的 preference/position/anchor 更新按路径串行化并继续使用原子临时文件 rename，防止菜单切换、退出和 session rebuild 并发时互相覆盖。

运行时模式切换不 rebuild DesktopSession。main process 先停旧 position writer，FREE→NEARBY 从当前 normal content position 建立中心，再通知 renderer；renderer 只在 `Behavior=MOVE && Placement=AUTO_MOVING` 时回 Relax，Sit/Sleep/Interact/Special 保持现有 transaction。Manual Drag 不受范围约束，DND 不读写 Activity Area preference，Activity Area 不改变 Special eligibility。

## Stage Freeze — Desktop Activity Area v1

Desktop Activity Area v1 已通过完整自动验证与真实 Windows 人工验收并正式冻结。冻结模式只有 FREE 与 NEARBY：FREE 使用现有主显示器 workArea 安全范围；NEARBY 以 ModelIdentity 专属 Home Anchor 为中心，半径固定为两倍已缩放 Relax Interaction Body Width，并与角色安全区间求交。活动范围只约束已被 Scheduler 与 Disturbance Policy 允许的 Auto Move，不获得行为调度、DND、Drag、Special、Presence 或 Tray 的控制权。

Home Anchor 继续以 Relax 主体中心的 world X 表示，并按 `characterId + skinId + modelId` 隔离。只有成功 Manual Drag End 与显式 FREE→NEARBY 可以更新；Auto Move、DND、动画状态与 NEARBY→FREE 不得更新。全局模式与 identity anchor 作为 schema v2 的可选字段原子持久化，旧 v1/v2 数据保持兼容。本阶段验收确认 FREE/NEARBY、重启恢复、角色/皮肤切换隔离及 150% DPI 正常，且 DND、Drag、Sit/Sleep/Special、Desktop Presence、System Tray 与 Scheduler v2.1 无回归；STATIONARY、暂停/继续自主活动、多显示器和下一阶段功能不属于本冻结。

## Stage Freeze — Interaction v1 + Drag latest-wins + Windows topmost lifecycle fix

本阶段以 `c3b47e8` 为最终稳定代码基线并正式冻结。Behavior、Placement、Presentation 是三个正交语义层：Behavior 持有 committed 行为及其 completion/timer 语义；Placement 只描述候选手势与 Dragging；Presentation Resolver 无状态地选择 animation/facing。Drag 永远不是 Behavior state。只有 Relax/Move 可在横向 Drag 中借用 Move presentation；Interact/Sit/Sleep/Special 始终保留自己的 committed animation。

Manual Drag 获得位置所有权时必须同步终止 Auto Move，旧 path/timer 此后不得继续写 BrowserWindow position，Drag end 也不得恢复旧路径。位置 IPC 使用 latest-wins 单航班协议：一个 update 在途、一个可覆盖的 pending 最新点；end 清除 pending、等待在途请求完成，再用 mouseup 最终 screen point 计算并提交绝对终点。该协议禁止历史 mousemove 队列追赶，同时保证最终位置不会被迟到 update 覆盖。

Windows 透明 BrowserWindow 的可见层级只在显示后确认：构造参数继续声明 `alwaysOnTop: true`，所有正式桌宠路径必须按 `show() → setAlwaysOnTop(true)` 执行。隐藏窗口阶段的 `isAlwaysOnTop()` 不是有效的可见性判据。以上规则已通过 18 files / 140 tests、strict TypeScript、production build、Electron/WebGL acceptance 与 150% DPI，并在人工验收后冻结；后续功能必须另立阶段。

## Interaction v1.1 的 State-aware Click Policy

Click 不是 Behavior state。纯 `Click Policy Resolver` 只读取当前 Behavior、Placement 与实际 Interact capability，输出行为请求；真正状态变化继续通过统一 FSM event、`enterState` 与 transition revision。有效主体 Click 默认刷新 `lastActivityAt`，包括 Interact/Special 中行为上被忽略的点击；透明区域和右键菜单不进入该策略。

最终矩阵为：Relax→Interact（缺少 capability 时保持 Relax）；Auto Move→先停止 main-process position writer、作废旧 timer/path，再 Interact，缺少 capability 时回 Relax；Interact→保持同一 TrackEntry、timeline 与 completion listener；Sit/Sleep→直接 Relax；Special→保持原动画直至 completion。Sit 退出继续复用现有逐帧 pose ground lock，Sleep 不增加专用 geometry offset。

Click 只在左键手势未越过 `6 logical px` 且 mouseup 后形成；达到阈值后只执行 Drag。因而 Sit/Sleep/Special/Interact 的 Drag 均保持既有 committed behavior，Special Drag 与动态窗口事务不变。

## Stage Freeze — Interaction v1.1 State-aware Click Policy

Interaction v1.1 已在功能提交 `17e9088cd898075381d44e4f76b22ed9e44cba8b` 上完成自动与人工视觉验收并正式冻结。冻结矩阵为 Relax→Interact；Auto Move→终止旧路线后 Interact（无 Interact capability 时 Relax）；Interact→保持当前 TrackEntry；Sit/Sleep→Relax；Special→保持至正常 completion。所有有效主体 Click 刷新 activity timestamp。

既有 gesture threshold 是 Click 与 Drag 的唯一分界。Sit/Sleep Drag 不解释为 Wake/Stand，Special Drag 继续保持 Behavior、Placement 与动态窗口事务正交。冻结验证为 19 test files / 156 tests、strict TypeScript、production build、全部 Electron/WebGL acceptance 与人工视觉验收通过；Behavior Scheduler v2 不在本阶段内。

## Experiment — Behavior Scheduler v2

Behavior Scheduler v2 是可回退实验，不修改 Interaction v1.1 的冻结矩阵，也不删除或替换旧 Scheduler。缺省运行继续使用旧逻辑；主进程仅在 `SPINEPET_SCHEDULER_V2=1` 时向 renderer 传递 `scheduler=v2`。`SPINEPET_DEBUG_TIMING=1` 只把同一 v2 profile 的时间参数统一缩放为 `0.1×`，不改变 eligibility、权重或随机结构。

v2 的模块边界是 `SchedulerContext → SchedulerDecision`。输入显式包含 Behavior、Placement、时间戳、最近自主行为、capabilities、Drag/Menu/Session 状态；输出仅为 `STAY / MOVE / SIT / SLEEP / SPECIAL / RETURN_TO_RELAX`。模块不得读取角色显示名，不得调用动画、窗口、Pixi、Spine 或位置 API；renderer 组合根注入 clock/RNG，并把 decision 映射到既有 FSM event。

评估采用 decision-point 模型：Relax 和 Sit 入场各生成一次 dwell，STAY 才生成下一段；Move/Interact/Special completion 继续由既有 runtime 回到 Relax；Sleep 不自动评估或唤醒。每次评估先过滤 capability、状态来源、cooldown、activity grace 与 Drag/Menu/Session，再对剩余候选做一次加权选择。Move cooldown 从自主 Move completion 起算；Manual Drag 中的 Move presentation 不写入该时间戳。

本实验只使用统一 `DefaultBehaviorProfile`，不引入角色 profile、显示名分支或长期行为历史。人工体验通过前不得把 v2 设为默认或宣布正式冻结。

## Experiment — Behavior Scheduler v2.1 Three-Lane Policy

v2 的人工体验结论为失败：统一 `STAY/MOVE/SIT/SPECIAL` 候选池与递增 Sit weight 会让长 inactivity 持续把决策吸入 Rest，并让低权重 Special starvation；统一 `timeScale=0.1` 又把 production 的长周期关系压缩成高频 Sit/Sleep。v2 checkpoint 保留用于 A/B，不覆盖或改写其历史。

v2.1 保留相同的纯 Scheduler seam、Decision Point、Clock/RNG 注入、typed decision 与 profile 配置，但把 policy 分为互不竞争的三条 lane。Normal Activity 的加权池永久只有 STAY/MOVE；Special 由独立 `nextSpecialAt` 到期后等待安全 Relax，绝不再抽低概率；Rest 由 inactivity eligibility 生成一次性 Sit opportunity，并只在进入 SIT 时创建一个休息决策时刻。循环动画的 completion 不参与调度；该决策时刻到达后才单次尝试 Sleep。自主 Move/Relax/Special 不刷新用户 inactivity。

自主优先级为 committed/user control > overdue Special > overdue Sit opportunity > Normal Activity。Special completion 清除旧 Sit opportunity并施加 post-Special grace；SIT 的 Scheduler 决策无论 Sleep 不可用或尝试失败都回 Relax并设置 Sit cooldown，失败的 Sleep 另设 retry cooldown。Wake 使用独立 Sit/Sleep protection，避免旧 inactivity 立即重建休息链。

Production 与 Debug Acceptance 是两个显式 profile，使用同一算法但没有比例派生关系。模式由 `SPINEPET_SCHEDULER=legacy|v2|v2.1` 明确选择，缺省永远为 legacy。人工验收通过前，v2.1 不得成为默认或合入稳定 master。

## Disturbance Policy v1

Disturbance 是与 Behavior、Placement、Interaction、Session 正交的环境维度，只包含 `NORMAL / DND`。effective mode 只由 `manualDnd || autoFullscreenDnd` 合并产生，两个来源不能分别操纵 Scheduler。右键菜单 checked 只反映 manual source，让用户能区分自己的显式选择与自动全屏状态。

DND 不是暂停、冻结或强制休息。纯 `Disturbance Policy` 允许 Relax、Sit、Sleep 与全部用户主动 Interact/Drag/Menu/Scale/Model Switch，只阻止新的 Auto Move 和 Special。当前 Auto Move 在 DND 生效时复用现有 movement stop、FSM transition revision 和 position ownership，停在已到达的位置并回 Relax；当前 Interact 与已 committed Special 均正常 completion，Special 动态窗口与拖拽事务不变。

Behavior Scheduler v2.1 只在 Normal Activity 的 Move eligibility 与 Special lane 查询 policy，Rest Progression 完全不读取 DND。Special rare-event clock 到期但被 DND 阻止时保留原到期事件为 `specialPending`，不重抽 `nextSpecialAt`；DND 解除后按 production 15s、Debug Acceptance 5s 的 post-DND grace 等待安全 Relax，播放 completion 后才清 pending 并生成下一次 rare-event schedule。

Windows fullscreen detection 位于独立 adapter，不进入 Scheduler 或 `main.ts` 的几何规则。前台窗口必须覆盖其 primary monitor bounds；只覆盖 workArea 的 maximized window 明确不是 fullscreen。检测周期 750ms，进入/退出均要求连续 2 次一致样本，容忍 8px 系统边框，并排除本进程窗口、非主显示器、不可见和最小化窗口。第一版使用 Windows 自带 PowerShell 持久 helper 调用 User32，不引入 npm/native dependency、不按标题或进程名单分类，也不实现多显示器策略。

## Technical Debt Convergence v2 / Stage 2 — Frozen

Fullscreen Helper 归属 Electron App 生命周期，由 App 级 `DesktopFullscreenOwner` 单例持有。角色或皮肤的 `DesktopSession` rebuild 只替换订阅，不重建 Helper；App stop/exit 负责使 retry、listener 与 child callback 失效并结束当前 Helper。

只有结构有效的真实窗口采样才能使 detector 进入 `HEALTHY`。Helper 进程启动、PID 变化或仅有日志输出都不足以证明恢复；无效、过期或旧 generation 的样本不能重置故障计数。

恢复路径任何时候只允许一个 retry timer。同一 generation 的 `error/exit`、同步 spawn failure 与迟到 callback 共用幂等的失效机制；retry 使用有界退避 `1s → 2s → 4s → 8s → 15s → 30s`，有效采样后才重置。

连续 10 秒没有有效采样时进入 `DEGRADED`，只释放自动全屏来源 `autoFullscreenDnd` 与 `fullscreenHidden`，不改动 `manualDnd` 或 `manualHidden`。该真实 Windows 持续故障场景本轮状态为 `INCONCLUSIVE / NOT ACHIEVED`，作为非阻断验证缺口保留，不记为 `PASS`。

手动状态与自动全屏状态保持独立来源，最终状态通过既有 Disturbance/Presence 合并。全屏进入、退出或 Helper 降级不能覆盖用户显式选择的手动隐藏或手动 DND。

Stage 2 范围为 `P1-2`，修复提交为 `eb8d6d2`。项目 owner 已审核真实 Windows A–F 验收 `6/6 PASS`，Manual Acceptance 为 `Passed`，因此 Stage 2 正式冻结。

## Technical Debt Convergence v2 / Stage 1

角色包 manifest 采用单文件事务：在目标同目录创建带 PID 与随机 UUID 的唯一临时文件，写入完整 JSON、同步文件内容、关闭句柄后再 rename 到 `manifest.json`。不使用“先删除目标再 rename”的 Windows fallback；如果 replace 因文件锁或 I/O 错误失败，旧 manifest 原样保留，事务只清理自己的临时文件。目录 fsync 不作为 Windows 提交条件；持久性边界是临时文件内容完成 `fsync` 后的同卷原子 rename。

只有结构可用且 `validation.status=valid` 的旧 manifest 能提供 cache size/SHA-256。缺失、损坏、结构异常或 invalid manifest 都不能让现有文件直接 cache hit；资源必须重新经过受限 PRTS 下载 adapter、runtime exercise、SHA-256、atlas pages 与 Spine 版本校验，最终状态按实际错误列表写为 valid 或 invalid，不允许跳过校验生成 valid。

角色 prepare 的取消所有权属于 `DesktopModelSwitchTransaction`。每次 prepare 创建一个 `AbortController`，App exit 通过既有 `stopSessionRebuild()` 同步 abort；signal 传到限速等待、fetch、临时资源写入、runtime exercise、manifest validation 与 atomic commit。主动退出与真实 prepare failure 分开返回；停止后的 Promise 无论晚到 resolve 还是 reject 都只能收束为 `exiting`，不得 activate Session 或恢复已退出的旧任务。

本阶段不改变 Scheduler。`npm run spinepet` 与未设置 `SPINEPET_SCHEDULER` 的生产入口继续选择 `legacy`，v2.1 仍只通过显式环境变量启用。Desktop Control、Disturbance Policy 与 Scheduler v2.1 的人工验收状态必须由项目 owner 单独确认，本自动收敛提交不构成 Stage 1 freeze。

## Technical Debt Convergence v2 / Stage 4 — Final Freeze

Stage 4 最终收尾以 Stage 4A 归档提交 `7be60fe`、Stage 4B interaction fix `a0c7401` 与 Sit loop semantics fix `b4b614f` 为稳定代码基线。项目 owner 已完成真实 production 的 FREE/NEARBY、DND、Special Drag、角色/皮肤切换、Tray 隐藏/恢复人工验收，五项均为 `PASS`。因此 Desktop Control v1 与 Disturbance Policy v1 的历史 `Awaiting Manual Acceptance` 状态终结并正式冻结。

最终 Tray Exit 必须按 App ownership 验证，而不是只看窗口消失。本轮单一实例在退出前记录 Main `43164`、当前 Renderer `78624`、GPU `80100`、Fullscreen Helper `88960` 及其创建时间/父子关系；owner 从真实 Windows Tray 选择“退出 SpinePet”后，立即、T+51.7s 与 T+79.7s 检查均确认 Main、Renderer、GPU、Utility、Helper、console host 和 launcher 全部退出。该证据没有通过 Task Manager、终端强杀或测试清理制造。

Stage 4A 的四小时 production 长测与 50 次 Session rebuild 仍为 PASS，未发现 confirmed resource leak；性能结论保持 B 且不阻断产品开发。Working Set residency/accounting 异常、Intel UHD 单 Engine 历史信号、未来 same-page renderer teardown 风险与真实持续 Helper 故障场景继续分别保持 `POTENTIAL / INCONCLUSIVE`，不得因最终冻结而改写为已修复或 PASS。

生产 Scheduler 缺省继续为 `legacy`，v2.1 只在显式选择时启用；是否把 v2.1 提升为默认属于未来产品决策。本冻结不修改 Scheduler 默认值、Sit/Sleep 已验收参数、PixiJS/Spine 渲染参数，也不授权大型架构重构或新产品功能。
