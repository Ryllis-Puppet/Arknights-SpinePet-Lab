# Technical Debt Convergence v2 / Stage 4A — Windows Runtime & Performance Audit

日期：2026-10-22（Asia/Shanghai）
状态：**STAGE 4A CLOSEOUT ARCHIVED / MEASUREMENT COMPLETE / CLEANUP ACCEPTED / NOT FROZEN**

## 1. 结论

本轮结论保持 **B：已定位到小范围的持续绘制/透明合成提交路径，如需降耗建议单独优化**。

Stage 4A.1 对初版结论做了重要校正：原报告的“约 30% GPU”是 Electron GPU
Process 在 **Intel UHD Graphics**（LUID `0x00000000_0x00015260`）的单个
`eng_0_engtype_3D` 调度区间利用率，**不是整张 GPU 占用率**。本轮重启后同一模型、
皮肤、尺寸和 production build 被 Windows 路由到 NVIDIA RTX 4060 Laptop GPU
（LUID `0x00000000_0x0001572C`），可见 v2.1 十分钟的同类指标均值仅
0.536%，峰值 0.594%。旧的 Intel 30% 信号本轮未能复现，不能用新样本抹去，
也不能将两张物理 GPU 的单 engine 百分比直接对比为整机回归。

真实 Tray 隐藏后同一 GPU PID 的 engine 计数器从 0.536% 降到 0，恢复后回到
0.503%。隔离 profiling 对照在保留 Scheduler 和 Spine update 时只移除 Pixi 连续
render submit，GPU engine 同样降到 0，Renderer CPU 仍为 0.322%。因此持续 GPU 成本可定位到
每帧 render/透明合成提交路径，而非纯动画计算。50 次真实 production Session rebuild
没有发现 confirmed leak。

本报告不宣布 Stage 4 Frozen，不开始 Stage 4B。

## 2. 基线与测试环境

| 项目 | 值 |
| --- | --- |
| Branch | `codex/technical-debt-stage3` |
| HEAD / Freeze commit | `6a901632a25aeb99d5b7b9a3242ff18475150354` |
| Annotated tag | `debt-convergence-v2-stage3`，tag object，指向同一 commit |
| 初始 Git status | clean |
| Windows | Windows 11 家庭版 中文版，10.0.26200，64-bit |
| 设备 | ASUS ROG Strix G614JV，32 logical processors |
| 显示器 | 2560×1600，240 Hz，144 logical DPI / 150%，renderer DPR 1.5 |
| GPU 1 | NVIDIA GeForce RTX 4060 Laptop GPU，driver 32.0.16.1742，2026-09-30 |
| GPU 2 | Intel UHD Graphics，driver 32.0.101.6790，2025-04-28 |
| Electron | 44.5.1 |
| Node / npm | v24.15.0 / 11.12.1 |
| 固定模型 | 阿米娅(医疗) / 寰宇独奏 / 基建 |
| 固定尺寸 | 100%（production `userScale=1`） |
| Scheduler | legacy 与显式 v2.1 分开启动、分开 CSV，不混样 |

`Get-ComputerInfo` 的旧兼容字段返回 `Windows 10 Home China / 2009`，但
`Win32_OperatingSystem` 返回 Windows 11、build 26200；本报告采用后者并保留两者原始输出。

## 3. Build 与验证

完整 `npm run verify` 在应用沙箱内首次运行时，35 个 test files 中 34 个通过；
`desktop-position-store` 的 8 个测试因系统临时目录 `rename(tmp, target)` 被沙箱拒绝而失败。
这与 `TECH_DEBT_AUDIT_V2.md` 记录的已知执行环境限制相同。

随后在正常 Windows 权限下用同一命令重跑并通过：

- 35 / 35 test files，329 / 329 tests；
- strict TypeScript check；
- production build；
- 2 acceptance files / 3 runtime tests；
- player、默认 desktop、Special、非阿米娅、session-switch Electron/WebGL acceptance。

真实 production 路径严格使用：

```powershell
npm run spinepet -- desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建"
```

v2.1 只额外显式设置 `SPINEPET_SCHEDULER=v2.1`；未设置
`SPINEPET_DEBUG_TIMING`。`spinepet` script 自身固定先执行 build，因此无法绕开该构建步骤；
所有性能采样都在 build 结束、production Renderer ready 后开始。legacy 与 v2.1 启动后的
`dist/main/main.js` 和 `desktop-*.js` SHA-256 完全一致（`ChangedKeyFiles=0`），构建 CPU/GPU
不在样本时间范围内。

## 4. 原始数据

原始数据根目录：

`artifacts/stage4a-20261022-143236/`

Stage 4A 与 Stage 4A.1 的逐文件 SHA-256、分类和本机备份状态见
[`TECH_DEBT_STAGE4A_DATA_INDEX.md`](TECH_DEBT_STAGE4A_DATA_INDEX.md)。

关键文件：

