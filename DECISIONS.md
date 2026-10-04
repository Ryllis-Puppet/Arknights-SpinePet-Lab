# Decisions

## Electron + PixiJS WebGL + @pixi-spine/runtime-3.8

阿米娅(医疗)的真实 `3.8.99` 二进制已由 `@pixi-spine/runtime-3.8@4.0.6` 成功解析，并在 PixiJS 7.4.3 WebGL 中完整执行 6 个动画、1,227 个渲染帧。该模型实际包含 weighted mesh、deform、clipping、draw-order、IK 和 transform constraint，且没有 two-color tint 或非 normal blend；因此当前基线采用 Electron 普通调试窗口 + PixiJS WebGL + 固定 3.8 runtime，而不自行实现 Spine parser/renderer。

PRTS 本地纹理的物理像素尺寸小于 atlas 的声明坐标尺寸（阿米娅为 `448×448` 对 `672×672`，另外两个已缓存模型也有相同比例特征）。renderer 在构造 `TextureAtlas` 前把每页纹理规范化到 atlas 声明尺寸，否则 Pixi 会正确拒绝越界 region。这是资源坐标适配，不是隐藏、删除或预渲染异常部件。

## 页面元数据驱动，不猜文件名

角色内部 ID 从 PRTS 角色页的 `#spine-root[data-id]` 读取；模型列表和资源前缀从 PRTS 的 `meta.json` 读取；只有 `.skel` / `.atlas` 后缀由 PRTS 当前生产播放器协议定义。纹理文件完全由下载后的 atlas 内容决定。

## 透明桌面窗口与 DPI

桌面模式使用独立的 Electron renderer 和固定 logical content geometry，不把调试 UI 隐藏后复用为产品窗口。BrowserWindow 采用 `transparent: true`、`frame: false`、透明背景色、不可调整尺寸和最小化的 `alwaysOnTop`；HTML、body、stage 与 canvas 全链路保持透明。

Pixi renderer 使用透明清屏和浏览器默认的 premultiplied-alpha WebGL 合成，实测 context 为 `alpha=true`、`premultipliedAlpha=true`。角色使用绝对 `productionScale = 0.5` 与 Relax ground reference，窗口不随角色或动画改变尺寸。renderer resolution 跟随 `devicePixelRatio`，由 `autoDensity` 保持 logical geometry 稳定；Windows 150% DPI 已验证为 `480×520` logical 对应 `720×780` backing pixels。

## Render / Window / Interaction Bounds

Render Bounds 是当前 Spine 绘制结果，允许被动画和 Special 特效扩大；Normal Window Bounds 是固定 `480×520` Electron content geometry，Special Window Bounds 只在播放期间按真实 Render Bounds 超界量临时扩大；Interaction Bounds 是独立的角色主体命中矩形。三者不互相替代。每个普通行为使用其真实动画的本地联合 bounds，经角色 position、朝向、`effectiveScale` 与 pose placement 变换到 content logical coordinates；Special 明确复用 Relax bounds，避免外围粒子和光效截获鼠标。

Special Render Bounds 由隔离 Spine probe 以 60fps 采样完整非循环时间轴，并在固定 `effectiveScale` 与当前 facing 下变换到 normal viewport。只对实际超界的 left/right/top/bottom（附 2 logical px 抗锯齿余量）取整扩展。main process 记录 normal content/window bounds 后用一次 `setContentBounds` 扩展；renderer 同步把角色 transform 加上 content-origin offset，因此角色桌面 ground/world anchor 不动。completion 使用记录的 normal content bounds 复位，并显式同步 Pixi logical/backing surface。该协议不使用 `setPosition`，也不从 Special bounds 推导角色 scale。

完整时间轴采样不是逐次播放成本：每次模型 renderer 初始化时只运行一次 probe，并把结果保存在该模型会话的只读 `specialLocalBounds`；所有后续 Special 播放复用同一结果。缓存不写入 manifest 或磁盘，模型/renderer 重新加载时从当前真实 skeleton 重算，以免资源更新后继续使用陈旧 bounds。

