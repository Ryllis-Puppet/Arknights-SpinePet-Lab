# Technical Debt Convergence v2 / Stage 3 — Windows Integration Acceptance

## 结论

验收日期：2026-10-22（Asia/Shanghai）

总体结论：**FAIL — 不满足冻结条件**。

Stage 3 的自动验证、单次真实 IPC 故障注入和 Scale/Special 正常事务均通过，但真实生产入口发现一个可复现的 `DesktopSession` rebuild 失败；此外，连续 restore 失败后的 `recovery-required` 没有同 Session 的恢复出口，Main 仍持有 Special owner，窗口可能保持 expanded。真正 Windows 全屏与生产窗口真实 Drag 因 Windows Computer Use 安全层中止而未完成，不能记为 PASS。

本轮只测试和核查，没有修改 Scheduler、行为参数、Spine 动画或正式功能代码；没有创建冻结标签，没有进入 Stage 4。

## A–H 结果

| 项目 | 结果 | 证据摘要 |
| --- | --- | --- |
| A. 基线与完整 verify | **PASS** | branch `codex/technical-debt-stage3`；`6029c849`、`5abda1fd` 均为 HEAD 祖先；开始时 working tree clean；33/33 files、317/317 tests、TypeScript、build、全部 Electron/WebGL acceptance PASS。 |
| B. 生产入口三档 Scale / anchor / normal bounds | **PASS** | 真实 `desktop` 入口、`scheduler=legacy`；通过原生尺寸菜单依次选择 75% / 125% / 100%，可见角色尺寸改变且底部 ground anchor 未出现跳变。正常窗口捕获为 `600×650`；自动几何验收为 150% DPI 下 `900×975` backing pixels。 |
| C. 生产入口 Special / Interaction Bounds / Drag | **BLOCKED** | 专用 Electron acceptance 的 10 次 Special、`600×650 → 776×650 → 600×650`、+20px Drag PASS；但生产透明窗口依赖 mouse-passthrough，Computer Use 在角色命中前判定指针落在底层窗口，无法可靠注入真实 Drag。未把测试入口结果冒充生产可见验收。 |
| D. 真正 Windows 全屏隐藏与恢复 | **BLOCKED** | 已启动独立 Microsoft Edge 窗口；Computer Use 因无法可靠确认该窗口当前 URL 而强制结束本轮 GUI 输入，未执行真实 F11。没有绕过安全层。 |
| E. 不同角色/皮肤 Session rebuild | **FAIL** | 生产入口从「寰宇独奏」切换“默认”皮肤时弹出“切换未完成”；错误为 `No handler registered for 'desktop:request-auto-move'`。关闭提示后生产窗口仍在但角色不可见。专用 `verify-switch` 虽 PASS，不能覆盖该生产失败。 |
| F. Stage 3 五种 IPC 故障模式 | **PASS** | `scale-delay / expand-before / expand-after / restore-before / restore-after` 全部在真实 Electron IPC 上重跑；每项最终为 `600×650 / IDLE / idle`。after 模式先做真实 BrowserWindow mutation 再 reject。 |
| G. 连续恢复失败 / `recovery-required` | **FAIL** | 两次 restore 均失败后 Renderer FSM 回到 `IDLE`，但 Renderer transaction 为 `recovery-required`；Main Special owner 与 normal bounds 仍保留，BrowserWindow 可能仍 expanded。没有同 Session 的再次恢复或用户可见错误入口，只能依赖 dispose/rebuild/退出。 |
| H. Scheduler 双模式、退出与残留 | **PASS** | 生产 URL 明确为 `scheduler=legacy`；显式 `SPINEPET_SCHEDULER=v2.1` 的 Special/DND/10 cycles PASS，v2.1 `scale-delay` PASS。原生菜单退出记录 detector `STOPPED`；最终无目标 Electron owner、helper 或隔离 Edge 根进程残留。 |

## 1. 基线

- Branch：`codex/technical-debt-stage3`
- Transaction seam：`6029c849c8dd69df90d7a20f59ab99a3c405af3b`
- Fix：`5abda1fd91f1a5d0d5a17053be34c8abc78551b0`
- HEAD：`55acd155f415077de01b8cdd514e29f7b99012b4`
- HEAD 无 Stage 3 冻结标签。
- `src/main/scheduler-mode.ts` 相对 Stage 2 baseline 无差异。

完整 `npm run verify` 结果：

- Vitest：33 files / 317 tests PASS。
- strict TypeScript：PASS。
- production build：PASS。
- runtime acceptance：2 files / 3 tests PASS。
- player、默认 desktop、Special、非阿米娅、四段 switch acceptance：PASS。
- 阿米娅(医疗)「寰宇独奏」正常 Special：21.567s，10 cycles，`600×650 → 776×650 → 600×650`，0 runtime errors。
- 塑心「无我唯识」Special：22.100s，10 cycles，`600×650 → 600×670 → 600×650`，0 runtime errors。

