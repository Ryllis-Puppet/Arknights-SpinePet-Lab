# Productization P1.2A Acceptance

确认日期：2026-10-28（Asia/Shanghai）

范围：P1.2A Generation Store、InstalledCatalog 集成、last-known-good 保护与 Windows 真实产品验收。工程验收阶段没有自动冻结；owner 最终批准后由本轮独立文档提交与 annotated tag 完成冻结。本文不包含 P1.2B/P1.2C、在线搜索或下载 UI。

## 1. 基线与提交

- 基线 annotated tag：`product-p1.1c`。
- tag object：`5a369109f5c19c519dca46845472a13b4a56e619`。
- peeled commit：`1b0f5435dadf926d74c86bff42283632faf00599`。
- 开发分支：`codex/product-p1.2`。
- Generation Store 实现与确定性测试：`3ad94b3cd309d5377393ebc8d9cd62103395d76b`（`feat(product): add generation store`）。
- Windows 路径预算修复：`ba43ed37a21c8e3b4842b695a23ed1efe20da541`（`fix(product): keep generation paths Windows-safe`）。
- 工程验收文档：`3f7842a37b6232efbec62eae723b263ac8e00999`（`docs(product): record P1.2A acceptance`）。
- owner 最终验收记录由本轮独立文档提交承载；annotated tag `product-p1.2a` 必须指向该最终提交。

既有 `product-p1.1b`、`product-p1.1a`、`product-p1.0` 与 `debt-convergence-v2-final` tag object 和 peeled commit 均未修改。

## 2. 现有资源链路审计

### 2.1 写入与缓存

- `downloadCharacter()` 选择一个 `ModelDescriptor` 后，直接写入其 legacy `localPackagePath`；该路径必须位于传入的 `assetsRoot` 内。
- `downloadCached()` 对每个资源使用同目录唯一 `.tmp` 文件，写完后 rename 到目标文件。已有文件只有在 bytes 与 SHA-256 同时匹配上一份可信 manifest 时才算 cache hit。
- 下载阶段会先写 skeleton、atlas、texture，再读取 Spine 版本、执行 Runtime 检查和 manifest 校验；最后才由 `commitJsonAtomically()` 提交 `manifest.json`。
- `commitJsonAtomically()` 使用独占临时文件、文件 flush/fsync 与 rename。写入、取消或 rename 失败时清理临时文件并保留旧目标。

### 2.2 定位、重复 identity 与恢复

- P1.1C 前的 `InstalledCatalog` 递归查找非隐藏 legacy 目录中的 `manifest.json`，逐包执行 manifest 与 Runtime 校验，再建立稳定 `ModelIdentity -> manifestPath` 映射。
- 同一 identity 出现多个 legacy 包时，旧行为是发布一个不可启动的冲突条目，不依赖扫描顺序任选目录。
- `DesktopSessionCoordinator` 的 rollback 持有旧 `PreparedDesktopModel`，其中包含已经校验的旧 `modelDir`；目标激活失败后直接用该旧 prepared model 重建真实生产 Session。
- `ProductSettingsStore.lastActiveModel` 只保存稳定 identity，不保存绝对路径。产品重启时先扫描 Catalog，再以 identity 解析当前可启动路径。

### 2.3 最小适配结论

P1.2A 没有改写下载器、CLI 路径、SessionFactory、activation 顺序或 settings schema。新增一个负责 staging/校验/提交/解析的深模块，并让 `InstalledCatalog` 同时消费：

1. 原有 legacy manifest 扫描结果；
2. Generation Store 显式 committed pointer 解析结果。

`.gs` 是隐藏目录，现有 legacy 递归扫描不会把 generation、staging 或孤儿目录当成普通模型。

## 3. Generation Store 磁盘契约

产品默认可写根仍为 `userData/character-packages`。新布局如下：

```text
character-packages/
  <legacy character package directories...>
  .gs/
    <sha256-base64url(ModelIdentity key)>/
      committed.json
      s/
        <32-char generation id>/
          manifest.json
          <resource files...>
      g/
        <32-char generation id>/
          manifest.json
          <resource files...>
```

`ModelIdentity key` 是 `[characterId, skinId, modelId]` 的稳定 JSON 表示。目录名使用完整 SHA-256 base64url，不把角色名或不可信 identity 字段直接拼入路径。

`committed.json` schema：

```json
{
  "version": 1,
  "identity": {
    "characterId": "char_172_svrash",
    "skinId": "默认",
    "modelId": "默认/基建"
  },
  "generationId": "32-char lowercase UUID hex"
}
```

pointer 只允许安全 generation id，并要求 pointer identity、identity 目录 hash 与 committed manifest identity 三者一致。pointer 缺失、JSON 损坏、schema 不支持、identity 不一致、目标 generation 不存在、资源路径逃逸或符号链接都会进入明确的受控错误；扫描器不会根据目录时间或枚举顺序猜测一个 generation。

