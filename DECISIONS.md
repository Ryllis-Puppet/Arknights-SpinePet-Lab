# Decisions

## Electron + PixiJS WebGL + @pixi-spine/runtime-3.8

阿米娅(医疗)的真实 `3.8.99` 二进制已由 `@pixi-spine/runtime-3.8@4.0.6` 成功解析，并在 PixiJS 7.4.3 WebGL 中完整执行 6 个动画、1,227 个渲染帧。该模型实际包含 weighted mesh、deform、clipping、draw-order、IK 和 transform constraint，且没有 two-color tint 或非 normal blend；因此当前基线采用 Electron 普通调试窗口 + PixiJS WebGL + 固定 3.8 runtime，而不自行实现 Spine parser/renderer。

PRTS 本地纹理的物理像素尺寸小于 atlas 的声明坐标尺寸（阿米娅为 `448×448` 对 `672×672`，另外两个已缓存模型也有相同比例特征）。renderer 在构造 `TextureAtlas` 前把每页纹理规范化到 atlas 声明尺寸，否则 Pixi 会正确拒绝越界 region。这是资源坐标适配，不是隐藏、删除或预渲染异常部件。

## 页面元数据驱动，不猜文件名

角色内部 ID 从 PRTS 角色页的 `#spine-root[data-id]` 读取；模型列表和资源前缀从 PRTS 的 `meta.json` 读取；只有 `.skel` / `.atlas` 后缀由 PRTS 当前生产播放器协议定义。纹理文件完全由下载后的 atlas 内容决定。

## 透明桌面窗口与 DPI

桌面模式使用独立的 Electron renderer 和固定 logical content geometry，不把调试 UI 隐藏后复用为产品窗口。BrowserWindow 采用 `transparent: true`、`frame: false`、透明背景色、不可调整尺寸和最小化的 `alwaysOnTop`；HTML、body、stage 与 canvas 全链路保持透明。

Pixi renderer 使用透明清屏和浏览器默认的 premultiplied-alpha WebGL 合成，实测 context 为 `alpha=true`、`premultipliedAlpha=true`。角色布局依据全部原始动画的联合边界一次性拟合并保留固定安全边距，窗口不随动画改变尺寸。renderer resolution 跟随 `devicePixelRatio`，由 `autoDensity` 保持 logical geometry 稳定；Windows 150% DPI 已验证为 `480×520` logical 对应 `720×780` backing pixels。
