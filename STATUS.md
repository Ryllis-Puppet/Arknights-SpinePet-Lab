# Status

- 稳定资源基线保持不变：阿米娅(医疗) `char_1037_amiya3`、塑心 `char_245_cello`、缄默德克萨斯 `char_1028_texas2` 的默认/基建 Spine 3.8.99 本地包均已缓存并通过大小、SHA-256、atlas pages 与版本校验；本轮未修改 PRTS 获取管线。
- Spine Debug Player 已完成：`debug` 直接读取本地 manifest，经受限 `spine-asset://model/` 协议向 renderer 提供 `.skel`、`.atlas` 与全部 texture pages；普通 Electron 窗口提供 animation 自动列表、duration、当前动画、loop、暂停、重播与 mixing 控制。
- 阿米娅真实 runtime 结果：Spine `3.8.99`；1 个 skin；259 bones；116 slots；83 mesh（64 weighted）；31 region；2 clipping；8 IK；18 transform constraints；包含 deform 与 draw-order timeline；无 two-color tint；slot blend mode 均为 normal。
- 自动枚举动画：`Default` 0.000s、`Interact` 4.000s、`Move` 3.000s、`Relax` 4.000s、`Sit` 4.667s、`Sleep` 4.667s。
- 自动验证：5 个测试文件、6 个测试通过；每个动画在 3.8 runtime 中完整执行一轮；隐藏 Electron/WebGL 对全部 6 个动画渲染 1,227 帧，0 runtime exception、0 WebGL error；严格 TypeScript 检查和生产构建通过。
- 人工视觉验收：阿米娅(医疗)的 `Default`、`Interact`、`Move`、`Relax`、`Sit`、`Sleep` 全部通过；未发现 mesh 爆炸、部件错位或消失、纹理偏移、clipping/draw-order/alpha 错误及严重 loop boundary 异常。
- 兼容修复：PRTS PNG 的物理尺寸与 atlas 坐标尺寸不一致（阿米娅 `448×448` / `672×672`）；renderer 按 atlas page size 规范化纹理后再构造 atlas，所有 region 成功加载。
- Windows desktop preview 已完成并作为独立入口：`npm.cmd run spinepet -- desktop "阿米娅(医疗)"`。它只读取并校验本地角色包，不触发网络下载；保留原 `debug` player，不隐藏或复用调试 UI 充当桌面模式。
- 桌面窗口当前为固定 `480×520` logical content area，`transparent: true`、`frame: false`、`backgroundColor: #00000000`、`alwaysOnTop: true`、不可调整尺寸、无阴影并跳过任务栏。角色按全部 6 个原始动画的联合边界固定拟合，保留 24 logical px 安全边距，不随动画改变窗口大小。
- Desktop renderer 保持 PixiJS 7.4.3 WebGL + `@pixi-spine/runtime-3.8@4.0.6` 与既有 atlas/texture normalization；HTML、body、stage、canvas 均为透明背景，WebGL context 实测 `alpha=true`、`premultipliedAlpha=true`，默认循环播放 `Relax`，无调试 UI。
- 当前机器 Windows 150% DPI 实测：`480×520` logical 对应 `720×780` backing pixels，renderer resolution 与 DPR 1.5 一致；角色未越过固定安全边界。100% 与 125% 仍列为后续兼容性验证项。
- 自动验证：6 个测试文件、7 个测试通过；严格 TypeScript 检查和生产构建通过；desktop smoke 捕获到 468,312 个全透明像素与 93,288 个可见像素，Relax 正常、0 runtime exception；原 debug player 仍完成 6 动画、1,227 帧、0 runtime/WebGL error。
- 人工视觉验收：阿米娅(医疗)的 `Relax` 已在真实 Windows 透明桌面窗口中通过；背景透明、角色显示、边缘、清晰度、裁切、尺寸与 debug player 动画一致性均获确认。
- 当前阶段：Windows 透明无边框桌面窗口已完成并验收通过。
- 下一阶段：基础桌宠行为闭环 `Relax / Move / Interact`。本次收尾未实现 Move 驱动桌面移动、点击触发 Interact、状态机、Sit、Sleep、Special、拖拽、鼠标穿透、多显示器或托盘。

