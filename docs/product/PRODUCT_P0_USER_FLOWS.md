# SpinePet Product P0 User Flows

> 状态：方案草案，等待 owner 确认。界面文案为 P0 建议，不是已实现功能。

## 1. 界面模型

管理中心建议保持三块主区域，不在 P0 内嵌实时 Spine 预览：

1. **我的角色**：已安装角色、皮肤、模型、校验状态和“启动/切换”操作。
2. **添加角色**：输入准确 PRTS 角色名，展示解析到的皮肤/模型并下载。
3. **当前桌宠**：当前角色、Session 状态、显示/隐藏、尺寸、手动 DND、Activity Area，以及只读 Scheduler 模式。

全局区域：

- 顶部状态条：`未启动 / 启动中 / 运行中 / 切换中 / 退出中`。
- 任务区：当前下载阶段、文件计数、取消、重试。
- 非阻塞通知：成功和可恢复失败。
- 阻塞错误面板：当前角色无法恢复、active 与 rollback 同时失败等需要用户处理的情况。

## 2. 状态词汇

### 2.1 统一生命周期状态

`PRODUCT_P0_ARCHITECTURE.md` 与本文共同使用以下两条正交状态轴，不再把 Session 状态混入 App Phase。

| App Phase | 含义 | 允许的主要操作 |
| --- | --- | --- |
| `BOOTING` | Electron ready 后读取 settings、扫描 installed catalog。 | 无，显示启动进度。 |
| `READY` | App、Tray 和 Main 状态仓库正常运行。 | 能否控制桌宠由 Session Phase 决定。 |
| `DEGRADED` | 恢复、激活和 rollback 等出现需要用户处理的受控失败。 | 查看详情、重试、选择其他角色、退出。 |
| `EXITING` | 停止任务并清理。 | 不接受新操作。 |

| Session Phase | 含义 | 允许的主要操作 |
| --- | --- | --- |
| `NONE` | 没有 DesktopSession。 | 搜索、下载、启动已安装模型。 |
| `ACTIVATING` | 正在创建首个 DesktopSession。 | 只显示进度，拒绝重复启动。 |
| `ACTIVE` | 单个 DesktopSession 正常运行。 | 控制桌宠、下载其他模型、发起切换。 |
| `SWITCH_PREPARING` | 旧 Session 暂停自动行为，准备新模型。 | 取消仅在 prepare 阶段可用；其他切换被拒绝。 |
| `SWITCH_ACTIVATING` | 旧 Session 已释放，正在创建新 Session。 | 只显示状态，避免重复命令。 |
| `ROLLING_BACK` | 新 Session 激活失败，正在恢复旧 Session。 | 只显示状态。 |
| `ERROR` | Session 无法继续，需要用户处理。 | 重试、选择其他角色或退出。 |

### 2.2 资源状态

| 状态 | 含义 |
| --- | --- |
| `NOT_INSTALLED` | 远端目录存在，本地没有有效包。 |
| `INSTALLING` | 有唯一 job 正在使用现有管线下载/校验。 |
| `INSTALLED_VALID` | manifest 和文件校验通过，可启动。 |
| `INSTALLED_INVALID` | 找到本地目录，但 manifest/文件/runtime 不可用。 |
| `INSTALL_FAILED` | 本次 job 失败；保留错误和重试入口。 |

## 3. 通用交互规则

- UI 中角色/皮肤/模型的显示名可以本地化，但命令和持久化始终携带稳定 `ModelIdentity`。
- 所有会改变状态的请求都有 `requestId`；按钮在对应请求完成前禁用，重复响应不得覆盖较新的快照。
- Main 是唯一真值源。管理中心打开或重开时先同步注册事件监听并缓冲事件，再读取完整 snapshot，最后按 revision 应用 snapshot 和缓冲事件；此后只接受更大 revision。不得采用“先读取、后订阅”的有丢更新竞态顺序。
- 搜索是“按准确 PRTS 角色名解析”，输入框和空结果文案不得暗示模糊联想。
- 下载完成不自动切换，除非用户从首次启动流程明确选择“下载并启动”。即使如此，也只有校验完成后才进入 Session 激活。
- 切换被 `drag/interact/special` 阻止时不排队偷偷执行；向用户解释原因并让用户稍后重试。
- 当前桌宠存在时，任何搜索、下载或校验失败都不销毁它。
- 错误提示包含简短说明、可执行动作和可展开的技术详情；不把原始 stack 作为唯一反馈。

## 4. A — 首次启动，无已保存角色

### 前置条件

- `product-settings.json` 不存在，或没有 `lastActiveModel`。
- installed catalog 可能为空，也可能已有有效包。