相对 `character-packages` 的 committed manifest 路径预算由测试限制为最多 100 字符。本轮真实 Windows fixture 为 96 字符；对应 skeleton 绝对路径为 222 字符。

## 4. 原子性与 last-known-good 边界

提交顺序固定为：

1. 在 identity 专属 `s/<generationId>` 创建全新 staging。
2. 由现有资源生产者填充整包；中断或写入失败只清理该 staging。
3. 拒绝 staging 内符号链接、绝对资源路径与目录逃逸。
4. 校验 manifest、每个声明文件的 bytes/SHA-256、atlas/Spine 版本。
5. 使用现有 Runtime validator 实际加载并 exercise animations。
6. 在同一存储卷内 rename `s/<id>` 到 `g/<id>`。
7. 使用 `commitJsonAtomically()` 原子替换 `committed.json`。

可见性边界只有第 7 步。第 6 步前旧 generation 与旧 pointer 完全不变；第 6 步后、第 7 步前发生终止时只留下不可见的孤儿 generation；第 7 步失败时旧 pointer 仍指向 last-known-good。第 7 步成功后，重启只接受 pointer 指定的新 generation。

本阶段不删除任何旧 generation，也没有自动垃圾回收。正在运行的 Session 和已经 prepared 的 rollback model 因此继续持有可读的旧路径。

同一进程、同一资源根、同一 identity 的提交在模块级互斥；两个不同 `GenerationStore` 实例并发提交也会确定性拒绝第二个请求。产品单实例锁保持原实现。当前没有对外 generation CLI writer，因此没有另设跨进程安装锁；未来如增加独立安装进程，必须先补跨进程 lease/lock。

## 5. legacy 兼容规则

- `assets/characters` 未移动、未删除、未修改。
- 产品默认写根仍是 `userData/character-packages`。
- legacy 单目录包继续按原校验和启动方式读取。
- 对同一 identity，如果存在一个可信 committed generation，则它显式覆盖 legacy 副本；不再把这个明确选择误报为重复冲突。
- 如果 committed generation 本身校验失败，它不会回退到同 identity 的 legacy 副本冒充提交结果，而是保持不可启动并报告错误。
- 只有 staging、孤儿 generation 或损坏 pointer 时，不会从 generation 目录中任选资源。
- 原 `downloadCharacter()`、`downloadCached()` 和 CLI 桌宠入口行为不变。本轮没有自动迁移或导入 UI。

## 6. 确定性故障与集成测试

新增：

- `tests/generation-store.test.ts`：14 项。
- `tests/generation-store-session.test.ts`：2 项。
- `tests/installed-catalog.test.ts`：新增 4 项，文件合计 13 项。

覆盖结果：

| 场景 | 证据与结果 |
| --- | --- |
| 首次提交 | 完整生产 manifest/Runtime 校验后 pointer 可解析，PASS |
| 同 identity 新代际 | pointer 前移，新旧目录同时可读，PASS |
| 下载中断、文件写入失败、取消 | staging 不可见，旧 pointer 不变，PASS |
| Manifest 校验失败 | 不晋升、不发布，PASS |
| Runtime 校验失败 | 使用真实 validator/runtime，构造 hash 有效但 Runtime 无法加载的 atlas，PASS |
| Pointer 提交失败 | 已晋升孤儿不可见，旧 pointer 与旧模型保留，PASS |
| Pointer 前终止 | staging/孤儿 generation 重启后不进入可启动 Catalog，PASS |
| Pointer 后重启 | 新 Store/Catalog 实例解析同一 committed generation，PASS |
| 旧 generation 存在时安装失败 | 新 Catalog 仍准备旧 generation，PASS |
| 重复 identity 并发提交 | 两个 Store 实例下第二个请求被确定性拒绝，PASS |
| staging 残留 | 不出现在 Catalog，PASS |
| pointer 损坏 | Catalog 为空并发布明确 scan error，不任选目录，PASS |
| 路径逃逸与符号链接 | staging 在提交前拒绝，PASS |
| 当前 Session 使用旧 generation | pointer 前移后旧文件仍存在，PASS |
| 真实 rollback | 目标生产 activation 失败后，Coordinator 用旧 generation 的 prepared path 重建，PASS |
| P1.1C 自动恢复 | 持久化 identity 在新 Store/Catalog 实例中解析到当前 committed generation，PASS |
| legacy 与 committed 同 identity | committed 显式胜出，PASS |
| P1.1B/P1.1C 回归 | 原 Session、rollback、settings、single-instance、position、Activity Area 测试全绿，PASS |

## 7. 最终自动验证

`npm run verify`：PASS。