## 2. 生产入口与测试入口的区别

### 生产入口

```powershell
$env:SPINEPET_DEBUG_TIMING = '1'
npm.cmd run spinepet -- desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建"
```

此入口以 `verifyOnly=false` 运行真实持久桌宠，包含 App-level tray、fullscreen helper、生产菜单、长期 Scheduler 与真实 Session rebuild。renderer URL 明确包含 `behaviorTiming=debug&scheduler=legacy`。本轮对它执行了原生尺寸菜单、皮肤切换、正常退出与进程检查。

### 测试入口

```powershell
node scripts/run-local-acceptance.mjs verify-desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建"
```

此入口以 `verifyOnly=true` 运行脚本化 acceptance，调用 `window.spineDesktop.verify*()`，自动推进动画、断言几何并自动销毁窗口。`--stage3-fault` 只允许该入口使用。它是真实 Electron IPC/BrowserWindow，不是 Vitest mock，但仍不能替代生产窗口可见性、真实鼠标与 F11 证据。

## 3. 生产窗口视觉与几何证据

- 启动角色：阿米娅(医疗) / 寰宇独奏 / 基建，Spine 3.8.99。
- 生产日志：`userScale=1`，fullscreen detector 从 `RECOVERING` 进入 `HEALTHY`。
- 使用原生菜单而非测试 API，依次选择小（75%）、大（125%）、中（100%）。角色可见尺寸对应变化；normal content 容器没有随着 Scale 改变。
- 可见捕获中角色底部基准保持在同一 ground line 附近，没有观察到缩放后的桌面位置跳跃。
- 自动几何结果提供数值交叉验证：normal logical `600×650`、DPR 1.5、backing `900×975`；100% 时 Interaction Bounds 为约 `x=221.212, y=403.486, width=157.576, height=222.514`。
- 生产窗口使用透明 mouse-passthrough；Computer Use 的输入安全检查会先看到底层 ChatGPT/Chrome HWND，因此没有成功执行生产真实 Drag。该项保留 BLOCKED，而不是用 acceptance 内部的合成 Drag 代替。

## 4. Scale / Special transaction 与故障注入

五种模式逐项独立启动真实 Electron：

| Fault mode | 结果 | 最终状态 |
| --- | --- | --- |
| `scale-delay` | PASS | Scale pending 时 Special dispatch 被阻止；完成后以 125% / `effectiveScale=0.625` 开始；`600×650 / IDLE / idle`。 |
| `expand-before` | PASS | mutation 前 reject；未启动不完整 Special；`600×650 / IDLE / idle`。 |
| `expand-after` | PASS | 真实扩窗 mutation 后 reject；立即/有界恢复成功；`600×650 / IDLE / idle`。 |
| `restore-before` | PASS | 首次 restore reject；第二次有限恢复成功；`600×650 / IDLE / idle`。 |
| `restore-after` | PASS | 已恢复 normal bounds 后 IPC reject；幂等重试成功；`600×650 / IDLE / idle`。 |

事务 ID 使用 Renderer behavior/scale revision。Main 的 guard 只允许匹配 kind + transaction ID 的 completion 释放 owner；以上成功路径中 Main 与 Renderer 都回到 idle。`npm run verify` 的 dispose/stale tests 继续验证旧 Session completion 不修改新 Session。

## 5. 生产 Session rebuild 失败现场

操作：在真实生产桌宠右键菜单中选择“皮肤 → 默认”。

实际结果：

```text
切换未完成
新桌宠启动失败，已恢复原桌宠。
Error: desktop renderer runtime errors:
Error invoking remote method 'desktop:request-auto-move':
Error: No handler registered for 'desktop:request-auto-move'
```

terminal 同时记录：

```text
Error occurred in handler for 'desktop:request-auto-move':
Error: No handler registered for 'desktop:request-auto-move'
[switch] activation-failed Error: desktop renderer runtime errors
```

关闭提示后：

- BrowserWindow 仍存在，捕获为正常 `600×650`。
- 日志重新打印旧 identity（寰宇独奏）。
- 可见窗口中未再观察到角色，不能确认“已恢复原桌宠”的视觉承诺成立。
- 随后仍可通过生产右键菜单“退出”，fullscreen detector 进入 `STOPPED`，owner/helper 均退出。

最小复现：

1. `SPINEPET_DEBUG_TIMING=1` 启动生产 `desktop` 寰宇独奏。
2. 等待窗口进入普通 IDLE/Relax。
3. 右键 → 皮肤 → 默认。
4. 观察“切换未完成”及 `desktop:request-auto-move` handler missing。

这是生产入口 FAIL；没有改代码或覆盖现场日志。

## 6. `recovery-required` 重点核查

