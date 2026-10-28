# Productization P1.2C Acceptance

确认日期：2026-10-29（Asia/Shanghai）

## 1. 范围与基线

- 开发分支：`codex/product-p1.2`。
- 稳定基线：annotated tag `product-p1.2b`，tag object 为 `4803f5bd28821a0eb3eedaa26a9e579067a38f29`，peeled commit 为 `2fa6d030ae064c1e5e9e4cfc1c1f55b1612f745e`。
- 本阶段完成 PRTS 搜索结果到资源下载、校验、Generation Store 原子提交、InstalledCatalog 刷新及用户手动启动/切换的产品闭环。
- 安装成功不会自动激活角色，也不会修改 `lastActiveModel`；只有既有真实 DesktopSession 激活成功路径会更新该 identity。
- 本阶段没有修改 Scheduler、Spine Renderer、DesktopSession 激活事务、Generation Store 磁盘契约或 SingleDesktopSessionGuard，也没有实现自动重试、自动激活、旧 generation 垃圾回收或 Windows Installer。
- 本文是工程验收记录；未创建 `product-p1.2c` tag，也未进入下一阶段。

## 2. 实现与提交

P1.2C 按下载、提交、管理中心闭环三个代码节点提交，并另有两个受控验收支持提交：

1. `0311af6df4b1e6b986f5f1d73c1fc8bd83ae27bf` — `feat(product): add cancellable download jobs`
   - 新增 Main-owned `DownloadJobCoordinator`。
   - 建立下载状态机、可信选择解析、取消、进度合并、退出协调和确定性网络中断测试。
2. `e5a595ca94d6a7dd16aab738a65ed17850d3f4ea` — `feat(product): commit downloads to generation store`
   - 新增 `ProductGenerationInstaller`。
   - 将现有 PRTS 下载管线接入调用方持有的 staging，再交给 Generation Store 校验和原子提交。
   - pointer 成功后才刷新 InstalledCatalog；失败或取消保留 last-known-good。
3. `ab4af3081ce398bcbb4aadade46cecb486ee9440` — `feat(product): complete management install flow`
   - 增加最小 install/cancel preload 与 IPC。
   - 管理中心展示下载、校验、提交、失败、重试、取消及安装完成后的手动启动/切换。
4. `2b7e0405b97e9499163871434fc8f9360a7aceba` — `test(product): add controlled download cancellation source`
   - 增加仅供真实产品验收使用的 Main-only loopback 下载源和受控流式 HTTP fixture。
5. `3e823ebd7724bbee400ebbc276c511a22e9c5ce4` — `fix(test): keep cancellation fixture deterministic`
   - 延长 fixture 生命周期并允许控制分块间隔，使真实 GUI 取消、超时及管理中心重开验收可重复执行。

验收文档使用独立提交，不与上述生产功能改动混合。

## 3. Main-owned 下载任务与状态契约

下载任务由 Main 创建和持有，Renderer 只观察 revisioned snapshot 并发送受限命令。状态如下：

- `QUEUED`
- `DOWNLOADING`
- `VERIFYING`
- `COMMITTING`
- `INSTALLED`
- `FAILED`
- `CANCELLED`

每个任务使用独立 `requestId`。安装命令只包含 `requestId`、P1.2B Main 分配的 `searchId` 和稳定 `ModelIdentity`；Main 必须从当前可信搜索结果中重新解析 exact selection。伪造、过期或不匹配的 searchId/identity、重复 requestId、同 identity 并发安装以及非法 sender 都会被拒绝。

字节进度来自真实网络流，Main 以 50 ms 合并高频进度后发布 snapshot，避免用 revision 风暴阻塞管理中心。无法可靠得知总长度时，UI 显示不确定进度，不伪造百分比。

搜索成功不会下载；下载成功不会自动启动或切换 DesktopSession。当前桌宠在下载、校验、提交、失败和取消期间保持运行。

## 4. 取消、超时与退出语义

- `AbortSignal` 从 `DownloadJobCoordinator` 透传至 package manager 和底层网络读取。
- 网络流被取消或超时时关闭读取，删除 partial 临时文件，并由 Generation Store 清理该任务尚未提交的 staging generation。
- `DOWNLOADING` 和 `VERIFYING` 可取消。
- Generation Store 发出 `COMMITTING` 边界后，pointer transaction 已进入不可取消段；UI 不再承诺取消，应用退出会等待该短事务完成。
- 退出时先拒绝新任务并取消仍可取消的任务，再沿用既有 `DesktopExitController` 统一关闭 Session、窗口和 Electron 进程。
- 管理中心关闭不取消 Main-owned 下载；重新打开后通过既有 snapshot handshake 恢复当前任务状态，不创建第二个下载任务。
- `FAILED` 与 `CANCELLED` 是不同终态。超时和网络错误不会被误报为用户取消；失败可由用户显式重试。