BrowserWindow 创建后立即进入 `setIgnoreMouseEvents(true, { forward: true })`。renderer 只上报 Interaction Bounds 和由 Windows forward 提供的 content 内鼠标位置；main process 保存对应屏幕坐标并执行命中判定，进入主体时关闭 ignore，离开时立即恢复 ignore+forward。窗口 Move 和姿态 placement 更新会主动重算命中，因此不依赖过期的 client 坐标；同一稳定动画 bounds 只在变化时上报，避免角色边缘反复 IPC 切换。不使用 GPU alpha readback。

## 桌宠状态与可选 Special capability

行为层保持单一有限状态机：`IDLE / MOVE / INTERACT / SIT / SLEEP`，并定义模型可选的 `SPECIAL` capability；动画名只通过独立 catalog 映射。`Special` 属于部分角色皮肤对应模型才具有的原始动画，catalog 只有在当前模型实际包含 `Special` 时才提供该能力并允许调度 `SPECIAL`。

阿米娅(医疗)默认基建模型的六个原始条目为 `Default / Interact / Move / Relax / Sit / Sleep`，没有 `Special`。其中 `Default` duration 为 `0.000s`，是资源的默认姿态条目，不是桌宠行为，也绝不作为 `Special` fallback；因此当前模型的调度器完全禁用 `SPECIAL`，不播放替代动画。

实际姿态数据表明 `Sit` 起止姿态不同，采用单次播放并在完成后保持末帧，等待更长 inactivity 后进入 `SLEEP`；`Sleep` 起止姿态一致，采用循环播放。`Interact` 与 `Sit` 使用 Spine completion，不用 `setTimeout` 猜动画长度。若所选模型支持 `Special`，它也使用 completion 回到 `IDLE`，且播放期间不被自动行为或点击抢断。点击 `Sit` 或 `Sleep` 会重置 inactivity 并进入 `INTERACT`。

正式计时与人工验收用缩短计时都集中定义在行为配置中；只有显式设置当前进程环境变量 `SPINEPET_DEBUG_TIMING=1` 才启用缩短值，产品默认保持自然计时。

## Character → Skin → Model descriptor

PRTS `meta.json` 只停留在 resolver 边界。resolver 把 meta 实际列出的内容标准化为 Character、Skin、Model descriptor；不会补猜不存在的模型，也不会在发现阶段下载任何 skin 资源。显式选择不存在的 skin/model 会报错，省略 model type 时依次优先 `基建 / build / base`，最后才使用 meta 中第一个真实模型。

Model descriptor 同时记录角色与皮肤身份、模型类型、meta 提供的 asset path、本地包路径、Spine 版本、animation descriptors 和 capabilities。未下载时 runtime 字段为 unknown；按需下载并用 Spine 3.8 runtime 解析后，capability 只由真实 animation 名称推导为 available/unavailable。行为状态机只消费标准 capability/catalog，不依赖 PRTS JSON 或单个角色。

真实 Special 验收样本为阿米娅(医疗)「寰宇独奏」基建模型。它由 live meta 发现，Skeleton 3.8.99 提供 `Default / Interact / Move / Relax / Sit / Sleep / Special`；其中 `Special` 为 21.567s、非循环，completion 返回 IDLE，播放期间继续沿用既有不可抢断规则。

角色生产缩放固定为 Spine 原素材绝对 `productionScale = 0.5`，并预留 `effectiveScale = productionScale × userScale`（当前 `userScale = 1.0`）。禁止窗口占比 fit、bounds/身高归一化及角色特例。Relax bounds 是 ground reference；Sit 使用隔离的 Spine probe 自动读取其非循环终态 bounds，计算 `groundDelta = sitBottom - relaxBottom`，再在最终 display placement 层应用 `-groundDelta × effectiveScale`。由于 Spine 混合期间 mesh bounds 并非线性变化，进入/退出 Sit 的 0.15s mix 使用当前 blended pose bottom 逐帧执行相同 ground 公式，终态仍严格收敛到预计算 correction；不修改 skeleton，也不把该规则推断到 Sleep 或其他行为。
