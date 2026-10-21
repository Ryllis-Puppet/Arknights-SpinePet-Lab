# Technical Debt Convergence v2 / Stage 2 — Windows Acceptance

## 结论

- 验收日期：2026-10-21（Asia/Shanghai）
- 被测提交：`eb8d6d2416c31b482b088c841e1228d2f73b025b`
- 分支：`feature/behavior-scheduler-v2`
- A–F：全部 `PASS`
- A–F 自动化比例：`6/6 = 100%`
- 人工验收动作：无；Windows Computer Use 因浏览器 URL 可信度限制被暂停后，改用隔离 Chrome profile、真实 Win32 窗口、真实系统托盘 UI Automation 和只读窗口几何探针完成。
- Stage 2 状态：**Frozen**；项目 owner 已审核本报告并批准阶段冻结。

本报告没有使用 mock、单元测试或模拟 `fullscreen=true` 作为通过证据。Fullscreen 均来自真实 Windows 前台 Chrome 窗口，Helper 均为生产 Electron owner 创建的真实 `powershell.exe -EncodedCommand` 子进程。

## 执行前检查

| 项目 | 结果 |
| --- | --- |
| HEAD | `eb8d6d2416c31b482b088c841e1228d2f73b025b` |
| 修复提交 | `eb8d6d2 fix: recover fullscreen detector helper`，HEAD 正是该提交 |
| 分支 | `feature/behavior-scheduler-v2` |
| 初始 working tree | 仅有用户原有未跟踪文件 `docs/TECH_DEBT_AUDIT_V2.md`；未触碰 |
| Scheduler | `SPINEPET_SCHEDULER` 与 `SPINEPET_SCHEDULER_V2` 均未设置，保留生产默认 `legacy` |
| Debug | `SPINEPET_DEBUG_TIMING=1` |
| GUI 能力 | 可使用 Win32/UI Automation；浏览器 Computer Use 受 URL 安全策略限制，已使用等价真实 Windows 自动化替代 |
| 原始日志 | `.cache/stage2-windows-acceptance-20261021-201550/spinepet.stdout.log` 与 `spinepet.stderr.log` |

启动使用仓库内 Electron 生产入口 `dist/main/main.js desktop 阿米娅(医疗)`。独立测试浏览器使用本机既有 Chrome `155.0.8059.85`、`about:blank`、隔离临时 profile 和 `--start-fullscreen`；未修改用户浏览器配置，也未关闭用户已有浏览器窗口。

## 会话基线

- Electron owner PID：`36300`
- owner 创建时间：2026-10-21 20:15:50
- 首个 Helper PID：`31440`
- 首个 Helper 创建时间：2026-10-21 20:15:51
- Helper 身份检查：名称为 `powershell.exe`，`ParentProcessId=36300`，命令行包含 `-EncodedCommand`，进程存活。
- 首个有效采样：日志从 `RECOVERING` 进入 `HEALTHY`。
- 普通桌面基线：`manual=off fullscreen=off effective=NORMAL`。
- SpinePet 顶层窗口：标题 `SpinePet Desktop Preview`，逻辑尺寸 `600×650`；150% DPI 下 Win32 物理尺寸 `900×975`。

## A–F 结果

| 项目 | 结果 | 真实 GUI | 人工介入 | 核心证据 |
| --- | --- | --- | --- | --- |
| A. 普通桌面 Helper 自动恢复 | PASS | 是 | 否 | `31440 → 42208`；有效采样后 HEALTHY；owner 未重启 |
| B. 恢复后识别全屏 | PASS | 是 | 否 | Chrome PID `19112` 前台真全屏；桌宠隐藏并在退出后恢复，不抢焦点 |
| C. 全屏隐藏时终止 Helper | PASS | 是 | 否 | Chrome PID `44136` 始终前台 FULLSCREEN；`42208 → 40188`；桌宠始终隐藏 |
| D. 连续两次异常退出 | PASS | 是 | 否 | `40188 → 45344 → 17824`；最终仅一个 helper；5 秒无额外重启 |
| E. 系统托盘安全退出 | PASS | 是 | 否 | 真实托盘 `退出 SpinePet`；owner/helper 均退出；无 retry/残留 |
| F. Manual Hide 与 Fullscreen 协调 | PASS | 是 | 否 | 真实托盘隐藏；Chrome PID `45364` 真全屏；退出全屏后仍隐藏；托盘显示恢复 |

## A. 普通桌面状态下 Helper 自动恢复