- `verify.log`：应用沙箱内首次 verify；
- `verify-unsandboxed.log`：正常 Windows 权限下完整 PASS；
- `environment-unsandboxed.txt`：Windows、GPU、驱动、DPI、Electron 及 counter 清单；
- `production-build-sha256.txt`：完整 production build SHA-256；
- `production-legacy.log`、`production-v2.1.log`：真实 production stdout/stderr；
- `legacy-visible-autonomous/process-samples.csv`；
- `legacy-visible-autonomous/gpu-counter-samples.csv`；
- `v2.1-visible-autonomous/process-samples.csv`；
- `v2.1-visible-autonomous/gpu-counter-samples.csv`；
- `v2.1-visible-autonomous/derived-state-samples.csv`；
- `overall-comparison.csv`。

采样器自检目录保留在同一根目录中，明确标为 `sampler-self-test*`，不计入桌宠结果。

## 5. 采样方法

新增独立工具：

- `scripts/stage4a/sample-runtime.ps1`；
- `scripts/stage4a/mark-event.ps1`；
- `scripts/stage4a/summarize-runtime.ps1`；
- `scripts/stage4a/README.md`。

工具未导入 production code，也未修改 Scheduler、FullscreenDetector 或任何正式功能。

目标间隔为每 5 秒一次；Windows 全量 GPU counter 与 CIM 枚举耗时超过剩余 sleep budget 时，
实际平均 cadence 为 legacy 约 5.66 秒、v2.1 约 5.72 秒。每轮执行：

1. 从 Electron Main PID 递归枚举 Win32 process tree；
2. 记录 PID、Parent PID、进程创建时间、Windows Session ID、命令行与角色；
3. 记录 `Process.TotalProcessorTime`，计算整机归一 CPU% 与 all-core CPU%；
4. 记录 `PrivateMemorySize64`、`WorkingSet64`、Handle Count、Thread Count；
5. 读取 `\GPU Engine(*)\Utilization Percentage`；
6. 读取 `\GPU Process Memory(*)\Dedicated Usage` 与 `Shared Usage`；
7. 只接受 instance name 中明确包含 `pid_<PID>` 的 GPU 数据；
8. 原始 per-engine/per-LUID rows 与便利聚合字段同时保存。

CSV 每轮立即 append；Ctrl+C、异常退出或创建 `STOP` 文件都保留已写数据。PID 与创建时间
共同标识生命周期，未把不同 Renderer PID 合并为一个进程。

限制：

- `GpuEngineMaxPercent` 是该 PID 在同一采样点所有 engine instance 的最大值；
  `GpuEngineSumPercent` 可能超过 100，不用于本报告主结论；
- 初次 Stage 4A 报告尚未完成 LUID 映射；Stage 4A.1 已用 DXGI 确认
  `0x15260=Intel UHD`、`0x1572C=RTX 4060 Laptop`，详见第 15 章；
- 初版样本的 GPU memory counter 与 Stage 4A.1 新样本在 adapter 和驱动状态上不同；
  它们都只是该 PID 的 Windows counter 结果，不单独推断物理显存驻留；
- `WorkingSetBytes` 是总 Working Set，不是泄漏判据；Private Bytes 单独记录；
- 缺失 GPU row 保持空值，不补造 0。

## 6. 场景执行结果

| 场景 | 状态 | 实际证据 |
| --- | --- | --- |
| A. 可见空闲 | **PARTIAL / measured** | v2.1 样本中 48 个 5 秒点由 production timeline 归为 Relax；未输入。legacy 预热约 48 秒，短于建议 2 分钟，只作 provisional baseline。 |
| B. legacy 自主活动 | **PARTIAL / measured** | 真实 production 连续 85 秒，独立 CSV；legacy 不输出 behavior timeline，不能可靠把每点标成 Move/Sit/Sleep/Special。 |
| B. v2.1 自主活动 | **PASS for short baseline** | 真实 production 5 分钟：自然 Move、Relax、Special；未启用 debug timing。 |
| C. Tray 手动隐藏 | **PASS for one real hide/show cycle** | 用户各执行一次真实 Tray 隐藏/恢复；同 PID、同 Session，隐藏十分钟 GPU=0，恢复后回到可见平台。 |
| D. 50 次 Session rebuild | **PASS for controlled production stress** | 真实 `desktop` 入口与正式 transaction/activation 路径，50/50 committed，revision 1→51，窗口数恒为 1；不是 `verify-switch` 装配。 |
| E. Special | **PARTIAL / measured** | production timeline 为 `04:09 Special → 04:30 Relax`，完整约 21 秒落入 CSV；未直接捕获 BrowserWindow bounds，不能把 acceptance 的 `600×650 → 776×650 → 600×650` 当作本次 production 几何证据。 |
| E. Scale / Drag | **BLOCKED** | 未进行不受控输入注入；三档尺寸与 Drag 只有自动 acceptance，本次不记 production GUI PASS。 |
| F. Fullscreen / Tray | **BLOCKED** | 未取得真实前台 fullscreen 与 Tray GUI 控制。Fullscreen helper 在两次 production 运行中各保持一个，并在退出后全部清理。 |

