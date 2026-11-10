# 审查问题逐项修复计划

> **For agentic workers:** 使用 superpowers:executing-plans 按下面顺序实施，每项先观察回归测试失败，再修改并验证。

**Goal:** 修复 2026-11-10 审查确认的九个异常路径问题。

**Architecture:** 保留现有安装、会话、音频边界，在拥有状态或资源的模块处理失败与销毁。保留用户已有修改，不批量重构或提交工作区。

**Tech Stack:** TypeScript、Electron、Vitest、Pixi/Spine。

**Spec:** [审查报告](../../audits/2026-11-10-project-review.md)

## Global Constraints

- Windows 产品入口、单桌宠会话、可信身份与原子资源提交规则保留。
- 可选资源失败不能破坏模型安装；取消必须及时传递。
- 用可执行行为测试覆盖缺陷，不用源码文本匹配代替测试。

## Review Focus

- 当前及无关外观立绘失败：有效模型仍可安装，取消仍取消。
- 图片大小/哈希正确但不可解码：拒绝提交；真实纹理仍通过。
- 位置写入及窗口关闭失败：界面状态与实际会话一致，可重试。
- 锁屏与挂起重叠、迟到音频解码：旧播放不能恢复资格或迟到起声。
- 并发请求中取消：其余请求保持间隔，取消者不访问网络。

## 执行清单

每项均执行：补失败用例 → 运行观察预期失败 → 最小实现 → 运行对应测试。最后运行完整单元、类型、构建及相关 Electron 验收。

- [x] 1. `product-generation-installer.ts` / `operator-appearance.ts`：可选图片失败不阻断模型，准备仅覆盖当前外观；测试安装结果与离线图片可用性。
- [x] 2. `validator.ts`：验证真实 PNG 可解码；测试 HTML、截断图片、真实有效图片与坏包提交被拒。
- [x] 3. `desktop-session-coordinator.ts`：切换前置异常恢复旧 session 及错误提示；测试保存失败后可再次切换。
- [x] 4. `desktop-session.ts` / `production-desktop-session-factory.ts` / coordinator：传播意外窗口关闭；测试状态清空和同角色重建。
- [x] 5. `main.ts` / factory：退出使用正式 runtime 保存 hook；测试 Special 扩窗期间保存原驻留位置。
- [x] 6. `operator-appearance.ts`：编号加载中的取消可中断当前安装等待；测试取消及共享请求不相互误取消。
- [x] 7. `voice/product-voice.ts`：分别维护锁屏与挂起资格；测试锁屏→挂起→恢复→解锁事件。
- [x] 8. `voice/audio-host.ts`：超时撤销旧播放；测试真实 renderer 的迟到解码不再起声。
- [x] 9. `fetcher.ts`：共享请求时间队列；测试并发间隔与排队取消。
- [x] 完整回归、独立复审、更新审查报告修复状态。

## 执行记录

每项失败及通过日志保留在 `.cache/project-audit/fixN-red.log` / `fixN-green.log`。第 4 项另补切换期间关闭窗口的竞态回归 `fix4-race-*`；第 5 项通过真实产品入口及隔离 userData 验证，避免只测模拟工厂接线。

Ruling: 保留当前含未提交修改的 `codex/product-p1.3b` 工作区实施，不另建或重置工作树，不自动提交 — 需要保留并修复用户当前实际代码 — 未提交变更需整体留在工作区供用户查看。

Ruling: 取消编号查询采用取消当前调用者的等待，共享请求仍在独立截止时间内继续 — 避免一个安装取消破坏其他管理页面请求 — 无调用者时可能保留最多一轮有限重试的后台请求。

Ruling: PNG 解码使用固定版本 `pngjs@7.0.0` 及类型定义，不手写解码器 — 需要检验完整压缩数据和校验和 — 增加一个运行依赖，已检查本地 30 套模型均可通过。

Ruling: npm 扫描发现原有 Electron、Vite、Vitest 等依赖安全告警，另行记录 — 尤其 Vitest 修复建议涉及大版本升级，不能将其兼容性视为已验证 — 本轮九项逻辑修复不等于依赖告警已消除。

Final: fixed PNG 解码阻塞和资源消耗边界 — 大尺寸及同轮取消测试 RED→GREEN，加入文件／像素／解压输出上限与可终止解码线程。

Final: fixed 切换目标在初始化期间关闭仍误报成功 — factory 返回 closed 的回滚测试 RED→GREEN，恢复原模型并返回 activation-failed。

Final: fixed 已取消调用者遗漏共享失败的拒绝处理 — 预先取消加共享失败测试 RED（未处理拒绝）→GREEN。

Final: Ruling: 独立复审聚焦指定修复调用链，不对整份更早的历史 diff、依赖告警或全部验收结果独立背书 — 这些结果由作者执行日志分别说明 — 不将有限复审描述为全项目所有风险已消除。

Final: 线程不继承父进程 `--input-type=module`，追加兼容性回归 RED→GREEN；最终 698/698 单元通过，check/build 通过，完整 verify 全链及更新后的 8 项运行验收通过，30 套本地模型纹理全部通过。未提交或合并工作区。