| 阶段 | 用户操作 | 应用状态 | 成功结果 | 失败反馈 |
| --- | --- | --- | --- | --- |
| 启动 | 启动 SpinePet。 | App=`BOOTING`、Session=`NONE`；创建 app-level Tray 和管理中心；扫描本地 manifest。首次启动总是打开管理中心。 | App=`READY`、Session=`NONE`。 | settings 损坏：显示“设置已重置，角色资源未删除”；catalog 单项损坏不阻止窗口打开。 |
| 有已安装模型 | 在“我的角色”选择模型，点击“启动桌宠”。 | Session=`ACTIVATING`。 | App=`READY`、Session=`ACTIVE`，保存 last-active identity。 | 校验失败：标为“需要修复”，Session 回到 `NONE`。 |
| 无已安装模型 | 点击“添加角色”，输入准确 PRTS 角色名。 | 进入流程 D。 | 下载并校验后可点击“启动桌宠”。 | PRTS 不可达/角色不存在：留在空状态，显示重试和修改名称。 |

验收重点：不能因为 CLI 默认值而自动寻找或下载“阿米娅(医疗)”；关闭空态管理中心后 App 仍可由 Tray 重开。

## 5. B — 恢复上次角色

### 前置条件

- settings 中有上次成功激活的稳定 identity。

| 阶段 | 用户操作 | 应用状态 | 成功结果 | 失败反馈 |
| --- | --- | --- | --- | --- |
| 启动恢复 | 用户启动应用，无需额外点击。 | App=`BOOTING`、Session=`ACTIVATING`；读取 settings 并重新校验包。 | App=`READY`、Session=`ACTIVE`；恢复成功时默认不强制弹出管理中心。 | identity 不存在：App=`DEGRADED`、Session=`NONE`，自动打开管理中心并显示“上次角色未安装”。 |
| 包损坏 | 无。 | Session=`ERROR`，不创建损坏 Session；管理中心和 Tray 保持可用。 | 用户修复后可恢复到 `NONE` 或重新激活。 | 自动打开管理中心，提供“修复资源”“选择其他角色”“查看详情”。 |
| 激活失败 | 无。 | App=`DEGRADED`、Session=`ERROR`，确保没有半活动 Session。 | 用户可重试或选择其他角色。 | 自动打开管理中心；不循环重启，不覆盖 last-active identity。 |

P0 推荐默认自动恢复；若首次 UI 尚未 ready，恢复状态仍由 snapshot 呈现。自动恢复不能自动访问网络，只有用户点击“修复资源”才启动下载。

## 6. C — 选择已安装角色并启动

### 前置条件

- App=`READY`、Session=`NONE`，installed catalog 至少有一个 `INSTALLED_VALID` 模型。

| 阶段 | 用户操作 | 应用状态 | 成功结果 | 失败反馈 |
| --- | --- | --- | --- | --- |
| 选择 | 在“我的角色”展开角色和皮肤，选择模型。 | UI 根据 snapshot 显示 capability 和最近验证状态。 | “启动桌宠”可用。 | invalid 项只显示“修复”，启动按钮禁用。 |
| 启动 | 点击“启动桌宠”。 | Session=`ACTIVATING`；取得 SingleDesktopSessionGuard lease，创建透明窗口并按生产顺序安装 handler/boot renderer。 | 桌宠显示，Session=`ACTIVE`；last-active identity 原子保存。 | 创建/renderer 失败：abort pending Session，Session=`ERROR`，显示“启动失败”和重试。 |

若已有 active Session，同一操作按流程 F 的切换处理，而不是创建第二只桌宠。

## 7. D — 搜索和添加未安装角色

### 前置条件

- 管理中心可用；是否已有 active Session 不影响搜索和下载。

| 阶段 | 用户操作 | 应用状态 | 成功结果 | 失败反馈 |
| --- | --- | --- | --- | --- |
| 搜索 | 输入准确 PRTS 角色中文名，点击“查找”。 | 创建 search request；通过现有角色页解析和 meta hydration 获取 Character → Skin → Model。 | 显示角色、皮肤和模型目录；已安装项带状态。 | 输入为空：本地校验；页面无 `#spine-root`/角色不存在：显示“未找到可用 Spine 模型”；网络错误可重试。 |
| 选择 | 选择一个皮肤/模型，点击“下载”。 | 为 stable identity 创建唯一 install job；同 identity 的重复按钮禁用。 | 进入阶段进度。 | 无可用模型时说明该皮肤不支持，不猜测文件名。 |
| 下载 | 可观察 `解析目录 → 检查缓存 → 下载 skeleton/atlas/纹理 → runtime 检查 → 校验 → 提交`。可点击取消。 | 安装请求携带 Main 生成的 `searchId` 和 identity；Main 验证该 identity 确实属于该搜索结果后才调用现有管线。 | 目标成为 `INSTALLED_VALID`，catalog 更新；提供“启动/切换到此角色”。 | token 失效或 identity 不匹配：拒绝请求并要求重新搜索；其他错误见流程 E。 |
| 启动 | 点击“启动”或首次流程中的“下载并启动”。 | 无 active 时激活；有 active 时进入切换事务。 | 新角色成为 active；提交 last-active identity。 | busy/activation/rollback 反馈按流程 F。 |