v2.1 production 完整 timeline（采样结束后进程仍继续运行一段时间）：

```text
00:00 Relax
00:16 Move → 00:19 Relax
02:40 Move → 02:44 Relax
04:09 Special → 04:30 Relax
04:47 Move → 04:49 Relax
05:50 Sit → 06:34 Relax
06:52 Move → 06:56 Relax
07:17 Move → 07:18 Relax
07:29 Special → 07:50 Relax
```

性能 CSV 覆盖到约 05:03；因此第一次 Special 完整采样，Sit 只在 production log 中发生于
采样结束后，Sleep 未观察到。Sit/Sleep 性能为 **INCONCLUSIVE**。

## 7. CPU / GPU 结果

下表为每个 timestamp 聚合 Main + Renderer + GPU + utility 的 Electron process tree；
不含 sampler，也不含 fullscreen PowerShell helper。

| Scheduler | 时长 / 点数 | CPU mean | CPU P95 | CPU peak | GPU engine max mean | GPU P95 | GPU peak |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| legacy | 85 秒 / 16（CPU 15） | 2.37% | 3.03% | 3.03% | 30.09% | 32.42% | 32.42% |
| v2.1 | 297 秒 / 53（CPU 52） | 2.71% | 3.48% | 3.66% | 30.33% | 34.56% | 37.28% |

每个进程的第一点没有可计算的 CPU delta，因此 CPU 统计排除第一点；内存、GPU、Handles、
Threads 仍使用全部点。

v2.1 按 production timeline 派生分段：

| State | 5 秒点 | CPU mean / peak | GPU mean / peak | Private Bytes range |
| --- | ---: | ---: | ---: | ---: |
| Relax | 48（CPU 47） | 2.73% / 3.66% | 30.00% / 34.56% | 360.1–419.0 MiB |
| Move | 1 | 3.48% / 3.48% | 33.54% / 33.54% | 373.4 MiB |
| Special | 4 | 2.23% / 2.42% | 33.47% / 37.28% | 380.0–424.1 MiB |

Move 只有一个命中点，因为实际 Move 约 3–4 秒而采样间隔为 5 秒；不能据此建立稳定的 Move
分布。Special 有四个命中点，GPU 比 Relax 高约 3.5 percentage points，但样本量仍小。

GPU 原始归属：v2.1 的 689 条 engine rows、53 条 Dedicated rows、53 条 Shared rows
全部属于 GPU process PID 44452；其他 Electron PID 没有可归属 GPU counter 实例。

## 8. Private Bytes / Working Set / Handles / Threads 趋势

| Scheduler | Private first → last / peak | Working Set first → last / peak | Handles first → last / peak | Threads first → last / peak |
| --- | --- | --- | --- | --- |
| legacy | 405.5 → 360.6 / 406.4 MiB | 687.8 → 644.8 / 689.1 MiB | 3047 → 3036 / 3084 | 136 → 129 / 139 |
| v2.1 | 360.1 → 379.7 / 424.1 MiB | 647.2 → 667.9 / 710.5 MiB | 3047 → 3068 / 3070 | 134 → 135 / 144 |

v2.1 在 Special 附近达到 Private Bytes 峰值，结束后没有回到冷启动值，但五分钟尾值比峰值低
约 44 MiB；GPU Shared Usage 从约 99.7 MiB 到 95.6 MiB，峰值约 103.6 MiB。Handles
在窄带内波动，Threads 尾值基本回到起点。legacy 的 Private/Working Set 反而下降。

这些曲线符合缓存、V8/Chromium heap 保留和 GPU driver/resource cache 的可能表现，短样本中
没有持续近线性增长证据。

## 9. Session rebuild 与隐藏状态

### Session rebuild

**PASS for controlled production stress / no confirmed leak**。50 次切换使用真实 production
transaction/activation 路径，Session revision 1→51，50 个 old/new Renderer PID 不混合，
进程树 Private Bytes、Handles、Threads 和 GPU memory 在峰值后回到稳定平台。详见 15.7。

### 隐藏状态

**PASS for one real Tray cycle**。同一 Renderer/GPU PID 在真实 Tray 隐藏后保持存活，
Electron count=5，GPU single-engine mean 从 0.536% 降到 0；恢复后为 0.503%，角色状态未重置。
本结论来自 production GUI 实测，不是 Presence unit test 推断。

## 10. legacy 与 v2.1

- 初版样本的 30.09% vs 30.33% 是同一 Intel single-engine 路由下的历史对比；
  Stage 4A.1 在 RTX single-engine 路由下得到 legacy 0.547% vs v2.1 0.536%。两组都不支持
  Scheduler 是持续 GPU 成本的主要原因。
- Stage 4A.1 同时长样本的 Renderer CPU mean 为 legacy 0.592%、v2.1 0.704%；
  因两段自主行为组成仍不完全一致，不直接归因为 Scheduler 算法。