- 开始：2026-10-21 20:18:35.158 +08:00
- 结束：2026-10-21 20:18:36.881 +08:00
- owner PID：`36300`
- 被终止 Helper：`31440`
- 新 Helper：`42208`
- 终止前身份：`powershell.exe`、父 PID `36300`、含 `-EncodedCommand`，全部通过。
- RECOVERING：注入后 `128 ms`
- 新 Helper 启动：注入后 `1,167 ms`
- 有效样本并返回 HEALTHY：注入后 `1,723 ms`
- owner 创建时间未变，说明主程序没有重启。
- 恢复后归属 Helper 数量：`1`

关键日志：

```text
[DND] fullscreen detector state=RECOVERING
[DND] fullscreen helper started pid=42208 ownerPid=36300
[DND] fullscreen detector state=HEALTHY
```

## B. 故障恢复后正常识别全屏

- 独立 Chrome PID：`19112`
- profile：`.cache/stage2-windows-acceptance-20261021-201550/chrome-profile`
- URL：`about:blank`
- 启动：2026-10-21 20:27:29.074 +08:00
- 全屏几何采样：2026-10-21 20:27:37.586 +08:00

真实前台窗口几何：

```text
windowBounds  = (0, 0, 1707, 1067)
monitorBounds = (0, 0, 1707, 1067)
workArea      = (0, 0, 1707, 1019)
primary=true, visible=true, minimized=false, maximized=false
```

- `windowBounds` 在 8px tolerance 内精确匹配 monitor bounds。
- 不匹配 workArea，因此不是普通最大化。
- 使用与生产 detector 相同规则得到 `FULLSCREEN`。
- 日志：`manual=off fullscreen=on effective=DND`。
- 同时采样到 SpinePet HWND `1641936` 的 `Visible=false`。

退出使用仅针对隔离测试窗口的正常 `CloseMainWindow()`：

- 关闭时间：2026-10-21 20:27:57.749 +08:00
- NORMAL：2026-10-21 20:27:59.036 +08:00
- 恢复耗时：`1,287 ms`
- SpinePet HWND 恢复 `Visible=true`
- 前台 PID：`28632`（ChatGPT），不是 owner `36300`，确认自动恢复没有抢焦点。

## C. 已全屏隐藏时终止 Helper

- 隔离 Chrome PID：`44136`
- 浏览器启动：2026-10-21 20:30:54.088 +08:00
- 故障注入：2026-10-21 20:31:06.799 +08:00
- 被终止 Helper：`42208`
- 新 Helper：`40188`
- RECOVERING：`111 ms`
- 新 Helper 启动：`1,043 ms`
- 有效样本并 HEALTHY：`1,397 ms`

注入前：

- 前台 PID：`44136`
- 几何：`(0, 0, 1707, 1067)`
- 生产分类：`FULLSCREEN`
- SpinePet：`Visible=false`

恢复后：

- 前台 PID 仍为 `44136`
- 生产分类仍为 `FULLSCREEN`
- SpinePet 仍为 `Visible=false`
- owner `36300` 存活且创建时间未变
- 新 Helper 身份通过，归属 Helper 数量为 `1`

关键日志：

```text
[DND] fullscreen detector state=RECOVERING
[DND] fullscreen helper started pid=40188 ownerPid=36300
[DND] fullscreen detector state=HEALTHY
```

退出隔离全屏窗口后，SpinePet 恢复 `Visible=true`，前台 PID 为 `28632`，没有抢焦点。工具调用本身令 detector 在日志截取基线前完成退出全屏双采样，因此该阶段以 Win32 HWND 可见性与前台 PID 为主要证据。

## D. 连续两次 Helper 异常退出

### D1

- 注入：2026-10-21 20:32:28.914 +08:00
- `40188 → 45344`
- RECOVERING：`127 ms`
- 新 Helper 启动：`1,162 ms`
- 有效采样并 HEALTHY：`1,484 ms`
- Helper 数量：`1`

### D2

- 注入：2026-10-21 20:32:32.970 +08:00
- `45344 → 17824`
- RECOVERING：`102 ms`
- 新 Helper 启动：`1,113 ms`
- 有效采样并 HEALTHY：`1,558 ms`
- Helper 数量：`1`

最终检查：

- owner `36300` 未重启。
- 旧 Helper `40188`、`45344` 均不存活。
- 最终 Helper：`17824`，身份检查通过。
- 日志恰有两次 RECOVERING、两次 helper started、两次 HEALTHY。
- 第二次恢复后稳定观察 5 秒，没有额外日志或 Helper 启动。
- 未发现旧 listener、child 或 timer 复活，也未出现无限快速重启。

## F. Manual Hide 与 Fullscreen 协调

F 在 E 前执行。

