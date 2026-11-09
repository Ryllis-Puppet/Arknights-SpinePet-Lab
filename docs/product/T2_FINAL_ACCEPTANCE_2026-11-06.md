# T2.6 RC2 最终原型验收单

日期：2026-11-06（Asia/Shanghai）。用户指令：完成整改后“进行下一步”。本步执行最终原型验收与可复核快照准备。

**当前状态：用户最终设计验收通过，T2.6 已冻结，作为正式 Electron 接入基线。** 用户于2026-11-06明确确认：“冻结 RC2，作为 T2.6 接入基线。”[冻结说明](design-baselines/t2-6-2026-11-06/README.md)与[批准清单](design-baselines/t2-6-2026-11-06/freeze.json)为当前权威记录。本步未替换正式管理窗口。

## 具体验收对象

- 标识：`T2.6-2026-11-06-RC2`。
- 目录：[待验收快照](review-candidates/t2-6-2026-11-06-rc2/README.md)。
- 预览：<http://127.0.0.1:48735/>；工作版 <http://127.0.0.1:48733/> 保留。
- 内容：35 个运行文件，约 10.8 MB；含界面、6 套现有本地 Spine 模型和 Pixi/Spine 运行库。不再依赖可变的工作版页面或 node_modules。
- [candidate.json](review-candidates/t2-6-2026-11-06-rc2/candidate.json) 保留确认前的逐文件来源、大小与 SHA-256；原件的 `approval` 为 null、状态为 awaiting-user-acceptance。当前用户批准已单独记录在 T2.6 freeze.json，历史候选清单不覆盖。

## 技术验收结果

| 项目 | 结果与证据 |
| --- | --- |
| 综合评审整改 | F01–F09 与两项 P3 已处理；逐项结果见 [整改验收](T2_REVIEW_FIXES_2026-11-06.md)。 |
| 回归 | 本轮再次运行 `node --test scripts/design/tests/t2-review.test.mjs`，15/15 通过；新增长短姓名信息一致及 iframe 提前加载回归。 |
| 快照完整性 | 35 个运行文件与来源字节及 SHA-256 一致；归档后校验。 |
| 运行 | 从快照专用服务加载首页、角色目录、详情与真实本地 Spine；不借用工作版服务的资源映射。 |
| 尺寸与键盘 | 沿用上一轮同一内容的三档 960/1152/1280 和键盘路径验证，未因制作快照重做相同测试或修改 UI。 |
| 原始冻结基线 | T1.2 index.html 保持 SHA-256 `34063f200ae860dde079f2bd66117e97a1fcaf4d225989d2e215e8c2cd20a57e`。 |
| 生产代码 | 本步未修改。现有未提交业务改动保留。 |

RC1 历史截图（保留作对照）：[首页](review-candidates/t2-6-2026-11-06/evidence/home.jpg)、[目录](review-candidates/t2-6-2026-11-06/evidence/operators.jpg)、[长姓名详情](review-candidates/t2-6-2026-11-06/evidence/angelina.jpg)、[常规详情](review-candidates/t2-6-2026-11-06/evidence/operator.jpg)。

## 用户最终确认点

- 页面和导航：主页、详情、目录、添加安装、系统页；左侧留白返回，BACK 保留英文。
- 切换：角色“选择”直接切换、时装直接换装；无 APPLY/SWITCH 二次步骤。动效连续，失败可恢复。
- 展示：方形斜线 Spine 窗、角色主题角标、框外说明、盒底仅编号；长姓名完整可读。
- 异常与任务：空目录能开始添加；无效资源明确到角色；安装中跨页可回任务；取消/重试、未知大小、安全提交文案准确。
- 接受已知展示边界：除缪尔赛思外的 E0 肖像仍缺失，显示明确占位；右侧真实 Spine 可用。

## 确认后的正式接入顺序

以下是现有功能的接入映射，不代表本步已经实施或验收：

| 顺序 | 页面与行为 | 现有正式程序依据 |
| --- | --- | --- |
| 1 | App shell、首页、角色目录、详情与直接切换 | `ProductSnapshot.session/catalog`；`spinePetProduct.activate(identity)`；沿用 `management-snapshot.ts` 的先订阅及 revision 过滤。 |
| 2 | 准确名称查询、取消、整干员安装、任务恢复、缺失项重试 | `search/cancelSearch/installCharacter/cancelInstall`；沿用可信 requestId、searchId、jobId 和 Main 所有的 characterInstall 状态。 |
| 3 | 系统诊断、退出、关闭重开、窗口尺寸 | 现有 `ProductSnapshot.app/scheduler`、requestExit、ManagementWindowController；关闭管理窗仍保留桌宠与任务。 |
| 4 | 正式 Windows 验收 | 默认 1152×648、最小 960×540 的内容窗口约束；DPI、多屏、托盘、真实网络失败、Session 回滚、资源清理。 |

生产接入需特别保持：当前身份只随真实 Session 成功结果更新；active/target/preview 分离；安装完成不自动启动；资源读取走最小且可信的现有身份边界，不能把原型任意路径读取或固定资源白名单直接当成通用方案。

不迁入生产：评审场景菜单、原型模拟定时器、固定四角色目录、模拟下载量/失败夹具。官方编号、姓名、主题色与肖像资料的覆盖范围需明确；不捏造未知角色元数据。

## 验收边界

没有将原型视为真实 PRTS/下载/安装/桌宠测试。读屏器、系统 reduced-motion、heap/GPU、Windows DPI/多屏与正式 Electron 生命周期，仍需在正式接入阶段实测。用户批准的是设计与交互基线，不代表上线就绪或无障碍认证。

RC2 已按用户确认保存为 T2.6 冻结基线；正式接入从第1阶段开始，本次冻结未实施生产接入。后续设计调整另建版本并保留冻结原件。


## RC2 · 用户批注修正

RC1 在2026-11-06最终评审中被指出长姓名首页的信息行与缪尔赛思不同。RC2 已去掉该角色特判，按实际字体宽度换行，姓名区从末行英文317.5基线向上扩展；状态349、DESKTOP OPERATOR 390、VIEW DETAILS 435的语义坐标对所有角色一致。保持既有24/22字号与32/30行距规则，不通过缩小字号或隐藏说明腾空间。

测量和截图：[960 长姓名](review-candidates/t2-6-2026-11-06-rc2/evidence/angelina-960.jpg)、[960 短姓名](review-candidates/t2-6-2026-11-06-rc2/evidence/muel-960.jpg)、[1152 长姓名](review-candidates/t2-6-2026-11-06-rc2/evidence/angelina-1152.jpg)、[1280 长姓名](review-candidates/t2-6-2026-11-06-rc2/evidence/angelina-1280.jpg)。三档实际DOM测量见快照的evidence/geometry.json，姓名和状态行之间保留正间距。

独立快照验证时另复现了 iframe 先于父模块加载时未挂载场景的问题；现在同时处理已加载和后续load两种顺序，并对同一文档仅挂载一次。保留完整姓名的可访问名称。

RC1/RC2候选快照未覆盖；用户已批准RC2为T2.6接入基线，当前冻结记录见design-baselines/t2-6-2026-11-06/。


## T2.6 冻结验证

用户确认后已保存独立冻结目录。freeze.json所列45个文件校验通过，其中35个运行文件与RC2逐字节一致；T1.2保留未变。冻结服务仅监听127.0.0.1:48736，浏览器已确认首页、详情与本地Spine正常显示。未修改正式Electron程序。