- v2.1 有 production timeline，可做 Relax/Move/Special 分段；legacy 缺少等价 timeline，
  不能把其短样本按行为精确分类。
- 所有模式继续使用原 Scheduler 默认/显式选择；本轮未修改默认值、profile、动画速度或内容。

## 11. 资源泄漏分析

### CONFIRMED

无。

### POTENTIAL

1. v2.1 初版五分钟的 Private Bytes/Handles 短期净增已用 50 次 rebuild 补测；
   rebuild 首/尾平台没有继续上升，故不升级为 confirmed leak。
2. Renderer Private Bytes 从约 56.7 MiB 到 71.6 MiB，峰值约 73.3 MiB；这可能是 V8、
   Chromium 或 Pixi/Spine cache 保留。没有 heap snapshot/live object 关联，不能确认泄漏。
3. `TECH_DEBT_AUDIT_V2.md` 指出的 Pixi/Application/WebGL context teardown 风险已经过 50 次
   rebuild；旧 Renderer PID 没有存活，GPU memory 与进程树资源平台化，未证实泄漏。

### 已观察到的正常释放

- legacy 与 v2.1 各自始终只有一个 Renderer PID、一个 GPU PID；
- 两次 production 退出后 Main、Renderer、GPU、两个 utility 与 fullscreen helper PID 全部消失；
- 没有测试进程残留；
- 没有把 Working Set 的短期上升单独判为泄漏。

## 12. 可能的性能瓶颈与修复建议

1. **持续透明 WebGL render/compositor submit（已定位）**：Tray hidden 和 isolated
   no-submit 都使同类 GPU counter 降为 0；动画 update 仍运行时 Renderer CPU 非零。
2. **240 Hz / DPR 1.5 可能放大持续 redraw（原因未确认）**：显示器为 240 Hz，renderer
   resolution 跟随 DPR。只作为假设，不在本轮调整 ticker、帧率、DPI 或动画速度。
3. **Special 峰值（轻度、短暂）**：Special GPU peak 37.28%，Private peak 424.1 MiB；结束后
   有回落，当前不构成泄漏或严重问题。
4. **CPU 不构成当前主要瓶颈**：Electron tree 整机 CPU mean 约 2.2–2.7%，峰值 3.66%。

建议修复：**本轮不直接改代码**。若产品目标需要降耗，下一个独立优化任务只验证
renderer ticker/render-submit seam，不与 Scheduler、FullscreenDetector 或功能重构混合。

## 13. 长期稳定性方案与实际完成量

短周期最长完整场景样本为 596 秒。4 小时实际测试已于
2026-10-22 19:09:46–23:09:51 +08:00 完成，实际 sampler elapsed 14,404.588 秒，
原始 CSV 持续落盘且无 sampler error。**本次 4 小时运行 PASS；该结论不自动外推到
8 小时或不同 GPU adapter。** 详见 15.10。

已提供可受控方案：

1. 用真实 `npm run spinepet -- desktop ...` 启动；
2. build 完成并预热至少 2 分钟；
3. 找到 Electron Main PID；
4. 运行 `sample-runtime.ps1 -IntervalSeconds 5 -DurationHours 4`；
5. 用 `mark-event.ps1` 标记 hide/show、switch、Special、scale、drag、fullscreen；
6. Ctrl+C 或创建输出目录中的 `STOP` 文件可人工停止；
7. 每次 sample 已持续落盘，异常退出保留已有 CSV；
8. 不修改电源策略，不关闭用户其他应用；
9. 测试完成后从 production 菜单退出，再核对 Main/Renderer/GPU/helper PID 全部消失；
10. 用 `summarize-runtime.ps1` 生成汇总。

建议正式长测：可见 v2.1 2 小时 + Tray hidden 2 小时；条件允许扩展到各 4 小时。期间
不要运行 build、test、游戏或其他重 GPU workload；所有人工操作用事件 marker 记录。

## 14. 下一阶段阻断项与最少人工配合

Stage 4A 完整判断仍被以下项目阻断：

1. production 三档 Scale、Drag、Special 动态 bounds 与最终恢复；
2. 真正 fullscreen hide/restore 循环；
3. 如要解释旧 30% 的触发条件，需要在 Intel UHD 被明确选中时重复同一对照。

当前最少人工配合（工具会继续自动采样）：

1. Tray 隐藏/恢复与 50 次 rebuild 已完成，不再需要用户重复操作；
2. 如要补齐 GUI 功能场景，在一次 production Special 内完成三档尺寸尝试与一次 Drag（若菜单按设计拒绝 Special 中
   Scale，记录拒绝而不是绕过）；
3. 打开一个真实 fullscreen 应用，进入/退出各 5 次；
4. 4 小时 sampler 已自动停止；用户已通过真实 Tray 执行“退出 SpinePet”，
   最终进程清理已验收。

