# Technical Debt Convergence v2 / Stage 4A — Performance Data Index

日期：2026-10-23（Asia/Shanghai）
状态：**LOCAL ARCHIVE COMPLETE / NO OFF-DEVICE BACKUP / NOT FROZEN**

## 1. 归档范围

| 项目 | 值 |
| --- | --- |
| Branch | `codex/technical-debt-stage3` |
| 测试 commit | `6a901632a25aeb99d5b7b9a3242ff18475150354` |
| Stage 3 annotated tag | `debt-convergence-v2-stage3`（未修改） |
| 原始数据根 1 | `artifacts/stage4a-20261022-143236/` |
| 原始数据根 2 | `artifacts/stage4a1-gpu-investigation/` |
| 归档前 Git 未跟踪集 | 112 files / 143,472,235 bytes（不含已由 `*.log` 忽略的日志） |
| 源文件数 | 117（包含 14 个已由 `*.log` 忽略的日志） |
| 源数据大小 | 143,545,811 bytes（136.90 MiB） |
| 逐文件清单 | `artifacts/stage4a-archive-backup/file-manifest.csv` |
| 本机 ZIP | `artifacts/stage4a-archive-backup/Arknights-SpinePet-Lab-stage4a-6a901632-20261023.zip` |
| ZIP 大小 | 4,014,470 bytes |
| ZIP SHA-256 | `ceab9052b4b1003f80b56b2352434127164682d4a2256d32def5a309b96ac851` |
| ZIP 条目 | 118（117 个源文件 + 清单） |
| 备份级别 | 同一磁盘上的本机 ZIP；尚无异机或离线备份 |

`file-manifest.csv` 对每个源文件记录相对路径、字节数、SHA-256、证据分类、Git 处置和
备份位置。ZIP 已打开并核对条目数；所有原始文件继续保留在原路径，报告引用没有因归档失效。

## 2. 四小时长测索引

| 项目 | 值 |
| --- | --- |
| 测试时间 | 2026-10-22 19:09:46.582–23:09:51.171 +08:00 |
| sampler 实际时长 | 14,404.588 秒 |
| 原始采样跨度 | 14,399.516 秒 |
| 测试 commit | `6a901632a25aeb99d5b7b9a3242ff18475150354` |
| production entry | `desktop` |
| Scheduler | `v2.1` |
| 角色 / 皮肤 / 模型 | `char_1037_amiya3`（阿米娅(医疗)）/ 寰宇独奏 / 基建 |
| 倍率 | 100%（`userScale=1`） |
| Process 样本 | 20,125 rows；2,875 个唯一 timestamp |
| GPU counter 样本 | 102,980 rows；2,875 个唯一 timestamp |
| Summary / Event | 6 rows / 2 rows |
| 结束事件 | `sampler-stop elapsedSeconds=14404.588 stopFilePresent=False` |
| 结果边界 | 本次可见 v2.1 自主长测 PASS；不代表全部 Stage 4A 场景 PASS |

核心文件：

| 路径 | Bytes | SHA-256 |
| --- | ---: | --- |
| `artifacts/stage4a1-gpu-investigation/long-run-v2.1-4h/metadata.json` | 4,306 | `32d8df8dd21a8addc1763aadfb59b474d9087e74bda58c254fd8dda609197749` |
| `artifacts/stage4a1-gpu-investigation/long-run-v2.1-4h/events.csv` | 558 | `7e653921f6363db0997311d247364162213d74894786777790016bbc3d816000` |
| `artifacts/stage4a1-gpu-investigation/long-run-v2.1-4h/process-samples.csv` | 40,609,166 | `9f653e43d1987e07714cd6da405f9f92a58d4434f8479b684faa5833cf21e703` |
| `artifacts/stage4a1-gpu-investigation/long-run-v2.1-4h/gpu-counter-samples.csv` | 45,010,382 | `5d63d92d03e3908600227af3ec821d19dab8e934c680975df58c7e5d6276de3a` |
| `artifacts/stage4a1-gpu-investigation/long-run-v2.1-4h/summary.csv` | 3,105 | `6805ffd3e53ba74e3bdd22758c1816548bdfe7850a59cdfb065341be6bb5bf93` |
| `artifacts/stage4a1-gpu-investigation/long-run-v2.1-4h-production.log` | 10,450 | `48687d12838f68b58931d2488ec1f7ab0a7541e6f32d52146c9eccf7ceb136dd` |

