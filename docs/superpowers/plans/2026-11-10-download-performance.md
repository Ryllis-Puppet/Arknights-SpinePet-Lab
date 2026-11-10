# 下载停顿优化实施计划

Spec: `docs/superpowers/specs/2026-11-10-download-performance-design.md`

用户已批准优化方向；当前分支增量实施，不额外提交既有未提交内容。

## Task 1: 已提交结果的增量更新

先写并运行失败测试，再实现：InstalledCatalog.refreshCommitted 只检查新包并替换同 identity 的旧 generation；安装器调用该接口；VoiceService.refreshAssets 接收可信提交报告并隔离角色/语种/变体和前台切换。现有显式刷新行为保留。

验证：installed-catalog、product-generation-installer、voice-service 测试。

## Task 2: 后台串行模型校验

先写任务排队、取消、崩溃及退出测试。新增可注入 transport 的串行校验队列和 utility process 入口；生产工厂注入 GenerationStore、InstalledCatalog 和下载流程。子进程降低优先级，设任务超时，诊断数据缓存有界且按实际文件内容隔离。退出后无残留子进程。

验证：队列/缓存测试、类型检查、原生实际模型验证及事件循环对比。

## Task 3: 集成验证与复测

运行适当全量检查和一次原生验收；一次独立代码审查，处理重要缺陷。记录实测和限制，重启供用户复测。

Review focus: 取消与迟到消息、提交后取消、重复 identity、损坏资源、前台语种与后台报告竞态、进程清理。性能优化不得绕过实际启用时的完整性检查。

## 执行记录（2026-11-10）

- Task 1 complete：目录及安装器增量刷新、语音可信提交报告已接入。新增回归先失败再通过；前台切换期间忽略后台报告，提交后取消不隐藏已成功的模型。
- Task 2 complete：独立串行低优先级模型校验已接入全部产品校验入口；内容诊断缓存最多 8 项，实际文件哈希逐次验证。原生验收发现提前取消时 utilityProcess.kill 返回 false，已补先失败后通过的测试，并在 spawn 后补终止。
- Task 3 verification complete：89 个测试文件、661 项单元测试通过；类型检查与构建通过；5 个原生验收文件、7 项测试通过。真实产品 4 次皮肤切换、实际录音睡眠保护及退出清理通过。一次独立只读审查未发现重要问题。
- 工作区保留既有未提交内容，未额外提交；优化版已重启（PID 13324），日志确认恢复 W／恍惚且 product ready，窗口已显示。
- 用户复测完成（2026-11-10）：重复此前导致卡顿的资源下载后，反馈“没有再卡顿”。本轮优化在该复测场景下有效；这不等同于已锁定此前整机卡顿的唯一根因。

同一组两个凯尔希模型，在同一次原生 Electron 验收中：

| 路径 | 总耗时 | 主线程最大计时间隔 |
| --- | ---: | ---: |
| 原进程内单模型校验 | 180.55 ms | 176.27 ms |
| 后台单模型首次校验（包含进程启动） | 631.00 ms | 16.24 ms |
| 后台两个模型目录扫描 | 92.61 ms | 16.64 ms |
| 后台两个模型重复目录扫描 | 17.18 ms | 6.35 ms |

证据：`.cache/background-validation-t0Yuty/results.json`、`.cache/download-perf-all-unit.log`、`.cache/download-perf-acceptance.log`、`.cache/download-perf-product.log`。新进程首次启动增加总耗时，目标是让主线程保持响应；不能由这些数据推断整机卡顿已经消失。