## 5. Generation Store 提交与 last-known-good

P1.2C 沿用 P1.2A 的 Generation Store 目录和 pointer 契约，没有建立第二套资源存储：

1. 在 `.gs/<identity-hash>/s/<generationId>` 创建独立 staging。
2. 使用现有 PRTS `downloadCharacter()` 管线把 exact trusted descriptor 的 skeleton、atlas、texture 和 manifest 写入该 staging。
3. 校验 manifest、资源 bytes/SHA-256、atlas/Spine 版本与真实 Runtime。
4. 将完整 staging 原子 rename 到 `g/<generationId>`。
5. 使用既有原子 JSON 提交更新 `committed.json`。
6. pointer 提交成功后才刷新 InstalledCatalog 并向管理中心发布 `INSTALLED`。

可见性边界仍是 `committed.json`。取消、下载失败、manifest/runtime 失败或 pointer 提交失败都不会前移旧 pointer；旧 committed generation 继续可启动，正在运行或 rollback 持有的旧 generation 也不会删除。取消后可能保留 identity 的空 `s`/`g` 结构目录，但不会保留 staging generation 内容、partial 资源或伪造的 committed pointer。

安装完成只刷新 Catalog。`lastActiveModel` 不由下载任务写入；用户随后通过既有手动启动/切换路径成功激活后，才由 P1.1C 的 Session 成功提交语义更新。激活失败和 rollback 继续沿用 P1.1B/P1.1C 行为。

## 6. IPC 与可信边界

- 只有当前 management window 的 `webContents` 可以调用安装与取消 IPC。
- preload 只暴露窄化的 install/cancel 方法，不暴露 Node 或通用 `ipcRenderer`。
- 命令对象要求精确字段集合，并对 requestId 与 stable identity 的字段、长度和字符进行校验。
- Renderer 不能提交 URL、重定向目标、本地路径、manifest 路径、generation id 或资源 hash。
- Renderer snapshot 不包含可信下载 URL、绝对本地资源路径或内部 manifest 路径。
- Main 以 `searchId + ModelIdentity` 查询当前生命周期内的可信 descriptor，再由既有 `assertPrtsUrl()`、来源白名单和重定向校验保护实际资源请求。
- 受控验收源仅在显式设置 `SPINEPET_PRODUCT_ACCEPTANCE_DOWNLOAD_BASE_URL` 时启用，只接受无凭据、无 query/hash/path 的 `http://127.0.0.1` 或 `http://[::1]` 基址；原始 descriptor 仍必须先通过 PRTS URL 安全校验。该开关不由 Renderer 设置，也不改变正常产品下载语义。

## 7. 管理中心闭环

P1.2B 的 Character → Skin → Model 目录继续作为选择入口。未安装的可信模型提供“下载”；任务进行时显示真实阶段、字节进度和在允许边界内的“取消”；失败显示明确错误并允许重试；安装成功后根据刷新后的 InstalledCatalog 显示“已安装（校验有效）”以及显式“启动”或“切换”。

管理中心不会提供虚假的后台下载、自动激活或任意 URL 安装。运行中的 DesktopSession 与“当前桌宠”区域继续独立于下载任务状态。

## 8. 确定性测试与故障覆盖

P1.2C 新增或扩展的测试覆盖：

- Main 只接受可信 searchId 与 exact ModelIdentity，拒绝伪造、过期、重复和并发任务。
- 非法 IPC sender、额外字段、URL、文件路径和不合法 identity 输入。
- 下载状态迁移、真实字节进度、50 ms snapshot 合并和 UI 显示。
- `AbortSignal` 贯穿 installer、package manager 与底层网络流。
- 本地 throttled HTTP 流的真实中断、超时和 partial 文件清理。
- 下载进入 caller-owned staging，完整校验后提交 generation。
- skeleton、atlas、texture、manifest 与 Runtime 校验失败不发布 generation。
- pointer 提交失败、提交前终止、staging 残留、损坏 pointer、路径逃逸和符号链接保护。
- COMMITTING 不再承诺取消，Exit 等待 pointer transaction 完成。
- 已有旧 generation 时新安装失败仍可准备并启动旧模型。
- 当前 DesktopSession 在安装期间不被替换或销毁。
- 安装成功只刷新 Catalog，不触发 activation 或 settings 写入。
- 管理中心关闭/重开恢复任务 snapshot，不重复执行下载。
- 安装完成后的显式手动启动/切换入口。
- P1.1B switch/rollback、P1.1C 自动恢复与 P1.2A Generation Store 回归。