P0 不展示实时 Spine 预览。可以展示名称、模型类型、文件数量、验证结果和 capability 摘要。

## 8. E — 下载失败、资源校验失败

### E1. 下载失败

| 用户操作 | 应用状态 | 成功结果 | 失败反馈 |
| --- | --- | --- | --- |
| 下载过程中网络断开、HTTP 失败、磁盘写入失败，或用户取消。 | job 进入 `FAILED` 或 `CANCELLED`；停止后续阶段；清理本 job 临时文件；不修改 active identity。 | 用户点击“重试”后创建新 requestId/job；已校验缓存可复用。 | 分别显示“网络请求失败”“PRTS 返回错误”“磁盘写入失败”“已取消”；提供重试或详情。 |

要求：失败 job 不得让上一个 `INSTALLED_VALID` 代际失效。若目标以前未安装，不能遗留为可启动项。

### E2. 资源校验失败

| 用户操作 | 应用状态 | 成功结果 | 失败反馈 |
| --- | --- | --- | --- |
| 下载完成后等待校验。 | 执行现有 SHA-256、atlas pages、Spine version、runtime/capability 检查。 | 全部通过才原子提交安装代际并更新 catalog。 | 标为 `INSTALLED_INVALID` 或本次 `INSTALL_FAILED`；显示具体类别，如“纹理缺失”“SHA-256 不符”“不是 Spine 3.8”“runtime 加载失败”。 |
| 点击“重新下载”。 | 新 job 忽略不可信 manifest，复用可验证缓存并重建。 | 校验通过后成为可启动项。 | 再次失败保持旧桌宠和 last-active identity，提供详情。 |

### E3. 错误严重度

- **非阻塞**：搜索/下载/校验失败，但当前桌宠仍运行。
- **阻塞目标操作**：目标模型不能启动，但管理中心其他操作可用。
- **受控致命**：新 Session 激活和旧 Session rollback 都失败。显示必须退出/重启，随后走统一 exit controller；不得伪装为已恢复。

## 9. F — 角色与皮肤切换

### 前置条件

- App=`READY`、Session=`ACTIVE`。
- 目标可以是已安装有效模型，也可以是刚解析的未安装模型。

| 阶段 | 用户操作 | 应用状态 | 成功结果 | 失败反馈 |
| --- | --- | --- | --- | --- |
| 请求 | 在管理中心选择不同角色/皮肤/模型，点击“切换”。 | 检查 identity；若与当前相同则 no-op。 | 进入 readiness。 | 另一个切换进行中：显示“切换正在进行”。 |
| Readiness | 无额外操作。 | 调用现有 `beginSwitch()`；暂停新的自动行为。 | 安全状态进入 prepare。 | Drag/Interact/Special 中：立即拒绝，解释原因，不排队。 |
| Prepare | 若未安装则先下载；已安装则重新校验并准备 runtime。 | Session=`SWITCH_PREPARING`；旧桌宠保持可见。 | prepared model 可激活。 | prepare 失败：`cancelSwitch()`，Session 回到 `ACTIVE`。 |
| Commit | 无。 | Session=`SWITCH_ACTIVATING`；保存旧 placement、dispose 旧 Session、创建新 Session。 | Session=`ACTIVE`，更新 snapshot 和 last-active identity。 | activation 失败：Session=`ROLLING_BACK`，自动恢复旧 generation。 |
| Rollback | 无。 | Session=`ROLLING_BACK`。 | 旧桌宠恢复为 `ACTIVE`；last-active identity 不变。 | rollback 也失败：App=`DEGRADED`、Session=`ERROR`，显示受控致命错误并提供退出。 |

皮肤切换和角色切换走同一事务，不在 renderer 内热替换 skeleton。

## 10. G — 关闭管理中心但保留桌宠