未完成项目必须继续标记 **BLOCKED / INCONCLUSIVE**。完成以上数据前，不得把 POTENTIAL
提升为 CONFIRMED，也不得宣布 Stage 4 Frozen。

## 15. Stage 4A.1 — GPU Bottleneck Investigation

本章为 2026-10-22 的定向补测，其计数器定义、Tray 结果、50 次 rebuild 和泄漏
判断优先于本报告前文的 Stage 4A 初步推断。本轮没有修改正式功能代码、
Scheduler 默认值、production 帧率、动画速度、隐藏行为或 FullscreenDetector。

### 15.1 原始数据路径

根目录：`artifacts/stage4a1-gpu-investigation/`

- `gpu-adapter-luid-map.csv`：DXGI adapter/LUID 映射；
- `dxdiag.xml`：GPU 与驱动原始环境输出；
- `no-pet-system-baseline-final/`：无桌宠系统 GPU 十分钟基线；
- `visible-v2.1-10min-targeted/`：可见 v2.1 十分钟；
- `hidden-v2.1-10min-targeted/`：真实 Tray 隐藏十分钟；
- `restored-v2.1-10min-targeted/`：真实 Tray 恢复后十分钟；
- `visible-legacy-10min-targeted/`：可见 legacy 十分钟；
- `production-rebuild-50/` 与 `production-rebuild-50.log`：50 次真实 production Session rebuild；
- `no-render-submit-2min/`：隔离 no-continuous-render-submit 对照；
- `long-run-v2.1-4h/`：已完成的 4 小时原始 CSV 与汇总；
- `long-run-v2.1-4h-production.log`：长测 production timeline。

`visible-v2.1-10min/` 是旧的全局 wildcard 计数器方法试跑，因采集耗时导致约
16 秒 cadence，标记为 method limitation，不计入正式对照。

### 15.2 30% 指标的精确定义

原数据 `stage4a-20261022-143236/v2.1-visible-autonomous/gpu-counter-samples.csv`
共 53 个 timestamp、689 条 engine row，时间范围 14:45:13.509–14:50:10.745，有效跨度
297.236 秒。每个 timestamp 均包含 13 个 engine instance，且最大值始终为：

```text
PID 44452
LUID 0x00000000_0x00015260
phys_0 / eng_0 / engtype_3D
metric = max CookedValue among that PID's named GPU-engine instances at each timestamp
mean 30.3254%, P95 34.56%, peak 37.2798%
```

DXGI 映射确认 `0x15260` 是 **Intel UHD Graphics**，`0x1572C` 是 **NVIDIA
GeForce RTX 4060 Laptop GPU**。因此 30% 是 Electron GPU Process 在 Intel 的单个
3D engine 调度区间利用率；它既不是整张 Intel GPU 的综合百分比，也不是 NVIDIA 占用率。

Stage 4A.1 的 production 重启样本均归属 GPU Process 自身 PID，且均路由到 RTX 4060
`0x1572C / eng_0 / 3D`。物理 adapter 已变，所以本轮只对同 PID、同 LUID、
同 counter 定义的可见/隐藏/恢复做直接对照。

### 15.3 采样方法与单位校正

`sample-runtime.ps1` 现在只对当前 Electron `--type=gpu-process` PID 查询三组
PID-targeted wildcard counter，避免枚举全系统 GPU instance 拖慢 cadence：

- `\GPU Engine(pid_<PID>_*)\Utilization Percentage`：per-PID named-engine 区间百分比；
- `\GPU Process Memory(pid_<PID>_*)\Dedicated Usage`：bytes；
- `\GPU Process Memory(pid_<PID>_*)\Shared Usage`：bytes。

正式短周期样本均为 120 点，跨度约 596.2–596.3 秒，cadence 约 5.011 秒。
CPU 为 `TotalProcessorTime` 差分后再除以 32 logical processors 的整机百分比。

无桌宠系统基线使用 Windows CIM formatted GPU provider，数值为整数百分比；
production runtime 使用 `Get-Counter` `CookedValue`，保留小数。两者 provider/精度不同，
不合并成同一统计量。原始 row 全部保留，包括系统基线中的 0。

### 15.4 无桌宠系统 GPU 基线

`no-pet-system-baseline-final` 共 120 点，15:16:45.197–15:26:41.658，跨度
596.461 秒，95,160 条 raw engine row。采样时系统不是安静桌面，且本轮按约束没有关闭
用户其他应用：

| 进程 / engine | mean | P95 | peak | 活跃点 |
| --- | ---: | ---: | ---: | ---: |
| `Endfield.exe` / RTX 4060 3D | 63.95% | 89% | 96% | 119/120 |
| `Games.exe` / Intel UHD 3D | 37.40% | 42% | 47% | 120/120 |
| `Arknights.exe` / Intel UHD 3D | 17.70% | 20% | 21% | 120/120 |
| `Arknights.exe` / RTX Copy | 11.75% | 13% | 14% | 120/120 |