这些测试使用隔离临时目录、固定 descriptor/资源和受控 loopback HTTP 服务。它们是确定性工程证据，不替代真实 PRTS 联网验收。

## 9. 最终自动验证

2026-10-29 执行完整 `npm run verify`，退出码为 0：

- Vitest：57 files / 453 tests PASS。
- strict TypeScript：PASS。
- production build：PASS。
- runtime acceptance：2 files / 4 tests PASS，其中包含真实 staging 下载恢复链路。
- Electron/WebGL player acceptance：PASS。
- 默认 desktop acceptance：PASS。
- Special desktop acceptance：PASS。
- non-Amiya desktop acceptance：PASS。
- 生产模型 switch / rollback acceptance：PASS。
- 原 CLI resolve/fetch/desktop 路径：PASS。
- Scheduler 默认值保持 `legacy`。

## 10. 真实 Windows 产品验收

### 10.1 隔离方式

- 隔离根：`.cache/p1.2c-product-acceptance`。
- 隔离 userData：`.cache/p1.2c-product-acceptance/user-data`，通过 Electron `--user-data-dir` 在入口脚本之前注入。
- 隔离资源根：`.cache/p1.2c-product-acceptance/character-packages`，通过 `SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT` 注入。
- 产品入口：真实编译产物 `electron dist/main/main.js product`。
- 真实 PRTS 成功下载与受控取消源分别记录；loopback fixture 不冒充 PRTS 联网成功。
- 日常 user settings 与已安装角色资源没有被读取、移动、删除或覆盖。

### 10.2 真实 PRTS 下载、激活与重启

1. 首次启动隔离产品，管理中心为空，Scheduler 为 `legacy`。
2. 真实联网查询“银灰”成功，返回 4 个皮肤、12 个模型。
3. 选择“银灰 / 默认 / 基建”并下载；skeleton、atlas、texture 经真实 PRTS 管线完成下载、校验和 committed generation 提交，InstalledCatalog 显示 1 个有效模型。
4. 安装完成没有自动启动。用户显式点击“启动”后，真实透明桌宠窗口出现；产品日志确认“银灰 / 默认 / 基建”、`Relax`、Spine `3.8.99`。
5. 安装本身没有写入 settings；真实激活成功后，隔离 settings 的 `lastActiveModel` 更新为 `char_172_svrash / 默认 / 默认/基建`。
6. 通过统一退出后以同一隔离根重启，银灰桌宠自动恢复，管理中心不被强制打开。
7. 第二实例只打开 primary 管理中心，没有创建第二个桌宠或重复恢复；状态为 `ACTIVE`，Catalog 有效，Scheduler 仍为 `legacy`。

### 10.3 真实取消、失败与管理中心重开

为了确定性证明真实网络流被中断和 partial 资源被清理，验收在真实 Electron 产品中使用 Main-only loopback 流式源；角色选择仍来自真实 PRTS 查询和 Main-owned descriptor。

1. 当前银灰 Session 运行期间，真实联网查询“阿米娅(医疗)”成功，返回 2 个皮肤、6 个模型。
2. 第一轮受控源已经超过 fixture 初始生命周期，实际请求得到 `ECONNREFUSED 127.0.0.1`；UI 进入 `FAILED` 并提供重试，银灰仍为 `ACTIVE`，旧 pointer 与 settings 未改变。该失败历史保留，不改写为取消成功。
3. 重启受控源后，`.skel` 82,974 bytes 与 `.atlas` 5,292 bytes 完整传输；`.png` 在 32,768 / 133,890 bytes 时由客户端取消，服务端记录 client-aborted。
4. UI 进入 `CANCELLED` 并明确显示“下载已取消，未提交任何新 generation”。相应 staging 任务内容为空，Catalog 中旧银灰 generation 仍有效、仍在运行。
5. 一次小型受控模型在管理中心关闭后完成；重开时显示已安装，但没有自动切换银灰。该轮只证明窗口关闭不会杀死 Main-owned 任务，不作为“重开时仍在下载”的证据。
6. 随后把受控源调至每块 500 ms，启动另一模型下载，在下载过程中关闭管理中心，并通过第二实例重新打开。重开 snapshot 显示 `DOWNLOADING`、58.0 KiB 和可用取消操作，银灰保持 `ACTIVE`，没有重复下载任务。
7. 该任务随后触发真实 30 秒产品超时，进入 `FAILED` 而非 `CANCELLED`；此前已提交的 3 个模型仍为有效安装，active identity 与 settings 仍是银灰。