## 3. 文件分类与 Git 处置

| 分类 | 文件数 | 大小 | 处置 |
| --- | ---: | ---: | --- |
| 四小时正式原始数据 | 6 | 81.67 MiB | 保留原路径、写入 ZIP、不跟踪 |
| Stage 4A.1 正式场景原始数据 | 37 | 50.09 MiB | 保留原路径、写入 ZIP、不跟踪 |
| Stage 4A 支撑证据 | 30 | 2.46 MiB | 保留原路径、写入 ZIP、不跟踪 |
| 试跑 / sampler 自检 / marker | 44 | 2.68 MiB | 可清理但本轮保留取证，不参与结论、不跟踪 |

正式纳入 Git：

- `docs/TECH_DEBT_STAGE4A_PERFORMANCE.md`；
- `docs/TECH_DEBT_STAGE4A_DATA_INDEX.md`；
- `scripts/stage4a/README.md`；
- `scripts/stage4a/mark-event.ps1`；
- `scripts/stage4a/probe-process-gpu.ps1`；
- `scripts/stage4a/resolve-gpu-adapters.ps1`；
- `scripts/stage4a/sample-runtime.ps1`；
- `scripts/stage4a/sample-system-gpu.ps1`；
- `scripts/stage4a/summarize-runtime.ps1`；
- `scripts/stage4a/summarize-system-gpu.ps1`；
- `.gitignore` 中仅针对 Stage 4 原始性能目录的规则。

不纳入 Git：

- `artifacts/stage4a-20261022-143236/`；
- `artifacts/stage4a1-gpu-investigation/`；
- `artifacts/stage4a-archive-backup/`。

没有删除原始 CSV、日志、试跑或自检证据，也没有使用 `git add -A`。

## 4. 结论复核

1. 四小时 PASS 覆盖当前 RTX 4060 路由、可见 v2.1 production desktop、自主状态序列和
   同一组稳定 PID 的长期 CPU/GPU/Private Bytes/Working Set/Handles/Threads 采样。
2. 当前 RTX 单 named-engine 指标均值 0.499%、P95 0.831%、峰值 1.484%；旧 30% 是
   Intel UHD 单 3D engine 区间利用率，不是整卡占用，且本轮未复现。
3. 十分钟对照中可见 v2.1 为 0.536%，真实 Tray 隐藏为 0，恢复为 0.503%；隐藏不重建
   Session 或 PID。该差异把持续成本定位到可见窗口的 render/透明合成提交路径。
4. 没有 confirmed resource leak 或需要立即阻断开发的性能问题。结论仍为 **B**：如需降耗，
   应另立小范围任务验证 render-submit seam，而不是修改 Scheduler 或动画速度。
5. 50 次真实 production Session rebuild 已完成并 PASS；真实 Tray hide/show 各一次也已完成。
6. 仍为 POTENTIAL：四小时 Working Set residency/accounting 增长。仍为 INCONCLUSIVE/BLOCKED：
   旧 Intel 30% 的触发条件、legacy 精确状态分段、production 三档 Scale/Drag/Special 动态
   bounds、反复真实 fullscreen hide/restore，以及更细的 WPR/GPUView call stack。

本索引不宣布 Stage 4 Frozen，也不开始 Stage 4B。

## 5. Closeout 验证

- `scripts/stage4a/` 下 7 个 PowerShell 脚本全部通过 AST 语法解析；
- ZIP 的 118 个条目已逐个完整读取，`file-manifest.csv` 可解析为 117 行；
- 沙箱内 `npm run verify` 因已知的临时目录原子 rename 限制停在 34/35 files、321/329 tests；
- 正常 Windows 权限下重跑同一 `npm run verify`：35/35 files、329/329 tests、TypeScript、
  production build 和全部 Electron acceptance 通过；
- Git diff 中没有 production 源码、Scheduler 默认值或正式渲染代码变更。