1. 2026-10-21 20:43:39.015 +08:00，通过 Windows 11 真实通知区域溢出面板中唯一名称为 `SpinePet` 的图标，打开 owner PID `36300` 的真实托盘菜单并调用 `隐藏桌宠`。
2. SpinePet HWND 变为 `Visible=false`，Helper 仍存活。
3. 启动隔离 Chrome PID `45364`；前台窗口匹配 monitor bounds、不匹配 workArea，生产分类为 `FULLSCREEN`。
4. 全屏期间 SpinePet 保持 `Visible=false`；日志进入 `fullscreen=on effective=DND`。
5. 2026-10-21 20:44:25.835 +08:00 正常关闭隔离 Chrome。
6. 前台回到 WINDOWED；SpinePet 仍为 `Visible=false`，证明 fullscreenHidden 释放没有覆盖 manualHidden。
7. 2026-10-21 20:44:44.207 +08:00，通过同一真实托盘入口调用 `显示桌宠`。
8. SpinePet 恢复 `Visible=true`，Helper 仍存活。

托盘菜单由真实 Electron owner 窗口提供，已读取到以下 UI Automation 项：

```text
SpinePet        disabled menu item
隐藏桌宠/显示桌宠 enabled menu item
退出 SpinePet   enabled menu item
```

手动显示后的前台进程属于 owner，是因为真实托盘菜单本身由 Electron owner 提供；本项不把该状态用于自动 fullscreen 恢复的无焦点判定，B 已独立验证自动恢复不抢焦点。

## E. 系统托盘安全退出

- 最终退出前状态：普通桌面、manualHidden=false、fullscreen=false、SpinePet 可见、Helper `46632` HEALTHY。
- 托盘菜单调用：2026-10-21 20:48:42.160 +08:00
- 菜单项：真实 `退出 SpinePet`
- owner `36300` 消失：2026-10-21 20:48:43.685 +08:00
- Helper `46632` 消失：2026-10-21 20:48:44.135 +08:00
- 从开始打开托盘菜单计时，owner 退出约 `3,223 ms`，Helper 退出约 `3,672 ms`。
- 退出后稳定观察：`7.2 s`

最终进程检查：

```text
OwnerAlive=false
Helper46632Alive=false
RepoElectronCount=0
ResidualOwnerChildCount=0
ResidualHelperCount=0
```

最终日志：

```text
[DND] fullscreen detector state=STOPPED
```

稳定观察期间没有新 Helper 启动，说明退出后未继续安排 retry。

## 额外验证：持续故障超过 10 秒

状态：`NOT ACHIEVED / INCONCLUSIVE`，不计入 A–F。

执行方式：

- 先通过真实托盘启用 manualHidden，并确认 SpinePet `Visible=false`。
- 保持隔离 Chrome 真全屏。
- 只针对父 PID `36300`、名称 `powershell.exe` 且含 `-EncodedCommand` 的 Helper，连续执行精确 PID 终止。

观察：

- 替换 Helper 在下一次安全身份查询和终止前已经输出有效样本并进入 HEALTHY。
- 因每次有效样本都会重置 10 秒无样本计时，本次未出现 `state=DEGRADED`。
- 日志显示多个受控 `RECOVERING → helper started → HEALTHY`，最终稳定为单一 Helper `46632`。
- 停止注入后 Helper 数量为 `1`；关闭隔离浏览器后 manualHidden 仍保持，随后通过托盘恢复显示。

因此本次结果不能证明或否定真实 DEGRADED 行为。要稳定验收该项，需要一个能在进程产生首个有效样本前阻断其 stdout/启动的系统级故障方法；本轮没有为了该可选项修改生产代码、环境 PATH 或系统配置。

## 原始证据与安全说明

- 原始日志和临时自动化脚本位于被 `.gitignore` 忽略的 `.cache/stage2-windows-acceptance-20261021-201550/`。
- Helper 每次终止前都重新检查 PID、owner 父子关系、进程名、`-EncodedCommand` 和存活状态。
- 没有通过进程名批量终止 PowerShell。
- 只关闭了使用本报告隔离 profile 创建的 Chrome 根窗口；未关闭用户既有窗口。
- 未安装软件，未修改浏览器配置，未清理真实角色缓存。
- 没有修改 Scheduler、DND、Presence、Activity Area 或角色资源逻辑。
- `stderr` 中的 `Fullscreen detector exited unexpectedly with code 4294967295` 来自本轮明确执行的真实故障注入，不是未解释的自然崩溃。

## 最终结论

A–F 的真实 Windows 验收全部通过，且所有项目均由自动化完成。可选的持续 10 秒 DEGRADED 场景未能建立无有效样本窗口，结果仍为 `INCONCLUSIVE / NOT ACHIEVED`，作为非阻断验证缺口保留，不记为 `PASS`。项目 owner 已审核本报告并批准 Stage 2 冻结。
