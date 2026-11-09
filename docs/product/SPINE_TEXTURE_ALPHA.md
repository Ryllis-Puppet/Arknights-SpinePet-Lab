# Spine 纹理透明度约定

2026-11-08：修复眼下、发丝和其他半透明图层的异常黑影。

## 根因与边界

本地 34 张 PRTS Spine PNG 的半透明像素均符合预乘 RGB 格式；部分 Spine 3.8 图集没有 `pma` 字段。旧加载器使用浏览器默认 `createImageBitmap`，再次预乘这些颜色，随后以预乘格式混合，使半透明区域变暗。缪尔赛思「漫步于黄金之梦」固定 Relax 帧可稳定复现，且模型没有非 Normal 混合槽位。

`src/renderer/prts-spine-texture.ts` 是 PRTS Spine 纹理唯一的解码与上传入口，预览、桌宠及调试页均调用它：

- 初次解码和图集尺寸还原均显式使用 `premultiplyAlpha: "none"`。
- Pixi BaseTexture 和 ImageBitmapResource 均声明 `ALPHA_MODES.PMA`。
- 图集尺寸还原不改变已有的预乘格式；中间位图及时关闭，最终位图交给纹理生命周期管理。
- 该约定仅用于 PRTS Spine 图集，不用于普通立绘 PNG。若未来新增其他来源，必须明确其透明度格式，不能直接复用此约定或依赖浏览器默认值。

这一约定与 [Spine 官方纹理打包文档](https://eu.esotericsoftware.com/spine-texture-packer#Premultiply-alpha) 中“运行时混合方式必须匹配资源预乘格式”的要求一致。

## 防回归验收

`npm run test:acceptance:runtime`（也在 `npm run verify` 中）自动执行 `tests/acceptance/texture-alpha.test.ts`。它启动隔离 Electron/WebGL 窗口，使用实际共用加载器加载已知预乘 RGBA PNG，断言原尺寸、放大后及渐变透明度在三种背景上的输出像素，共 6 项。没有本地角色资源也会运行，不以缺少资源为由跳过。

`node scripts/verify-texture-alpha.mjs` 可单独运行，报告写入 `.cache/texture-alpha-*/report.json`。单元回归另检查预览的解码、缩放参数与 PMA 上传模式。

本次验证：74 个单元测试文件、524 项通过；3 个验收文件、5 项通过；类型检查和构建通过。真实模型眼下采样亮度由 164.14 恢复为 212.99，与独立 PMA 参考一致；整幅参考图与生产加载器输出像素差异为 0。证据保留在 `.cache/eye-probe/`。
