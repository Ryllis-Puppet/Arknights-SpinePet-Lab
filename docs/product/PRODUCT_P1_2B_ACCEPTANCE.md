# Productization P1.2B Acceptance

确认日期：2026-10-28

## 范围与基线

- 开发分支：`codex/product-p1.2`。
- 冻结基线：`product-p1.2a`，peeled commit 为 `d00cc85e5ef874892c3039558b6a3eb89bbd11d3`。
- P1.2B 代码提交：`3936a851fb5406e9dc6d0c23ca58d4d60488236f`（`feat(product): add trusted PRTS character search`）。
- 本轮只实现准确名称查询、解析、可信结果管理、InstalledCatalog 关联与管理中心展示。
- 未实现下载、安装、Generation Store 写入、模糊搜索、全站索引或 P1.2C 功能。
- 所有既有冻结标签保持不变；本轮未创建 P1.2B 冻结标签。

## 解析接口与复用边界

新增 `PrtsCharacterResolver.resolve(name, signal)`，把产品查询与原 CLI 接到同一条既有解析链路：

1. 使用 `characterPageUrl()` 构造 PRTS 角色页，不接受 Renderer 提供的 URL。
2. Main 使用受控、隐藏、sandboxed `BrowserWindow` 加载角色页。
3. 初始 URL、`will-redirect` 目标与最终 URL 均通过 `assertPrtsUrl()`。
4. 页面 HTML 继续交给既有 `parseCharacterPage()`；未引入第二套 HTML 解析器。
5. descriptor 继续通过 `hydrateResolved()`、`validateMeta()` 与 `normalizePrtsCharacter()` 生成。
6. `hydrateResolved()` 仅增加可选 `AbortSignal` 透传；CLI resolve/fetch/desktop 的调用语义保持兼容。
7. 产品查询只读取角色页与 meta；不会请求 skeleton、atlas 或纹理文件。

原 CLI `discover()` 也改为调用 `PrtsCharacterResolver`，因此 CLI 与产品不再各自拼装解析流程。

## searchId 与任务生命周期

`ProductSearchController` 由 Main 持有，状态发布到 revisioned `ProductStateStore.search`：

- `IDLE`
- `SEARCHING`
- `SUCCEEDED`
- `NOT_FOUND`
- `FAILED`
- `CANCELLED`

每次请求必须使用独立 `requestId`。同一 App 生命周期内重复 `requestId` 会被拒绝。新的查询会 abort 旧查询；controller revision 与 active task identity 双重阻止迟到结果覆盖新结果。

成功查询由 Main 生成 `searchId`。Main 内部保存 `searchId -> ResolvedCharacter` 的完整可信映射，为后续阶段提供可信来源；Renderer 只收到脱敏投影。该映射只在当前 App 生命周期内有效，退出时清空，不跨重启持久化。

取消、应用退出与 supersede 都使用 `AbortController`。应用退出时 controller 先 dispose，随后沿用既有 `DesktopExitController` 退出；迟到的 page/meta/activation 结果不能再发布状态或创建窗口。管理中心关闭与重开只执行既有 snapshot handshake，不重新发起查询。

搜索成功不会启动或切换 DesktopSession，不会写入 `lastActiveModel`。搜索失败也不修改或销毁当前 Session。

## Renderer 结果结构与 InstalledCatalog 关联

Renderer 收到的结果结构为：

```text
Character
└─ Skin
   └─ Model
      ├─ stable ModelIdentity
      ├─ modelType
      ├─ installation: VALID | INVALID | NOT_INSTALLED
      └─ capabilitySummary
```

安装状态只按完整稳定 identity（`characterId + skinId + modelId`）与当前 `InstalledCatalog` 关联：

- 有 launchable `VALID` 精确匹配时显示“已安装（校验有效）”。
- 仅有精确匹配但本地校验失败时显示“本地安装损坏”。
- 无精确匹配时显示“未安装”。

显示名称不参与安装判定。远端存在不等于本地已安装。