该样本只证明当时存在明显背景 GPU 干扰，不是“系统空载值”。production 表格使用
Electron GPU PID 定向 counter，不从这些背景数值中做不可靠的减法，也没有把背景进程
归属给 Electron。

### 15.5 可见、隐藏、恢复和 Scheduler 对照

| 场景 | 点数 / 跨度 | GPU Process CPU mean | Renderer CPU mean | max single engine mean / P95 / peak |
| --- | --- | ---: | ---: | ---: |
| v2.1 可见自主 | 120 / 596.272 s | 0.803% | 0.704% | 0.536% / 0.575% / 0.594% |
| v2.1 Tray 隐藏 | 120 / 596.301 s | 0.0166% | 0.0013% | 0 / 0 / 0 |
| v2.1 Tray 恢复 | 120 / 596.320 s | 0.829% | 0.672% | 0.503% / 0.561% / 0.574% |
| legacy 可见自主 | 120 / 596.232 s | 0.779% | 0.592% | 0.547% / 0.597% / 0.612% |
| v2.1 no continuous render submit | 24 / 115.247 s | 0.0907% | 0.322% | 0 / 0 / 0 |

Tray 隐藏由用户通过真实 Tray 完成一次，恢复也只完成一次；其余采样和核对自动化。
隐藏前后 Main PID 52260、Renderer PID 35516、GPU PID 60656 和 Helper PID 均不变，
Electron 数始终为 5，没有 Session rebuild。隐藏的正式 counter 精度下从 0.536%
降到 0，降幅 100%；恢复后回到 0.503%。Renderer Private Bytes 在隐藏期间从
75.24 MiB 降到 51.84 MiB，GPU Private Bytes 127.64→127.74 MiB。恢复后原角色状态继续，
没有重载身份。

legacy 与 v2.1 在当前 RTX 路由下的持续 GPU 成本接近（0.547% vs 0.536%），
差异远小于旧 Intel 与新 RTX 之间的 adapter 变化。因此没有证据将持续 GPU
成本归因于 Scheduler 模式。legacy 没有等价 behavior timeline，其 Relax/Move/Special 细分
仍为 **INCONCLUSIVE**；不用 v2.1 分段代替。

### 15.6 渲染频率与 GPU 占用关系

静态代码路径为：

1. Pixi `Application` 默认创建并自动启动 ticker；
2. Pixi Ticker 由 `requestAnimationFrame` 驱动；
3. `TickerPlugin` 把 `Application.render` 挂在同一 ticker 的 LOW priority；
4. production 又在 ticker 上每帧调用 `advancePet(delta)`，其内执行 Spine
   `AnimationState.update`、drag presentation、ground lock 和 placement；
5. `pet.autoUpdate=false`，因此 Spine update 与 GPU submit 是可分离的；
6. 正常每帧是一次 automatic `app.render`，其他显式 `app.render()` 主要用于启动、
   转场、尺寸/窗口事务，不是每帧的第二次绘制；
7. BrowserWindow 为 transparent/frame-less，可见时 `backgroundThrottling=false`；
8. 600×650 logical canvas 在 DPR 1.5 下是 900×975 backing pixels，使用 antialias、
   `clearBeforeRender=true`、`autoDensity=true`。

隔离对照仅在临时 profiling query 下从 Pixi ticker 移除 `app.render`，保留
`advancePet`、v2.1 Scheduler 和真实 production 装配。期间 production timeline 仍有
`Move → Relax`，Renderer CPU mean 仍为 0.322%，但 GPU engine 24/24 点均为 0。
这证明当前 GPU 计数器中的持续负载随 render/compositor submit 消失，不随动画 update
本身消失。该 profiling hook 已撤销，正常 production build 已重建，`src/` 和 `dist/`
都不再包含门控。

### 15.7 50 次真实 production Session rebuild

使用环境变量门控的临时测试驱动，从真实 `desktop` 入口调用正式
`DesktopModelSwitchTransaction`、`prepareSwitch`、`activateProductionDesktopSession`、Tray、
Presence、movement 和 v2.1 Scheduler；交替已缓存合法皮肤“默认 / 寰宇独奏”的基建模型。
这不是 `verify-switch` 专用装配。驱动完成后已撤销，并用正常 build 覆盖 `dist`。

- 50/50 committed，每次 attempts=1；
- 50 个 old Renderer PID 和 50 个 new Renderer PID 各自唯一；
- Session revision 从 1 严格递增到 51；
- 每次 commit 时 BrowserWindow 数均为 1；
- GPU Process 始终为单一 PID 54796；
- 5 秒采样实际捕获 47 个 Renderer PID；其余生命周期由 transaction log 完整记录；
- Electron process count 在交叠采样点为 5–6，末点回到 5；
- 14 条 sampler `PID disappeared during sample` 都是已提交切换后旧 Renderer 在 CIM 枚举与
  `Get-Process` 之间正常退出，与 old PID 日志对应，不是活着残留；
- root 退出后 Main、Renderer、GPU、Utility、Helper 全部消失。

