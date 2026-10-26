# Productization P1.1A 验收报告

日期：2026-10-26  
分支：`codex/product-p1.1`  
P1.0 冻结提交：`0781244e2795a9ceb8376480609208076b3e58e9`  
P1.0 annotated tag：`product-p1.0`  
P1.1A 实现提交：`774ede5`（`feat: add P1.1A installed catalog`）

## 1. 结论

P1.1A 已完成受控资源根下的 InstalledCatalog、Main-owned revisioned catalog state，以及管理中心“我的角色”只读列表。有效模型和损坏模型可以在同一 catalog 中独立呈现；未通过 manifest、资源摘要或 runtime 校验的模型不会标记为可启动。

本切片没有创建或激活 `DesktopSession`，没有角色/皮肤切换、PRTS 搜索、网络下载、generation store 改造、Scheduler/Spine Renderer 改动或 Windows 打包。

自动化验收与真实管理窗口内容验收通过。当前 Windows 安全自动化接口无法选择隐藏的任务栏溢出窗口，并禁止使用 `Win+B`，因此“本轮亲自单击隐藏 Tray 图标重新打开”的动作没有自动执行；没有把第二实例聚焦冒充 Tray 点击。该路径已有 P1.0 owner 批准的真实 GUI 证据，本轮 Tray 生产代码无差异，且当前分支的 Tray 重开单测通过。若 owner 要求每个切片都重新取得原生 Tray 点击证据，仍需一次人工点击复验。

## 2. P1.0 正式冻结

- 冻结前分支：`codex/product-p1.0`。
- 冻结前 HEAD：`0781244e2795a9ceb8376480609208076b3e58e9`。
- working tree：clean。
- `docs/product/PRODUCT_P1_0_ACCEPTANCE.md` 已由 `0781244` 纳入提交。
- 冻结前完整 `npm run verify`：PASS（43 个测试文件、353 项单测；strict TypeScript、build 与全部 acceptance 通过）。
- 已创建 annotated tag `product-p1.0`；`product-p1.0^{commit}` 为 `0781244e2795a9ceb8376480609208076b3e58e9`。
- 新分支 `codex/product-p1.1` 从该 tag 对应提交建立。
- `debt-convergence-v2-final^{commit}` 仍为 `eb5ede8aa5eef9176c9894ee5088c0e23d3197cd`，未修改冻结标签。

## 3. 实现范围

### 3.1 InstalledCatalog

- 只在注入的 `ProductPaths.characterPackagesRoot` 内递归发现 `manifest.json`。
- 忽略符号链接、隐藏目录、staging 和临时目录，避免扫描逸出受控根。
- 复用：
  - `CharacterManifest` / `ModelIdentity`；
  - `validateManifestFile()`；
  - `modelIdentityFromManifest()`；
  - `inspectAndExerciseRuntime()`。
- 每个 manifest 独立读取和校验；坏 JSON、读取错误、validator/runtime 异常不会中断其他模型。
- 摘要包含角色、皮肤、模型类型、identity、有效性、`launchable` 与诊断错误。
- renderer snapshot 不包含 manifest path、模型目录或其他绝对资源路径；错误消息中的受控根会被替换为 `<catalog-root>`。
- 同 identity 多副本稳定合并为一个冲突项。在 generation + committed pointer 切片完成前，冲突项保持 `INVALID` / `launchable: false`，不按目录遍历顺序猜测可启动副本。

### 3.2 ProductState 与生命周期

- `ProductStateStore` 新增 `catalog.status / entries / scanErrors`，初始状态为 `LOADING`。
- catalog scan 完成后由 Main 原子发布完整 `READY` snapshot，并递增 revision。
- snapshot 深复制 catalog entry、identity 和错误数组，renderer 修改返回值不会污染 Main 真值。
- 管理窗口关闭不清空 catalog；窗口重新创建后通过现有 listen-first revision handshake 取得完整最新状态。
- catalog 顶层异常进入 `ERROR` 并将 App Phase 置为 `DEGRADED`；单包错误只形成无启动能力的 invalid entry。

### 3.3 管理中心

- 新增“我的角色”只读表格：角色名称、皮肤名称、模型类型、安装有效性、校验失败原因。
- 有效与失败状态使用不同文案和视觉状态。
- DOM 通过 `textContent` 写入诊断文本。
- 没有加入启动、切换、修复、导入或其他尚未实现的交互控件。

## 4. 资源根与旧资源处理

