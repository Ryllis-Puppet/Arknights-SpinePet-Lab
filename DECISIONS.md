# Decisions

## Electron + WebGL + Spine 3.8

PRTS 当前生产播放器本身使用 WebGL Spine 3.8 runtime，并且参考模型包含 mesh、deform、constraint、clipping、draw-order 与混合模式等完整特性。采用 Electron 透明 `BrowserWindow` 和 Pixi Spine 3.8 可复用成熟 WebGL 渲染路径，同时直接获得 Windows 无边框透明窗口能力。Python 在当前机器不可用，也没有同等成熟的 Python Spine 3.8 runtime，因此不作为首选。

## 页面元数据驱动，不猜文件名

角色内部 ID 从 PRTS 角色页的 `#spine-root[data-id]` 读取；模型列表和资源前缀从 PRTS 的 `meta.json` 读取；只有 `.skel` / `.atlas` 后缀由 PRTS 当前生产播放器协议定义。纹理文件完全由下载后的 atlas 内容决定。