78 个采样点、385.799 秒中，进程树首/尾 10 点均值为：

| 资源 | 首 10 点 | 尾 10 点 | peak |
| --- | ---: | ---: | ---: |
| Tree Private Bytes | 578.39 MiB | 559.23 MiB | 638.44 MiB |
| Tree Handles | 3662.5 | 3577.0 | 3717 |
| Tree Threads | 197.1 | 188.3 | 207 |
| GPU Process Private Bytes | 223.08 MiB（首点） | 143.03 MiB（末点） | 232.94 MiB |
| GPU Dedicated | 70.66 MiB（首点） | 70.77 MiB（末点） | 147.18 MiB |
| GPU Shared | 4.57 MiB（首点） | 4.55 MiB（末点） | 8.57 MiB |

曲线呈切换和驱动缓存峰值后的稳定平台，不是单调增长。没有存活旧 Renderer、
多余窗口、额外 GPU Process、Handle/Thread 持续累积或无法释放的 Session。

### 15.8 泄漏判断

**CONFIRMED：无。**

50 次 rebuild 已将前文“Pixi/Application/WebGL context 未显式 teardown”从纯静态风险
提升为实测对象，但 PID、窗口、GPU memory、Private Bytes、Handles 和 Threads 都没有
提供持续泄漏证据。当前观察到的短期峰值更符合正常 Chromium/V8/Pixi/GPU driver
缓存保留和旧 Renderer 异步退出。

4 小时样本中进程树 Private Bytes 首/尾 5 分钟均值为 439.38→459.28 MiB，
线性回归斜率为 -2.50 MiB/h；Handles 3681.0→3588.1，Threads 201.8→196.3。因此慢性
Private/Handle/Thread 泄漏仍未确认。Working Set 首/尾 5 分钟均值为 654.53→2189.96 MiB，
但各进程 Private Bytes、GPU Dedicated/Shared、Handles 和 Threads 没有对应的单调增长；
该现象标记为 **POTENTIAL working-set residency/accounting anomaly**，不按 Working Set 绝对值
判定泄漏。

### 15.9 最小优化位置与预计收益

如后续产品目标要求进一步降低可见桌宠 GPU 成本，最小 seam 在
`src/renderer/desktop-renderer.ts` 中 Pixi `Application` ticker 与 `app.render` 的连续提交边界，
而不是 Main process Scheduler、FullscreenDetector、动画内容或 Session lifecycle。可单独验证的
候选方向是按明确渲染节奏提交、脏区/无变化时跳帧，或与透明 compositor 协作的
小范围调整。这些都需要单独产品可接受性和动画流畅度验证，本轮不实施。

实测的上限对照是“完全移除连续 render submit”：RTX 单 engine 均值从 0.536%
降到 0，GPU Process CPU 从 0.803% 降到 0.091%。这是定位证据，不是可交付优化的
收益承诺；真实节奏调整的收益会介于 0 与该上限之间。旧 Intel 30% 路由下的收益
尚未在同 adapter 复现对照，不对其宣称预计百分比。

### 15.10 长期运行实际状态

4 小时实测已于 **2026-10-22 19:09:46–23:09:51 +08:00** 完成：

- production Main PID 35828；
- 启动时 GPU PID 47236；
- sampler launcher PID 35308；
- 5 秒目标间隔，2,875 个完整 process timestamp，原始跨度 14,399.516 秒；
- cadence mean 5.0103 s、P95 5.0204 s、max 5.0313 s；
- `events.csv` 的 sampler elapsed 为 14,404.588 秒，自动到期停止，`stopFilePresent=False`；
- 原始 process CSV 40.6 MB、GPU CSV 45.0 MB，无 `sampler-errors.log`；
- 未修改 Windows 电源策略，未关闭其他应用。

全程 Main PID 35828、Renderer PID 37048、GPU PID 47236、Helper PID 55828 均不变；
Electron process count 恒为 5，process tree count 恒为 7。production timeline 至少包含
17 次 Move、6 次 Sit、1 次 Sleep、6 次 Special 和 29 次 Relax 记录，无 runtime failure。

| 指标 | 结果 |
| --- | ---: |
| Electron tree CPU mean / P95 / peak | 1.330% / 2.132% / 2.866% |
| GPU max single engine mean / P95 / peak | 0.499% / 0.831% / 1.484% |
| Tree Private first 5 min / last 5 min / peak | 439.38 / 459.28 / 512.53 MiB |
| Tree Handles first 5 min / last 5 min / peak | 3681.0 / 3588.1 / 3757 |
| Tree Threads first 5 min / last 5 min / peak | 201.8 / 196.3 / 210 |
| GPU Dedicated first 5 min / last 5 min / peak | 70.89 / 72.32 / 81.71 MiB |
| GPU Shared first 5 min / last 5 min / peak | 4.58 / 4.99 / 5.33 MiB |

