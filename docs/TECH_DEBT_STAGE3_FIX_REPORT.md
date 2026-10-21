# Technical Debt Convergence v2 / Stage 3 修复报告

## 结论

Stage 3 的 P1-1（Scale / Special 竞态）与 P2-1（Special 异常回滚）已完成自动修复和自动验证。

- Transaction seam commit：`6029c849c8dd69df90d7a20f59ab99a3c405af3b`
- Fix commit：`5abda1fd91f1a5d0d5a17053be34c8abc78551b0`
- Branch：`codex/technical-debt-stage3`
- 状态：**Awaiting Manual Acceptance**
- 未创建 Stage 3 冻结标签，未开始 Stage 4。

## 1. 具体根因

### P1-1：Scale / Special 竞态

旧实现只把已经创建的 `scaleAnimation` 当作缩放进行中。用户选择新档位后，Renderer 先等待 `set-user-scale` IPC，收到响应后才创建插值，因此存在空窗：Scheduler 可以在 IPC 在途时启动 Special，并用旧视觉倍率计算 overflow；随后 Scale 响应又开始改变视觉倍率。Main 也只有“窗口是否已经扩展”的局部判断，没有覆盖 Scale 提交到 Renderer 视觉收敛的完整生命周期。两个进程可能各自依据过期状态提交。

### P2-1：Special 异常回滚

旧 expand/restore IPC 的 reject 主要被记录为 runtime error。expand 若已经部分修改 BrowserWindow，Renderer 仍可能缺少可靠的 normal-bounds 恢复；restore reject 后也没有有界、带事务身份的恢复流程。Behavior revision、Drag 与 Session dispose 交叉时，旧 completion 可能留下扩窗或无法收敛的 SPECIAL 状态。

## 2. 最终事务状态与提交顺序

Main 每个 `DesktopSession` 使用一个最小 guard，任意时刻只有一个窗口事务 owner：

| 当前 owner | 后到 Scale | 后到 Special | 释放条件 |
| --- | --- | --- | --- |
| 无 | 接受并提交 Main scale | 接受并保存 normal bounds | 不适用 |
| Scale | 同 ID 幂等；其他请求拒绝 | 保持待执行，不启动 | Renderer 完成/失败/取消后显式 completion，或 Session dispose |
| Special | 安全拒绝，Renderer 回读 committed scale | 同 ID 幂等；其他请求拒绝 | normal bounds 真实恢复，或 Session dispose |

Scale 的 Renderer 状态为 `pending -> transition -> finished`。pending 在 IPC 前同步建立；两个阶段都阻止 Special。Special 的 Renderer 状态为 `idle -> expanding -> expanded -> restoring -> idle`，异常时可以进入 `recovery-required`，dispose 后为 `disposed`。单调 revision、transaction ID 和 Session 生命周期共同阻止迟到响应提交。

## 3. Main / Renderer 职责

Main：

- 继续作为 committed `userScale` 的唯一 owner。
- 决定 Scale 与 Special 的跨 IPC 提交顺序。
- 在 Special mutation 前保存真实 normal content/window bounds。
- 对实际 BrowserWindow mutation 执行 expand、restore 与立即回滚。
- 只有正确 transaction ID 才能释放 owner；dispose 后不再调用已销毁窗口。

Renderer：

- 在发送 scale IPC 前同步标记 pending，并管理视觉插值生命周期。
- 用 revision/Session 校验拒绝 stale response；失败后从 Main snapshot 重新同步视觉 target。
- 在 eligibility、legacy gate、v2.1 scheduler context 和实际 dispatch 四层阻止缩放期间启动 Special。
- 只有 expand 成功且 behavior revision 有效才启动 Special 动画和 completion。
- 对 restore 执行最多两次恢复，并在每次前后校验 Drag placement revision。

## 4. 异常回滚流程

### Expand

1. Main 获取 Special owner，保存 normal bounds。
2. mutation 前 reject：Renderer 不启动动画，调用同一 transaction restore；窗口保持 normal。
3. mutation 后 reject：Main 先尝试用保存的 normal bounds 立即恢复。
4. 立即恢复也失败：Main 保留 transaction 和 normal bounds，Renderer 再执行最多两次 restore。
5. response 到达时 revision/Session 已失效：不启动动画，并走相同恢复路径。

### Restore

1. completion 等待现有 Drag 结束，再捕获 placement marker。
2. Main 依据同一 transaction 的 normal bounds 恢复窗口。
3. IPC reject 或部分变化：保留 transaction，Renderer 有界重试。
4. 响应期间发生 Drag：marker 失效，重新尝试，normal bounds 已随实际 content move 平移，不覆盖新桌面锚点。
5. 两次仍失败：进入 `recovery-required`，保留可诊断错误，退出不可操作的 SPECIAL 行为；不无限重试、不谎报恢复。
6. Session dispose：invalidate Renderer transaction，Main dispose guard；不再操作已销毁窗口。

## 5. 隔离的真实 Electron IPC 故障注入