Renderer snapshot 不包含绝对本地路径、资源下载 URL、source page URL、resource prefix、内部 manifest 路径或完整可信 descriptor。失败消息也在 Main 归类和脱敏，网络/meta 错误不会把资源 URL 或本地路径带到 Renderer。

## IPC 安全边界

- 继续只允许当前 management window 的 `webContents` 调用产品 IPC。
- preload 仅暴露 `search(requestId, name)` 与 `cancelSearch(requestId)` 两个最小方法；不暴露 Node 或通用 `ipcRenderer`。
- command object 必须具有精确字段集合。
- `requestId` 限制为 1–64 个 ASCII 字母、数字、`_` 或 `-`。
- 名称必须 trim 后非空、最多 80 字符，并拒绝控制字符、路径分隔符、冒号与 `..`。
- Renderer 不能提交 URL、文件系统路径或下载地址。
- 搜索状态通过现有 revisioned snapshot 广播；重开窗口使用既有 get-snapshot + subscribe handshake。

## 确定性测试

P1.2B 新增或扩展测试覆盖：

- 准确名称通过现有 page/meta pipeline 解析成功。
- 不存在页面归类为 `NOT_FOUND`。
- PRTS 页面不可达、页面结构异常与 meta 损坏。
- 最终重定向越过 PRTS allowlist 时在 hydration 前拒绝。
- 多皮肤、多模型 descriptor 标准化。
- page/meta `AbortSignal` 透传。
- 精确 identity 的 `VALID`、`INVALID`、`NOT_INSTALLED` 关联。
- 搜索结果脱敏，不包含 URL 或绝对路径。
- 取消、连续查询迟到结果、退出后迟到完成与重复 requestId。
- 运行中 DesktopSession 不受查询状态更新影响。
- 非法名称、URL、文件路径、过长输入、非法 requestId 与非法 IPC sender。
- search snapshot 深拷贝，Renderer 不能反向修改 Main 状态。
- 管理中心关闭/重开后保留 search snapshot，不重复执行查询。
- UI view model 的成功、搜索中、未找到、失败和取消状态。

测试使用固定 HTML/meta fixture 与隔离临时目录。fixture 只作为确定性测试证据，没有冒充真实联网验收。

## 完整自动验证

代码提交后执行 `npm run verify`，退出码为 0：

- Vitest：54 files / 439 tests PASS。
- strict TypeScript：PASS。
- production build：PASS。
- runtime acceptance：2 files / 3 tests PASS。
- Electron/WebGL player acceptance：PASS。
- 默认 desktop acceptance：PASS。
- Special desktop acceptance：PASS。
- non-Amiya desktop acceptance：PASS。
- 原 Session switch / rollback acceptance：PASS。
- 原 CLI PRTS resolve/fetch/desktop 路径：PASS。
- Scheduler 默认值：`legacy`。

## 真实 Windows 产品验收

### 隔离方式

- 隔离根：`.cache/p1.2b-acceptance-20261028-1828`。
- userData：上述目录下 `user-data`，通过 Electron `--user-data-dir` 注入。
- Catalog 根：上述目录下 `character-packages`，通过 `SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT` 注入。
- 资源来自 P1.2A 受控 acceptance fixture 的独立副本；没有读取、移动、删除或修改日常用户资源。
- 产品入口为编译后的真实 `product` 入口，不是 fixture UI。

### 联网与 UI 结果

真实 PRTS 网络在验收时可达，因此以下均为真实联网结果：

