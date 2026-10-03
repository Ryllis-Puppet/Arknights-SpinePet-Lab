# Status

- 已完成：从角色名打开 PRTS 角色页并读取页面提供的内部 ID；读取官方 `meta.json`；自动选择默认/基建模型；下载 `.skel`、`.atlas` 和 atlas 声明的全部 texture pages；生成 manifest；执行 SHA-256、文件大小、atlas 清单和 Spine 版本校验；按旧 manifest 验证并复用缓存，损坏缓存会定点重下。
- 真实验证：阿米娅(医疗) `char_1037_amiya3`、塑心 `char_245_cello`、缄默德克萨斯 `char_1028_texas2` 均为默认/基建、3 个资源文件、Spine 3.8.99、`valid`；二次 fetch 均为 3/3 缓存命中；纯本地 validate 均通过。
- 自动测试：4 个测试文件、5 个测试全部通过；严格 TypeScript 检查和生产构建通过。
- Blocker：资源层无 blocker。当前机器的 Electron npm 下载器失败，开发环境使用从 Electron 官方 GitHub release 下载并经官方 SHA-256 清单验证的 ZIP 临时解阻；该操作未写入产品安装流程。
- 下一步：进入独立 Spine 调试播放器，加载真实模型并枚举/逐一验证 animations。按当前范围要求，尚未继续透明窗口和桌宠行为。