入口只允许 acceptance 命令，未加入正式用户菜单：

```powershell
npm.cmd run build --silent
node scripts/run-local-acceptance.mjs verify-desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建" --stage3-fault scale-delay
node scripts/run-local-acceptance.mjs verify-desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建" --stage3-fault expand-before
node scripts/run-local-acceptance.mjs verify-desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建" --stage3-fault expand-after
node scripts/run-local-acceptance.mjs verify-desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建" --stage3-fault restore-before
node scripts/run-local-acceptance.mjs verify-desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建" --stage3-fault restore-after
```

五种模式均在真实 Electron main/renderer IPC 上通过。`expand-after` 与 `restore-after` 会先实际调用 BrowserWindow mutation 再拒绝响应，不是纯单元 mock。每项最终断言为 normal content `600×650`、Behavior `IDLE`、transaction `idle`。`scale-delay` 还验证了 IPC 在途时 Special 被阻止，最终 125% scale 生效后才按 `effectiveScale=0.625` 计算并启动 Special。

## 6. 新增测试与验证结果

新增 21 项 deterministic test，使用 deferred Promise、受控 port/clock 与明确 revision，不依赖增加 sleep 碰运气：

- Main guard：Scale/Special 两种相反顺序、stale completion、dispose。
- Main Special controller：expand mutation 前/后失败、立即回滚失败、restore reject、stale transaction、dispose。
- Renderer：IPC 前 pending、active transition、reject 清理、stale scale response、dispose、expand revision 失效、restore 有界恢复、无法恢复、Drag 交叉、旧 Session completion。
- CLI：故障注入参数只作为显式 acceptance 输入解析。

最终 Windows `npm run verify`：

- Vitest：33 files / 317 tests PASS。
- strict TypeScript：PASS。
- production build：PASS。
- runtime acceptance：2 files / 3 tests PASS。
- Electron/WebGL：player、默认 desktop、Special、非阿米娅与四段 session-switch PASS。
- 正常 Special acceptance：21.567s 原动画、75%/100%/125%、Drag、连续 10 次动态扩窗/恢复、150% DPI、0 runtime error PASS。
- 显式 `SPINEPET_SCHEDULER=v2.1` Special acceptance：timeline、DND pending/grace、连续 10 次 Special、0 runtime error PASS。

## 7. 正常行为是否改变

未改变正常产品行为。以下内容保持原设计：

- 生产默认 Scheduler 仍为 `legacy`；v2.1 三 lane 与所有时间参数未改。
- 75% / 100% / 125% 档位及约 200ms 插值体验未改。
- Special Spine 动画、播放速度、动态 overflow、ground/world anchor 未改。
- Special 期间 Drag、Drag 后延迟恢复、Interact/Sit/Sleep Click Policy 未改。
- DND pending/grace、Activity Area、Manual Hide/Fullscreen Presence 未改。
- DesktopSession 单实例、角色/皮肤切换、150% DPI、capability-driven 行为未改。

本阶段只增加异常事务的互斥、身份校验与回滚。

## 8. 提交

1. `6029c849c8dd69df90d7a20f59ab99a3c405af3b` — `refactor: add desktop window transaction guard`
2. `5abda1fd91f1a5d0d5a17053be34c8abc78551b0` — `fix: coordinate scale and special window recovery`

本报告与阶段状态将由独立文档提交记录。

## 9. Git working tree

代码提交后 working tree clean。编写本报告和状态文档时仅包含 `STATUS.md`、`DECISIONS.md` 与本文件的预期文档变更；文档提交后再次检查 clean。

## 10. Windows 人工验收步骤

自动化已经覆盖真实 Electron IPC、BrowserWindow mutation 和隐藏 acceptance 窗口；以下是仍需项目 owner 在可见桌宠上观察并确认的项目，不能由自动结果冒充人工 PASS：

1. 以默认 `legacy` 和 `SPINEPET_DEBUG_TIMING=1` 启动阿米娅(医疗)「寰宇独奏」基建模型。
2. 依次选择 75% / 100% / 125%，确认普通插值、ground anchor、Interaction Bounds 与窗口位置无跳变。
3. 在缩放请求/插值期间等待或触发 Special，确认 Special 延后到最终倍率后开始，无裁切、无位置跳变。
4. Special 播放期间真实 Drag，分别覆盖 Drag 先结束和动画先结束；确认恢复到拖拽后的 normal anchor。
5. 连续观察至少 10 次 Special，确认每次从 normal 动态扩窗并恢复，无残留扩窗。
6. Special 播放期间进入并退出真实 Windows 全屏，确认 hide/show、动画恢复、DND 与窗口事务正常。
7. 快速切换至少两个具有不同 capability 的角色/皮肤，确认旧 completion 不复活，新 Session 的 scale 与窗口均正确。
8. 显式设置 `SPINEPET_SCHEDULER=v2.1` 重复关键 Special、DND pending 与解除 grace 观察，确认 v2.1 无回归。

人工确认前，Stage 3 保持 **Awaiting Manual Acceptance**。