- 产品默认安装根仍为 Electron `userData/character-packages`。
- 新增显式绝对路径注入：`ProductPaths` override；开发/验收入口可通过 `SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT` 注入。
- 未将仓库 `assets/characters` 设为产品默认安装目录。
- 未自动移动、删除或迁移 `assets/characters`。
- 本轮未实现面向用户的显式导入与校验复制；该能力保持未实现。
- GUI 验收使用忽略目录 `.cache/product-p1.1a-gui-20261026` 作为临时受控根，显式复制一个真实“银灰/默认/基建”包，并加入一个坏 JSON manifest；这不是生产安装目录或自动迁移流程。

## 5. 测试

### 5.1 确定性测试

P1.1A 新增/扩展测试覆盖：

1. 空 catalog / 缺失受控根。
2. 单个真实有效模型，经过生产 validator 与 runtime validator。
3. 多角色、多皮肤、多模型及稳定排序。
4. 损坏 manifest JSON 和路径回退标签。
5. 缺失资源、SHA-256 不匹配及不可启动标记。
6. 重复 identity 的稳定去重和安全冲突状态。
7. 单项 inspection 失败隔离。
8. 管理窗口关闭、重新创建及 catalog 保留。
9. catalog revision、深复制与 snapshot 获取期间的迟到事件。
10. 旧 CLI parser 与完整生产桌宠 acceptance 回归。

P1.1A 定向测试：9 个测试文件、24 项测试通过。

### 5.2 完整验证

执行：`npm run verify`

结果：PASS。

- Vitest：46 个测试文件、365 项测试全部通过。
- strict TypeScript main/renderer：通过。
- Vite/Electron build：通过。
- runtime acceptance：2 个测试文件、3 项测试通过。
- player、默认 desktop、Special Amiya、非 Amiya、角色/皮肤切换 acceptance：全部通过。
- Scheduler 默认值仍为 `legacy`。

首次在受限 sandbox 内单独执行 `npm test` 时，既有 desktop-position 测试的临时目录 rename 被 Windows sandbox 以 `EPERM` 拒绝。在系统临时目录可用的验收环境重跑完整 `npm run verify` 后 365 项测试全部通过；该现象不是代码回归。

## 6. 真实 Windows GUI 验收

入口：使用 `SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT` 注入临时受控根后执行 `npm run product`。

| 步骤 | 观察结果 | 结论 |
| --- | --- | --- |
| 启动产品模式 | 普通“SpinePet 管理中心”出现；App `READY`、Session `NONE`、Scheduler `legacy` | 通过 |
| 显示真实已安装角色 | 显示“银灰 / 默认 / 基建 / 有效” | 通过 |
| 显示错误资源 | 显示“损坏角色 / 默认 / 基建 / 校验失败”，原因是 manifest JSON 无法解析 | 通过 |
| 关闭管理窗口 | 窗口消失，产品主实例继续运行 | 通过 |
| 重新打开后的完整状态 | 第二实例按单实例协议聚焦并重建窗口；revision `4 -> 6`，两个 catalog 项完整保留 | 通过（非 Tray 点击） |
| 隐藏 Tray 图标点击重开 | Windows automation 无法选择任务栏溢出窗口，且安全规则禁止 `Win+B`；P1.0 已通过、生产 Tray 代码本轮无差异、当前单测通过 | 本轮 UI 动作未执行 |
| 正常退出 | 从管理中心发出同一 `ProductApplication.requestExit()` 路径；产品命令退出码 0 | 通过 |
| 残留检查 | 仓库 `node_modules/electron/dist/electron.exe` 进程数为 0 | 通过 |

第二实例仍可能输出 P1.0 已记录的 GPU cache access warning，但按单实例锁以退出码 0 结束，主实例、窗口和 catalog 状态保持正常。

## 7. 变更文件概览

- 新增 `src/main/product/installed-catalog.ts`。
- 扩展 `ProductApplication`、`ProductStateStore`、`ProductPaths` 和产品入口装配。
- `main.ts` 只增加产品受控根的可选环境注入，没有重构 desktop 入口。
- 新增 renderer catalog view model，并扩展 management HTML/CSS/renderer。
- 新增 InstalledCatalog、view model、ProductPaths 测试；扩展 application/state/snapshot 测试。

## 8. 明确未实现

- 首次或任何 `DesktopSession` 激活。
- 角色/皮肤/模型切换和启动按钮。
- PRTS 在线搜索、可信 `searchId`、下载、进度和取消。
- 用户可操作的旧角色包显式导入与校验复制。
- generation + committed pointer 和故障注入验收。
- catalog 文件系统 watcher、手动刷新/修复 UI。
- Scheduler、DND、Activity Area、Spine Renderer 改动。
- Windows installer。
- P1.1B 或新的技术债治理。

## 9. 停止点

P1.1A 的实现、测试与报告已形成独立提交链。本轮到此停止，不自动进入 P1.1B。