上述受控源仅用于取消、超时、窗口重开和资源清理的故障注入；真实 PRTS 联网成功证据是第 10.2 节的银灰查询与整包下载。

### 10.4 退出与资源清理

最终通过管理中心“退出 SpinePet”进入既有 `DesktopExitController`。停止精确的 loopback fixture 并延迟复查后：

- 本项目 Electron Main、Renderer、GPU、Utility/Helper 进程：0。
- P1.2C fixture 与 acceptance Node 进程：0。
- 隔离 staging generation 内容：0。
- 已提交 pointer：3；它们来自成功完成的真实或受控安装，不包含取消/超时任务的伪提交。
- `lastActiveModel` 仍为银灰；受控安装没有自动切换或覆盖 settings。

完整 `npm run verify` 之后的宽泛工作目录进程检查曾匹配到 4 个 Node 进程；逐一核对命令行后，它们均为 Codex `cua_node` / node-repl 基础设施，不是本项目 Electron、fixture 或 acceptance 进程。因此不将它们报告为项目进程残留。

验收最初有一次使用 `Start-Process -WindowStyle Hidden` 导致管理中心不可见；在核对精确可执行文件和命令行后终止该隔离实例并以可见方式重新启动。这是验收启动方式问题，不是产品窗口或退出缺陷。本文不以截图、PID 或未采集的测试时长作为证据。

## 11. 失败、rollback 与恢复结论

| 场景 | 结果 |
| --- | --- |
| 真实 PRTS 整包下载与首次提交 | PASS；committed generation 可扫描、校验并由用户手动启动 |
| 用户在真实流式下载中取消 | PASS；网络流 client-aborted，partial/staging 清理，无 pointer 提交 |
| 网络拒绝与产品超时 | PASS；分别进入明确 FAILED，未误报取消，旧 Session/资源不受影响 |
| 管理中心关闭/重开 | PASS；Main 任务继续，snapshot 恢复，无重复任务 |
| 运行中安装另一模型 | PASS；当前银灰保持 ACTIVE，没有自动 activation |
| last-known-good | PASS；失败/取消未前移 pointer，旧 generation 可继续启动 |
| Session switch / rollback | PASS；完整 acceptance 与回归测试通过，生产事务顺序未修改 |
| P1.1C 自动恢复 | PASS；成功激活的稳定 identity 在重启后解析当前 committed generation |
| Exit 与任务交叉 | PASS；可取消阶段 abort，COMMITTING 等待完成，统一退出无项目残留 |

## 12. 已知风险与未完成事项

- 旧 generation、孤儿 finalized generation 和空 identity scaffolding 的自动垃圾回收仍延期；它们不会被 Catalog 任选为可启动模型。
- 当前下载超时固定为产品策略；慢速网络可能需要用户重试。本阶段没有后台队列、断点续传或指数退避。
- 下载任务与 searchId 只在当前 App 生命周期内有效，应用重启不会恢复未完成任务。
- PRTS 页面和 meta 结构变化仍会进入明确失败状态；本阶段不实现第二套解析器或自动修复。
- 受控验收源是 Main-only 的显式测试开关。发布/日常运行未设置该环境变量时完全禁用。
- 本阶段没有自动激活、自动安装、批量下载、下载历史、用户导入 UI、旧资源迁移、资源 GC 或 Windows Installer。

## 13. Git 状态与停止点

- 分支：`codex/product-p1.2`。
- 代码 HEAD（文档提交前）：`3e823ebd7724bbee400ebbc276c511a22e9c5ce4`。
- 验收文档将作为独立提交。
- `product-p1.2b` 及此前所有产品化和技术债冻结标签未修改。
- 本阶段完成后不自动创建 `product-p1.2c` tag，不冻结 P1.2C，不进入下一阶段，等待 owner 验收。
