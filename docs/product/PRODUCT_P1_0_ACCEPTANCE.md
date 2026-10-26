# Productization P1.0 验收报告

日期：2026-10-26  
分支：`codex/product-p1.0`  
冻结基线：`eb5ede8aa5eef9176c9894ee5088c0e23d3197cd`（`debt-convergence-v2-final`）

## 1. 交付结论

P1.0 最小应用外壳通过自动化验证和真实 Windows GUI 验收，可以作为后续产品切片的应用级生命周期基础。

本切片只建立产品模式入口、管理中心、应用状态、设置存储、单实例锁、IPC 与 App-level Tray。产品模式未创建 `DesktopSession`，未进入角色搜索、下载、安装、切换或资源 generation store 实现。

## 2. 提交边界

| 提交 | 内容 |
| --- | --- |
| `02edf11` | 按 owner 决策修订并批准 P0 产品化设计文档 |
| `259d251` | P1.0 产品应用外壳、测试与产品模式说明 |

验收报告单独提交，便于独立回滚。

冻结 tag 未修改；P1.0 分支从 `debt-convergence-v2-final` 指向的稳定提交建立。

## 3. 自动化验证

### 3.1 P1.0 定向测试

- 8 个测试文件通过。
- 14 个 P1.0 测试通过。
- 覆盖：
  - settings 缺失、损坏与原子替换；
  - snapshot revision、订阅与取消订阅生命周期；
  - 管理窗口创建、关闭与重新打开；
  - 关闭管理窗口不退出应用；
  - 无 `DesktopSession` 时 Tray 仍存在；
  - Tray 重新打开管理中心；
  - 单实例锁和二次启动聚焦；
  - IPC sender 授权与输入验证。

### 3.2 完整验证

执行：`npm run verify`

结果：通过。

- Vitest：43 个测试文件、353 个测试全部通过。
- strict TypeScript：通过。
- Vite/Electron build：通过。
- acceptance runtime：2 个测试文件、3 个测试通过。
- player 验证：通过。
- 默认 desktop acceptance：通过。
- Special Amiya：连续 10 轮通过。
- 非 Amiya：连续 10 轮通过。
- 角色/皮肤切换序列通过：
  `Amiya default -> Cello skin -> Amiya default -> Texas default -> Amiya special`。
- switch acceptance 最终确认：稳定 identity、单 session、125% scale、capability refresh 和 rollback transaction 均通过。

首次在受限 sandbox 中运行完整测试时，既有 desktop-position 临时目录 rename 出现 Windows `EPERM`。在普通 Windows 执行环境重跑完整 `npm run verify` 后全部通过，因此该失败归类为 sandbox 文件系统限制，不是产品代码回归。

## 4. 真实 Windows GUI 验收

执行入口：`npm run product`

| 步骤 | 观察结果 | 结论 |
| --- | --- | --- |
| 启动产品模式 | 出现普通非透明的“SpinePet 管理中心”窗口 | 通过 |
| 检查空状态 | 显示 App `READY`、Session `NONE`、Scheduler `legacy`、首次启动默认设置与 revision | 通过 |
| 关闭管理中心 | 窗口关闭，产品主进程继续运行，Tray 图标保留 | 通过 |
| Tray 重新打开 | 单击 SpinePet Tray 图标后重新创建管理中心窗口 | 通过 |
| 重复启动 | 第二次产品命令退出码为 0；仍只有 1 个产品 Main 进程和 1 个管理窗口，并聚焦既有窗口 | 通过 |
| Tray 正常退出 | 右键 Tray 图标，菜单显示“打开管理中心”和“退出 SpinePet”；点击“退出 SpinePet”后产品命令退出码为 0 | 通过 |
| 残留检查 | 仓库路径对应的 Electron 进程为 0；原产品 Main PID 的残留子进程为 0 | 通过 |

二次启动阶段的进程快照为：1 个产品 Main、3 个 Electron 子进程（GPU、Network Service、Renderer）。重复启动完成后产品 Main 数量仍为 1。产品模式未创建 fullscreen helper 或 `DesktopSession`。

第二实例尝试共享 Electron user-data GPU cache 时输出过 `Unable to create cache` 警告，但第二实例按单实例锁退出，主实例和管理窗口保持正常，验收结果不受影响。后续若产品日志需要完全无噪声，可单独评估在获取锁之前避免初始化次实例 GPU/cache；不在 P1.0 扩围处理。

## 5. 安全与生命周期检查

- 管理窗口启用 `contextIsolation` 和 sandbox，禁用 renderer Node integration。
- management preload 独立于现有桌宠 preload。
- IPC 只接受当前管理窗口 `webContents` sender；请求 payload 经过运行时校验。
- snapshot 使用单调递增 revision；renderer 采用先订阅、缓冲事件、再获取 snapshot 的握手，避免首次同步竞态。
- 管理窗口的 close 只销毁窗口引用，不触发 `app.quit()`。
- Tray 生命周期属于 `ProductApplication`，在无 Session 时也保持可用。
- 正常退出路径先进入 `EXITING`，释放 IPC、二次启动监听、窗口与 Tray，再调用 Electron quit。
- 原 `desktop` 命令和 CLI 桌宠入口保持原运行语义。

## 6. 明确未实现

以下内容仍按 P0 边界留给后续切片，本轮未开始：

- `DesktopSession` 创建、恢复、rebuild 与角色/皮肤切换；
- PRTS 准确名称搜索、可信 `searchId`、下载、安装和校验 UI；
- generation + committed pointer 资源存储改造及故障注入验收；
- 旧 `assets/characters` 角色包显式导入；
- `userScale` 持久化；
- Scheduler 控制、DND 或 Activity Area 算法改造；
- 多桌宠、AI 行为生成、复杂动态预览和新动画资产生成管线；
- Windows installer。

## 7. 结论与下一步门槛

P1.0 验收通过。后续工作必须等待 owner 确认，不自动进入 P1.1、角色下载或新的技术债治理。