- Vitest：51 个测试文件、417 项测试通过。
- strict TypeScript main/renderer：PASS。
- production build：PASS。
- runtime acceptance：2 个文件、3 项通过。
- player Electron/WebGL acceptance：PASS。
- 默认 desktop acceptance：PASS。
- Special acceptance：PASS。
- non-Amiya acceptance：PASS。
- 原生产模型 switch/rollback acceptance：PASS。
- Scheduler 默认与日志：`legacy`。
- 原 CLI 解析、desktop 与 switch 入口未回归。

## 8. 真实 Windows 产品验收

隔离环境：

- 隔离根：`.cache/p1.2a-acceptance-20261028-1544`。
- 隔离 userData：上述目录下 `user-data`。
- 隔离资源根：上述目录下 `character-packages`。
- 资源来源：仓库受控 `assets/characters/银灰/默认/基建` 副本。
- 产品入口：真实 Electron `dist/main/main.js product`。
- userData 通过 `--user-data-dir=<隔离目录>` 注入。
- Catalog 根通过 `SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT=<隔离目录>` 注入。

验收结果：

1. 使用真实 `GenerationStore.install()` 创建银灰 committed generation，写入隔离 settings 的稳定 identity。
2. 真实产品启动后只出现 `SpinePet Desktop Preview`，没有强制打开管理中心。
3. 第二实例只打开 primary 的管理中心；UI 显示“银灰 · 默认”、Session `ACTIVE`、模型有效、Scheduler `legacy`，桌宠窗口仍只有一个。
4. 在同一隔离根执行 acceptance-only pointer commit fault；提交返回明确失败，scan 仍指向原 generation，运行中 UI 继续为 `ACTIVE`。
5. 通过产品“退出 SpinePet”进入既有统一退出流程，确认无项目进程残留。
6. 使用相同 userData 与资源根重启；再次自动恢复原银灰 committed generation。管理中心确认 identity、Session 与 Scheduler 均正确。

真实验收首次使用较长目录契约时，Node 校验通过但 Electron `net.fetch(file:)` 因资源绝对路径达到约 270 字符而返回 `ERR_FILE_NOT_FOUND`。产品按设计打开管理中心并保持无空白桌宠的受控失败状态。随后将内部布局压缩为 `.gs/<full-hash>/g/<id>`，增加 100 字符相对路径预算测试；全量自动验证与上述真实重启验收均重新通过。

没有把截图、PID 或未采集的耗时写成验收证据。

### 8.1 Owner 最终验收批准

Owner 于 2026-10-28 明确批准 P1.2A 工程验收，并确认以下最终记录可作为冻结依据：

- 51 个测试文件、417 项测试通过。
- strict TypeScript、production build 与 Electron/WebGL acceptance 通过。
- 真实 Windows committed generation 启动通过。
- pointer 故障提交后旧 committed generation 恢复通过。
- Session switch、真实 rollback 与 P1.1C 自动恢复不回归。
- Scheduler 默认保持 `legacy`。
- 冻结前 working tree clean。

以上是 owner 的最终批准结论；第 6、7、8、9 节中的测试输出、隔离环境、真实 Windows 操作与进程清理是 Codex 执行并记录的工程证据。首次 Windows 长路径失败及其 `ERR_FILE_NOT_FOUND` 证据继续保留在第 8 节，没有因最终通过而覆盖或删除。

## 9. 进程清理

- 每次真实产品验收均通过既有管理中心“退出 SpinePet”入口进入 `DesktopExitController`。
- 故障验收退出后，按隔离根过滤 Main、Renderer、GPU、Helper，匹配数为 0。
- 最终 `npm run verify` 后复查：项目 `electron.exe` 计数 0；`scripts/run-local-acceptance.mjs` Node 计数 0。

## 10. 未解决风险与延期项

- 旧 generation 自动垃圾回收明确延期；磁盘占用会随成功或 pointer 失败后的孤儿 generation 增长。
- staging/孤儿清理策略未实现；它们不可启动，但需未来维护工具处理。
- 当前提交互斥是产品进程内的资源根+identity 锁；未来若增加独立安装进程，需要跨进程锁。
- 极端超长的用户自定义资源根仍可能触发 Windows 路径上限；本轮只保证 Store 自身相对布局不超过测试预算。
- 没有资源自动迁移、用户导入 UI、在线搜索、下载管理或自动修复。

## 11. 范围与 Git 停止点

本阶段没有修改 Scheduler、Spine Renderer、桌宠动画行为、SingleDesktopSessionGuard、生产 activation 顺序、lastActiveModel schema、Windows Installer 或 UI 设计；没有创建第二套 SessionFactory。

工程验收文档编写前：

- 分支：`codex/product-p1.2`。
- HEAD：`ba43ed37a21c8e3b4842b695a23ed1efe20da541`。
- working tree：clean。
- 未创建 `product-p1.2a` tag。

本轮 owner 最终验收记录将作为独立冻结提交写入，并由 annotated tag `product-p1.2a` 指向。冻结完成后停止，不进入 P1.2B。