连续 restore 失败的真实 Electron fault mode 当前不存在：已有 `restore-before/after` 都只消费一次故障，第二次恢复会成功。因此本轮用已执行的 deterministic failure test 加生产代码路径核对最终状态，未将其写成真实 Electron PASS。

两次 restore 均失败后的状态：

| 问题 | 实际结论 |
| --- | --- |
| FSM 是什么状态？ | `finishSpecial()` 记录错误后仍 dispatch `SPECIAL_COMPLETE`，Behavior FSM 回到 `IDLE`。 |
| Renderer transaction？ | `RendererSpecialWindowTransaction.state = recovery-required`，transaction ID 仍保留。 |
| Main Special owner？ | **仍持有。** Main `restore()` 只有成功后才 `clear()` / `completeSpecial()`；连续 reject 不释放 owner。 |
| BrowserWindow？ | **可能仍为 expanded 或部分 mutation 后状态。** Renderer 回到 IDLE 不等于真实窗口恢复。 |
| Scale？ | Renderer 已非 SPECIAL，可发起 Scale；但 Main guard 会以 `special-active` 拒绝，无法正常提交新 scale。 |
| 后续 Special？ | 被禁用，因为 eligibility 要求 Renderer transaction state 为 `idle`。 |
| 能否切换角色？ | FSM 已 IDLE，Renderer 会允许 prepare；成功 Session dispose/rebuild 会释放旧 Main guard。但本轮真实生产 rebuild 另有 handler race，实际切换失败。 |
| 能否退出？ | 可以。App/Session dispose 会释放 guard 并销毁窗口；本轮已验证生产菜单退出及 helper STOPPED。 |
| 是否有安全恢复出口？ | 没有同 Session 的自动/手动 restore 出口，也没有用户可见 recovery action。只有 dispose/rebuild 或退出重启。 |

结论：这是持久的 degraded/locked Session，而不是“窗口已恢复”。虽然进程退出是安全的，当前状态仍不满足正常可恢复性验收，记为 **FAIL**。

## 7. Scheduler 双模式

### legacy

- 生产 renderer URL 明确为 `scheduler=legacy`。
- 三档 Scale 使用生产菜单执行。
- production Session rebuild 暴露上述 FAIL。
- 生产真实 Drag/F11 因 GUI 安全限制 BLOCKED。

### v2.1

```powershell
$env:SPINEPET_SCHEDULER = 'v2.1'
npm.cmd run test:special
```

结果：PASS。

- 真实 Electron Special 10 cycles PASS。
- DND 取消 Auto Move、committed Special 保持、pending/grace 回归 PASS。
- 75% / 100% / 125% 与 Interaction Bounds/DPI PASS。
- 额外以 v2.1 运行 `scale-delay`：Scale pending 阻止 Special，最终 `600×650 / IDLE / idle` PASS。

没有修改生产默认 Scheduler；默认仍是 `legacy`。

## 8. 全屏与 GUI 自动化限制

为避免侵入已有 Chrome 会话，本轮独立启动 Microsoft Edge。选择该唯一新窗口后，Windows Computer Use 因无法以足够置信度确认浏览器当前 URL而强制中止 GUI 输入。按安全规则没有继续发送 F11，也没有改用用户已有浏览器。

因此以下项目仍需最少人工操作：

1. 启动生产寰宇独奏桌宠并保持普通可见。
2. 新开一个独立浏览器窗口，打开空白页，按 F11。
3. 确认桌宠隐藏；再次按 F11，确认 `showInactive()` 恢复且不抢焦点。
4. 在桌宠 Special 播放期间重复 F11 进入/退出。
5. 在 Special 角色主体上真实拖拽一次，松开后确认 normal anchor 保留。

其余失败不需要人工复核即可成立：生产 Session rebuild 已有真实可见复现，`recovery-required` 的 owner/window状态由代码与确定性失败路径确认。

## 9. 退出、残留与 Git 状态

- 第一次生产会话通过真实右键菜单退出，日志为 `[DND] fullscreen detector state=STOPPED`。
- 第二次会话在 Computer Use 中止后通过其启动 PTY 发送 SIGINT 结束。
- 精确 PID 复核：首轮 helper/owner `46480/43384`、次轮 `43844/30120` 均不再存在。
- 独立测试 Edge 根 PID `40572` 已精确关闭；未触碰用户已有 Chrome 窗口。
- 最终未发现项目 Electron owner、上述 helper 或测试 Edge 根进程残留。
- 写报告前 working tree clean；报告完成后预期仅新增本文件。

## 10. 冻结建议

Stage 3 当前不得 Frozen，至少需要：

1. 修复并重新验收真实生产入口的 `desktop:request-auto-move` Session rebuild race。
2. 明确 `recovery-required` 的同 Session 恢复策略或用户可见受控失败/重建出口；不得只把 FSM 改为 IDLE。
3. 完成真实 F11 与生产真实 Drag 的最小人工验收。

等待项目 owner 决定后续处理；本报告不启动 Stage 4。
