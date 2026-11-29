# 项目导航

整理日期：2026-11-10。本页说明当前代码职责与资料入口，便于后续维护；历史方案和验收记录保留原路径。

## 从哪里开始

| 想做什么 | 入口 |
| --- | --- |
| 启动和使用程序 | [中文使用教程](tutorials/README.md)、[README](../README.md) |
| 构建 Windows 安装包 | [0.1.0 发布记录](releases/0.1.0.md)、根目录 `electron-builder.json` |
| 了解产品目标与约束 | [PRODUCT](../PRODUCT.md) |
| 查看本轮问题与验证结果 | [代码审查记录](audits/2026-11-10-project-review.md) |
| 查看问题修复进度 | [逐项修复记录](audits/2026-11-10-fixes.md) |
| 了解产品外壳架构 | [产品架构](product/PRODUCT_P0_ARCHITECTURE.md) |
| 了解当前界面基线 | [设计基线](product/DESIGN_BASELINE.md)、[T2.6 接入](product/T2_6_PRODUCTION_INTEGRATION.md) |
| 了解语音规则与验收边界 | [语音设计](superpowers/specs/2026-11-08-character-voice-design.md)、[语音验收](product/VOICE_ACCEPTANCE.md) |
| 查看上一轮稳定性结果 | [2026-11-08 稳定性检查](product/STABILITY_AUDIT_2026-11-08.md) |

## 代码职责

| 位置 | 职责 |
| --- | --- |
| `src/main/main.ts`、`cli.ts` | Electron 进程入口、命令行与运行模式 |
| `src/main/product/` | 管理中心、搜索安装、已安装目录、资源代际存储、产品会话、设置、托盘及 IPC |
| `src/main/voice/` | 语音来源解析、下载缓存、偏好、播放、调度和桌面联动 |
| `src/main/asset-validation/` | 后台子进程中的资源与运行时校验 |
| `src/main/desktop-*.ts` | 桌宠窗口、点击拖动、位置、缩放、切换、隐藏和退出 |
| `src/main/fsm.ts`、`behavior-scheduler*.ts` | 行为状态机与不同版本的自动行为调度 |
| `src/main/prts*.ts`、`fetcher.ts`、`package-manager.ts` | PRTS 解析、网络请求与模型下载 |
| `src/main/runtime-validator.ts`、`validator.ts` | Spine 运行兼容性与包文件校验 |
| `src/renderer/` | 管理界面、桌宠、模型预览、隐藏音频页面 |
| `src/renderer/public/*preload.cjs` | 主进程与渲染页面之间的桥接接口 |
| `tests/`、`tests/acceptance/` | 单元与组件测试、真实资源及 Electron 验收 |

## 脚本与资料

- `scripts/verify-*.mjs`：专项验收；是否需要构建、素材及隔离数据目录，应查看对应脚本。
- `scripts/run-local-acceptance.mjs`：本地素材验收启动器。缺少目标素材会输出 skip，不能据此认为相应运行流程通过。
- `scripts/design/`：界面设计实验与预览工具。
- `scripts/stage4a/`：性能分析工具。
- `docs/product/`：产品规则、设计、验收和历史探索；`design-baselines/` 是冻结基线，`review-candidates/` 是评审候选，`prototypes/` 与 `experiments/` 是实验资料。
- `docs/superpowers/specs/` 与 `plans/`：按日期保留的设计和实施计划。计划中的事项不等于已经完成。
- `STATUS.md`、`DECISIONS.md`：历史阶段与决策记录；当前功能状态应结合代码和近期验收文档判断。

## 本地生成内容

`node_modules/` 是依赖，`dist/` 是构建输出，`.cache/` 是缓存和验收证据，`assets/characters/` 是下载的本地素材，`artifacts/` 含性能采集等产物。它们与源码、冻结设计资料用途不同，不应在不确认用途时批量清理。产品模式的角色包默认位于 Electron userData 下，和命令行模式的 `assets/characters/` 不是同一个目录。

## 常用检查

```powershell
npm run check
npm test
npm run build
npm run test:acceptance:runtime
```

运行验收前先构建；Electron 验收需要可用桌面环境，部分测试还需要指定本地素材。完整验收入口为 `npm run verify`，本轮实际执行范围见审查记录。