结论：**本次 4 小时运行 PASS**。没有异常退出、PID/Session 重建、额外 Renderer/GPU
Process、计数器断档、持续 Private/Handle/Thread 增长或 confirmed leak。Working Set 驻留增长
保留为 POTENTIAL，详见 15.8，不改变 PASS 为“本次运行完成且无 confirmed leak”的含义。

### 15.11 仍为 INCONCLUSIVE / BLOCKED 的结果

1. 旧 Intel UHD 30% 路由在同一应用组合下的可重复性和触发条件；
2. Relax/Move/Special 的新样本可从 v2.1 timeline 区分，但 Move 常短于 5 秒，
   单独稳定 10 分钟 Move 不符合真实自主行为；legacy 没有等价 timeline；
3. production 三档 Scale、Drag 和 Special 动态窗口 bounds 本轮未全部补测；
4. 反复真实 fullscreen hide/restore 本轮未补测；
5. 没有 WPR/GPUView call stack；由于 PID-targeted counter、Tray 和 no-submit 对照已给出
   足够的第一层定位，当前不为了追求更细指标干扰用户其他 GPU workload。

### 15.12 Stage 4A.1 判断

**B：存在明确可定位瓶颈，建议在独立优化阶段小范围验证 render-submit 策略。**

理由是：隐藏和 no-submit 对照都将 GPU counter 降为 0，已将持续负载从 Scheduler/动画
计算收敛到可见窗口的连续绘制/透明合成提交路径。当前 RTX 路由下绝对成本很低，
不构成产品开发的严重阻断；但旧 Intel 路由下的 30% 单 engine 信号真实存在且未解释
为假数据，因此不选 A。50 次 rebuild 和 4 小时长测均无 confirmed leak 或严重资源问题，
因此不选 C。

本报告不宣布 Stage 4 Frozen，不开始 Stage 4B。

### 15.13 最终清理验收

2026-10-23（Asia/Shanghai），用户通过真实 Windows Tray 选择“退出 SpinePet”后，
按 4 小时原始 CSV 中记录的 PID 和创建时间逐一验收：

| 角色 | PID | 结果 |
| --- | ---: | --- |
| Electron Main | 35828 | exited |
| Renderer | 37048 | exited |
| GPU Process | 47236 | exited |
| Utility | 40976, 54772 | exited |
| Fullscreen PowerShell Helper | 55828 | exited |
| Helper conhost | 54644 | exited |
| production launcher | 43004 | exited |
| runtime sampler | 35308 | exited |

`Get-Process` 对上述 PID 全部返回不存在；全局 `electron/powershell/pwsh` 名称复查中没有
Electron 或 Windows PowerShell 进程，仅有本次验收命令自身的短命 `pwsh` PID 28884。
Windows Scheduled Tasks 中匹配 `SpinePet|stage4a|gpu-long-run` 的任务数为 0，Codex 长测
heartbeat 也已删除。因此本轮没有残留的桌宠、Helper、sampler 或调度监控任务。

`process-samples.csv`、`gpu-counter-samples.csv`、`events.csv` 和 `summary.csv` 均保留；
`sampler-stop elapsedSeconds=14404.588 stopFilePresent=False` 与 4 小时 PASS 记录未改动。

## 16. Stage 4A Closeout 归档

2026-10-23 对 `artifacts/`、`docs/`、`scripts/` 中本阶段的全部未跟踪文件完成逐项核对：

- 正式纳入 Git：本报告、数据索引，以及 `scripts/stage4a/` 下 8 个独立采样/汇总工具；
- 保留但不纳入 Git：两个原始数据根目录、逐文件清单、本机 ZIP 及备份元数据；
- 试跑、自检和 `STOP` marker 共 44 个文件保留用于取证，但不参与正式性能结论；
- 未删除任何原始 CSV 或日志，未修改 production 源码、Scheduler 默认值或渲染逻辑。

原始数据通过窄范围 `.gitignore` 规则排除，不使用无差别 `git add -A`。四小时长测的
6 个核心文件均可读，process 与 GPU CSV 各有 2,875 个唯一采样时点；完整时间、大小、
SHA-256 和备份位置以数据索引为准。

Closeout 结论仍为 **B**。4 小时 PASS 只覆盖当前 RTX adapter 上的可见 v2.1 自主运行和
其中自然发生的状态序列；它不把三档 Scale/Drag、反复 fullscreen、旧 Intel 30% 触发条件、
legacy 精确状态分段或 WPR/GPUView call stack 自动提升为 PASS。当前没有需要立即修复的严重
性能问题或 confirmed leak；如产品目标需要进一步降耗，建议另立小范围任务验证
render-submit/透明合成边界。

Closeout 后重新执行完整 `npm run verify`：应用沙箱内仍因临时目录原子 rename 被拒绝而有
8 个已知环境性失败；随后在正常 Windows 权限下重跑同一命令，35/35 test files、329/329
tests、TypeScript check、production build，以及 runtime/player/desktop/Special/non-Amiya/
session-switch acceptance 全部通过。
