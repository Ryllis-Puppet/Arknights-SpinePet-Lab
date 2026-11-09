# T2 综合评审整改 Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans task by task. User approved all review fixes; implement inline in the existing prototype workspace.

**Goal:** 修复综合评审 F01–F09 与两项P3，保持已确认视觉及直接切换交互。

**Architecture:** 独立原型继续使用现有HTML/JS/Pixi，不接入生产IPC。将请求身份、目录派生状态和预览缓存等可测试规则收敛到小型共享模块；页面重绘通过逻辑焦点保留与菜单键盘顺序维持操作连续性。预览使用持久画布、受版本保护的异步加载和明确加载/错误状态。

**Tech Stack:** 原生JavaScript、Pixi/Spine、Node test runner、CUA浏览器。

**Spec:** docs/product/UI_REVIEW_T2_5_2026-11-06.md；用户“全部修复处理”。

## Global Constraints

- 仅修复当前原型及验证脚本，不覆盖T1.2冻结目录或用户其他未提交工作。
- 保留暖灰、档案玻璃、斜线方形预览、角色主题角标、仅角色目录、直接角色/时装切换、盒底只编号。
- 仅现有搜索、整干员安装、取消重试、启动切换和诊断；不新增产品能力。
- 1280×720 / 1152×648 / 960×540；功能正文14、辅助12，标题28/24，姓名24/22。

## Review Focus

- 取消后立即重试：旧任务不能推进新任务。
- 回到已显示模型：必须使其他在途预览请求失效。
- 首次空目录和非前缀部分成功：有效性按身份派生。
- 用户在任务运行时移动焦点/返回：不抢页、不抢有效焦点。
- 缺图/模型加载失败/重复加载：身份明确、可见恢复、无多余资源分配。

## Task 1 · 异步与状态规则

Files: `docs/product/prototypes/t2/review-core.mjs`, `prototype.js`, `scripts/design/tests/t2-review.test.mjs`。

- [x] 建立失败回归：任务隔离、目录有效性、全部Session主页标签、过期模型请求。
- [x] 实现独立任务epoch、identity派生项、主页阶段映射及完整asset promise缓存。
- [x] 原型查询/安装/切换引用上述规则；取消提交边界保留，完成不强制跳回用户离开的页面。
- [x] 跑Node回归至通过。

## Task 2 · 焦点、空态、错误与文案

Files: `prototype.js`, `dropdowns.js`, `prototype.css`。

- [x] 重绘按稳定控件身份保留焦点；繁忙暂时禁用时安排可恢复焦点且不抢用户主动导航。
- [x] 菜单Tab按正常顺序继续，Esc回触发器；触发器读出当前值。
- [x] 空目录进入已有添加页；错误关联角色、就近展示并按页面作用域结束。
- [x] 辅助中译、状态播报、回滚重试语义统一。
- [x] 简化安装列表内部编号、压缩非必要说明，保留固定进度与取消。

## Task 3 · 预览可靠性与资源

Files: `preview.js`, `preview.html`, `review-core.mjs`, `prototype.js`。

- [x] 目标请求先失效旧请求；缓存先命中再fetch/分配。
- [x] 加载失败/旧画面身份/重试可见；只有当前请求提交，过期/失败资源可释放。
- [x] 缓存资源在页面卸载时释放；保留单画布、交叠与减少动态效果。
- [x] 用可控异步loader测试A→B→A、失败后重试、缓存复用和dispose。

## Task 4 · 验证与归档

- [x] CUA走查键盘换装→等待→Tab、安装中取消/立即重试、空目录首次查询、恢复失败主页、跨页错误、预览故障与重试。
- [x] 三档尺寸和长姓名、菜单边界、紧凑安装列表检查。
- [x] 静态语法、Node回归、机械检查；更新README及逐项验收说明。

不提交或改动既有分支/工作树；本次改动均为现有独立原型内的整改。