1. 空名称在 Renderer 本地显示“请输入角色名称”，没有发起查询。
2. 查询“银灰”成功，显示 4 个皮肤、12 个模型。
3. 与隔离 InstalledCatalog 对照后，只有“银灰 / 默认 / 基建”显示“已安装（校验有效）”；其他远端模型显示“未安装”。
4. 查询“绝对不存在的P1.2B测试角色”进入明确 `NOT_FOUND`，本地 catalog 保持可用。
5. 连续查询“阿米娅(医疗)”与“塑心”，最终分别显示 2 个皮肤/6 个模型，后一次结果替换前一次结果；确定性迟到结果测试同时验证旧异步结果不能覆盖新结果。
6. 查询“玛恩纳”期间关闭管理中心，再通过既有单实例入口重开；重开后保留“玛恩纳”3 个皮肤/9 个模型的完成状态，只存在一个管理中心窗口，没有重新触发产品启动恢复。
7. 从隔离 catalog 启动“银灰 / 默认 / 基建”，管理中心进入 `ACTIVE`。
8. 银灰运行期间查询“史尔特尔”，返回 4 个皮肤/12 个模型；Session 始终保持 `ACTIVE`，没有自动切换角色。
9. 管理中心没有下载按钮、伪下载操作或安装入口。

真实取消竞速：UI 正确展示 `SEARCHING` 与“取消”操作，但真实 PRTS 响应先于手工取消完成，因此本项手工联网结果记为 **INCONCLUSIVE**。取消与 `AbortSignal`、迟到结果抑制由确定性测试通过证明，不将 fixture 或单元测试描述为手工联网成功。

### 退出与清理

通过管理中心“退出 SpinePet”调用既有统一退出流程。有效产品实例退出后，项目 Electron Main、Renderer、GPU 与 Utility/Helper 均已结束。

验收最初有一次启动命令把 `--user-data-dir` 放在入口脚本之后，项目 CLI 正确拒绝该参数；该错误启动留下的已确认 Electron 进程树随后被单独清理。这是验收命令顺序错误，不是产品启动或退出路径结果，历史事实保留在此，不覆盖。

最终延迟复查：

- 项目 Electron 可执行路径进程数：0。
- `scripts/run-local-acceptance.mjs` Node 进程数：0。

未编造或引用截图、PID、测试时长作为验收证据。

## Owner 最终批准与冻结结论

Owner 于 2026-10-28 确认 P1.2B 工程验收通过，并批准创建正式冻结提交与 annotated tag。

该批准属于 owner 人工决策；上文的 Vitest、TypeScript、production build、Electron/WebGL acceptance、真实 PRTS 查询及进程清理记录属于 Codex 自动化或受控 Windows 验收证据，两者不混同。

真实网络取消竞速的历史结论继续保留为 **INCONCLUSIVE**：验收时 PRTS 响应先于手工取消完成，未取得一次“手工取消先于真实网络完成”的证据。该项不改写为 PASS。

Owner 确认上述 INCONCLUSIVE 不阻断 P1.2B 冻结，原因是 P1.2B 只管理查询任务与内存中的可信搜索结果，不下载、不安装，也不写入 Generation Store；取消、AbortSignal、迟到结果抑制和退出清理由确定性测试覆盖。

P1.2C 必须补充真实下载进行中的取消验收，并验证 staging、临时文件、lease、网络任务及其他资源均被正确清理；不得仅以 P1.2B 的查询取消测试替代下载取消与资源清理证据。

## 已知风险与未完成事项

- 解析仍依赖 PRTS 当前 `#spine-root` 与 meta 结构；结构变化会进入明确失败状态。
- 真实网络延迟、限流或 PRTS 不可用仍可能导致失败；本轮不实现重试队列或离线索引。
- `searchId` 与可信 descriptor 只存于当前 Main 生命周期，不跨重启。
- capability summary 只展示 descriptor 能可靠提供的 available 能力；远端 meta 未提供时明确显示无可靠摘要。
- 真实人工取消竞速为 INCONCLUSIVE；确定性取消测试通过。
- 本轮没有下载、安装、Generation Store 写入、下载进度或安装重试，留待后续明确阶段。

## Git 状态

- 代码提交：`3936a851fb5406e9dc6d0c23ca58d4d60488236f`。
- 验收文档使用独立提交。
- 文档提交后复查 working tree clean。
- `product-p1.2a` 及此前所有产品化与技术债冻结标签未修改。
- 工程验收提交时尚未创建 `product-p1.2b`；最终冻结仅在 owner 批准、完整 verify 与进程清理复查通过后执行。