| 用户操作 | 应用状态 | 成功结果 | 失败反馈 |
| --- | --- | --- | --- |
| 点击管理中心关闭按钮。 | 关闭或隐藏 management `BrowserWindow`；不调用 app exit；不释放 DesktopSession；Tray 仍在。 | 桌宠行为、位置、DND、Activity Area、下载 job 均继续；Tray 菜单显示“打开管理中心”。 | 若管理中心关闭事件处理异常，写日志但不得销毁桌宠。 |

若关闭时有下载任务，任务默认继续，并通过 Tray/桌面通知在终态提示；P0 不要求系统通知，可只在重开后的任务区显示结果。

## 11. H — 从 Tray 重新打开管理中心

| 用户操作 | 应用状态 | 成功结果 | 失败反馈 |
| --- | --- | --- | --- |
| 右键或单击 Tray，选择“打开管理中心”。 | 若窗口存在则 show/focus；若已销毁则重新创建 management window，加载 preload，先获取完整 snapshot。 | 窗口显示当前 active identity、下载 job、DND/Activity Area/visibility 真值；不会创建新 DesktopSession。 | 创建窗口失败：Tray 保持，记录错误；再次选择可重试。 |

Tray 推荐菜单顺序：

1. 打开管理中心
2. 显示/隐藏桌宠（无 active Session 时禁用）
3. 分隔线
4. 退出 SpinePet

## 12. I — 正常退出应用并保存状态

| 阶段 | 用户操作 | 应用状态 | 成功结果 | 失败反馈 |
| --- | --- | --- | --- | --- |
| 发起退出 | 从 Tray、管理中心或现有桌宠菜单选择“退出 SpinePet”。 | App=`EXITING`；Session 保留退出前值直至 dispose；所有入口共享同一 Promise。 | 禁用新搜索、下载、切换和窗口重建。 | 重复点击无副作用。 |
| 停止工作 | 无。 | abort 活动 search/install job；停止 fullscreen listener/helper；停止 Session listeners。 | 不再产生迟到状态提交。 | 清理错误记录但继续后续步骤。 |
| 保存 | 无。 | 保存 active model placement/Home Anchor；确认 last-active identity 只指向最后一次成功 Session；原子写 settings。 | 下次可恢复。 | 保存失败写日志并可在退出前显示一次警告；不得无限阻塞退出。 |
| 释放 | 无。 | dispose pending/active Session，销毁 management window 和 Tray，调用 `app.quit()`。 | Electron Main/Renderer/GPU/Utility/helper 全部退出，无残留。 | 单项 dispose 异常由统一 exit controller 捕获并继续清理。 |

若用户在“下载并启动”中退出，下载必须取消，未成功激活的 identity 不得成为 last-active。

## 13. 控制项行为

| 控制项 | 管理中心显示 | 命令结果 | 持久化 |
| --- | --- | --- | --- |
| 桌宠显示 | 显示 / 已手动隐藏 / 因全屏隐藏 | 只修改 `manualHidden`；全屏仍可保持 effective hidden。 | 否；启动时显示。 |
| 手动 DND | 开 / 关；同时显示自动全屏 DND 状态 | 调用 app-level DND owner；不修改 Scheduler。 | 否；启动时关闭。 |
| Activity Area | 自由活动 / 附近活动 | 复用当前 Session changeMode；必要时重设 Home Anchor。 | 是，复用现有全局字段。 |
| 尺寸 | 75% / 100% / 125% | 复用现有 scale transaction；Special 中拒绝。 | userScale 持久化已延期；重启保持 100%。 |
| Scheduler | `legacy（稳定）` | P0 无可点击控件。 | 不写设置。 |

## 14. 关键验收场景

1. 删除/隔离 settings 后启动，看到空态，未创建桌宠 Session。
2. 有效本地包可从“我的角色”启动；损坏包不可启动且不阻塞其他包。
3. 精确角色名搜索、一个多纹理模型下载、校验和启动全链路通过。
4. 下载中取消后没有临时文件成为 installed；重试可成功。
5. 当前桌宠运行时下载失败，窗口、行为和 identity 不变。
6. 在 Drag/Interact/Special 中请求切换，收到可理解的拒绝，之后可重试。
7. 新 Session 激活失败会恢复旧 Session；last-active 不变。
8. 关闭和重开管理中心至少 10 次，DesktopSession revision 不变化，IPC listener 不累积。
9. 全屏隐藏期间重开管理中心，snapshot 同时正确表达 manual/fullscreen/effective 状态。
10. Tray 退出后 60 秒内无 Electron owner、renderer、GPU、utility 或 fullscreen helper 残留。
11. 重启后恢复上次角色、位置、Home Anchor 和 Activity Area；Scheduler query 仍为 `legacy`。
