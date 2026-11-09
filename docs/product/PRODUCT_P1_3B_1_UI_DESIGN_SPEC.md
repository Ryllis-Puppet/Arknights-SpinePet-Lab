# 罗德岛干员驻留终端 P1.3B-1 UI 设计规格

状态：窗口与业务约束已记录 / 视觉方向修订中  
更新日期：2026-11-02（Asia/Shanghai）  
实现基线：`b624318133faf3e9327eaf0a198ca55fdb72371e`  
冻结业务基线：`b7a7012ebcd2424a84fc83660b46dda66fa9422d` / `product-p1.3a-lifecycle`

## 1. 文档范围

本文承接 [P1.3B-0 UI/UX 基线审查](PRODUCT_P1_3B_UI_AUDIT.md)，定义下一阶段管理中心的 UI 规格。本轮只更新设计和窗口实现约束：

- 不修改生产代码、业务状态机、IPC、安装单位、Session 事务或持久化数据含义。
- 不创建尚无真实功能的按钮、设置项或未来功能占位。
- 主界面保持为极简的干员驻留总览；搜索、安装、干员管理和诊断仍属于次级页面。
- 页面归属和既有业务状态映射沿用 P1.3B-0 审查结论；视觉方向从“档案”转向“干员驻留于桌面”的空间体验，具体表现另行验证。

## 2. 16:9 画布与窗口规格

### 2.1 尺寸基线

| 用途 | 内容视口尺寸 | 比例 | 说明 |
| --- | ---: | ---: | --- |
| Figma 基准画板 | `1280 × 720` | `16:9` | 高保真、组件装配和主要交付画板 |
| 建议默认窗口 | `1152 × 648` | `16:9` | 产品启动和重建管理窗口时的默认内容尺寸 |
| 建议最小窗口 | `960 × 540` | `16:9` | 常规 Windows workArea 足够时的最小内容尺寸 |

上述尺寸以 Electron 的 logical DIP / 内容视口为设计单位，不以物理像素为单位。所有主界面和次级页面都必须在同一个 16:9 BrowserWindow 内切换，不创建第二套管理窗口。

### 2.2 16:9 的定义

- 设计比例作用于应用内容视口；Figma 画板与 Web 内容区域一一对应。
- 当前实现使用原生 Windows 标题栏和 `useContentSize: true`。原生非客户区不属于 Figma 画板，但 Electron 在 `setAspectRatio()` 中会自行考虑窗口尺寸与内容尺寸的差异。
- 如果正式设计改用自定义标题栏，自定义标题栏必须包含在 `1280 × 720`、`1152 × 648`、`960 × 540` 的总高度内。此时不得把标题栏作为 `extraSize.height` 排除在 16:9 计算之外。
- 如果未来要求“包含原生系统边框的外部窗口矩形”也严格为 16:9，则必须重新评估原生标题栏方案；本规格不把不可控的 Windows 非客户区计入 Figma 画板。

### 2.3 页面布局约束

- Overview、Operators、Add & Install、Diagnostics 共享同一 App Shell、标题栏策略、导航宽度和内容安全区。
- 页面切换不得改变 BrowserWindow 尺寸，不得以弹出第二窗口承载搜索或安装任务。
- `960 × 540` 下不得出现横向页面滚动；长名称、多个稳定 `modelId` 和技术错误详情应折行、截断并提供可访问的完整文本。
- 主操作、当前任务进度和取消语义必须保持在同一视口上下文中。
- 纵向滚动只允许发生在页面内容区；App Shell、导航和应用级状态不得随内容滚出。

## 3. 用户缩放窗口时的比例约束

正式实施阶段应使用 Electron `BrowserWindow.setAspectRatio(16 / 9)` 约束用户通过窗口边缘或角落执行的手动缩放。

Electron 44 的实现约束：

- `setAspectRatio()`只约束手动 resize。
- `setSize()`、`setBounds()` 等程序化尺寸修改不会自动遵守比例；默认尺寸、恢复尺寸和显示器变化后的修正必须先归一化为 16:9。
- `minWidth` 与 `minHeight` 必须成对设置为同一档 16:9 尺寸，不能分别 clamp 后产生非 16:9 结果。
- Windows 原生最大化会匹配 workArea，而 workArea 不保证为 16:9。若“窗口始终 16:9”为硬约束，正式实现应禁用最大化；自定义标题栏也不得提供不可兑现的最大化按钮。
- Windows Snap、Win+方向键和跨显示器拖动可能由系统窗口管理器介入，必须列入真实 Windows 验收；不能只以普通边缘拖动作为通过证据。
- 如平台窗口管理器绕过 `setAspectRatio()`，可在 Main 侧以 `will-resize` 作为防御性校验，但 Renderer 不得成为窗口几何 owner。

## 4. DPI 与多显示器

### 4.1 DPI

- Electron `screen` 提供的 `Display.bounds` 和 `Display.workArea` 是 DIP；BrowserWindow 的保存、恢复、clamp 和最小尺寸判断统一使用 DIP。
- 不得把 `display.scaleFactor` 再乘到 BrowserWindow bounds 上，否则会在 125% / 150% / 200% 缩放下重复缩放。
- 只有与需要物理像素的原生 API 对接时才使用 `screen.dipToScreenPoint()` / `screen.screenToDipPoint()`；管理窗口 bounds 恢复不需要这类转换。
- Figma 的 1280×720 表示逻辑布局尺寸，不承诺等同于任一显示器上的 1280×720 物理像素。

### 4.2 显示器选择与位置恢复

正式实施阶段的位置恢复应由 Main / `ManagementWindowController` 拥有：

1. 从 `product-settings.json` 读取已保存的 `managementWindowBounds`。
2. 以保存矩形选择最相交的当前显示器；原显示器已移除时，选择最近显示器或主显示器。
3. 将保存尺寸归一化为 16:9，并限制在目标 `workArea` 内。
4. 将完整窗口夹取进 `workArea`，避免只露出标题栏或恢复到不可见坐标。
5. 监听显示器移除、workArea、scaleFactor 和 rotation 变化；当前窗口不再可见时重新归一化和夹取。
6. 只保存 normal 状态下稳定的 bounds；最小化、临时系统动画或退出中的中间几何不得覆盖最后稳定值。

### 4.3 小于建议最小尺寸的 workArea

`960 × 540` 是建议最小内容尺寸，不应导致高 DPI 小屏设备上的窗口不可达。如果目标显示器的可用 DIP workArea 无法容纳该尺寸：

- 选择能够完整放入 workArea 的最大 16:9 尺寸作为受限回退；
- 宽高应作为一对按比例计算，不能分别压缩；
- 原生标题栏方案需使用实际外部 bounds 校验可见性，因为 `useContentSize: true` 会让外部窗口略大于内容视口；
- 该回退尺寸必须在正式实施阶段通过可用性验收，不能以缩小字体或隐藏真实功能补偿。

## 5. 当前实现核对

| 项目 | 当前状态 | 正式 UI 实施要求 |
| --- | --- | --- |
| 默认尺寸 | `900 × 640` | 改为 `1152 × 648` |
| 最小尺寸 | `720 × 520` | 常规 workArea 使用 `960 × 540`；受限显示器按第 4.3 节回退 |
| 内容尺寸语义 | `useContentSize: true` | 可保留；Figma 画板继续映射内容视口 |
| 标题栏 | 原生 Windows 标题栏 | 可保留；若改自定义，必须计入 16:9 总画板 |
| 手动比例锁定 | 未调用 `setAspectRatio()` | 正式实施时增加 `16 / 9` 约束 |
| 最大化 | 当前默认允许 | 严格 16:9 下应禁用或提供经过验证的等价策略 |
| bounds schema | 已有 `managementWindowBounds` | 不新增 schema 字段即可表达 x/y/width/height |
| bounds 读取/保存 | 未接通 | 正式实施时由 Main 接通；不得通过 Renderer IPC 暴露任意路径或设置写入 |
| 多显示器恢复 | 未实现 | 使用当前 display workArea 做选择、归一化和 clamp |
| Renderer 最小尺寸 | CSS 当前为 `680 × 480` | 与新的 `960 × 540` 设计基线统一，并提供受限 workArea 回退布局 |
| 页面结构 | 单页纵向七段 grid | 改为同窗 App Shell + 次级页面；不改变业务命令 |

当前关键源码位置：

- `src/main/product/product-entry.ts:191-220`：BrowserWindow 创建、默认/最小尺寸和 `useContentSize`。
- `src/main/product/product-settings.ts:6-17`：`managementWindowBounds` schema。
- `src/main/product/management-window.ts:1-90`：当前 Controller 没有 bounds、resize 或 display 恢复接口。
- `src/renderer/management-style.css:1-20`：当前 Renderer 最小尺寸和单页 shell。

## 6. 不变的业务契约

16:9 调整只改变窗口几何、页面布局和视觉表达，不得改变：

- Main-owned revisioned `ProductSnapshot` 与 subscribe-first handshake。
- 当前 preload 白名单和 authorized sender 校验。
- 准确 PRTS 名称搜索、Main-owned 可信 `searchId`。
- 整干员基建时装安装、有效项跳过、损坏重装、部分成功和取消边界。
- 安装完成后由用户显式启动或切换。
- Session 的 current / target / rollback 事务与 last-known-good。
- 只有成功 activation / switch 才写入 `lastActiveModel`。
- 关闭管理中心不退出 App、不停止桌宠、不取消安装。
- Scheduler 默认 `legacy` 且管理界面只读。

不得借窗口改造加入卸载、修复、模糊搜索、自动启动、开机启动、尺寸/DND/活动范围管理页控件、语音、AI 或 Provider 占位。

## 7. 正式实施验收清单

### Figma

- `1280 × 720` 覆盖 Overview、Operators、Add & Install、Diagnostics。
- `1152 × 648` 提供默认窗口适配稿。
- `960 × 540` 提供最小窗口压力稿。
- 自定义标题栏方案（如采用）明确标出标题栏高度，并证明它包含在总画板内。
- 长干员名、多 modelId、安装未知总量、错误详情和键盘焦点均有压力状态。

### Windows 实现

- 边、角八个方向拖动均保持 16:9。
- 默认打开、关闭重建、second-instance 重开均使用合法 16:9 bounds。
- 100% / 125% / 150% / 200% DPI 下没有重复缩放。
- 主副显示器不同 DPI、负坐标排列、拔除显示器、任务栏位置变化后窗口仍完整可见。
- 程序化恢复尺寸先归一化为 16:9；不得依赖 `setAspectRatio()` 自动修复 `setBounds()`。
- 验证 Windows Snap、Win+方向键、最小化恢复以及禁用最大化后的系统行为。
- 管理窗口关闭/重开期间，搜索、安装和 Session snapshot 不丢失。
- 完整产品验证证明没有修改搜索、安装、Session、Tray、退出和 Scheduler 契约。

## 8. 停止点

本规格更新只记录 16:9 UI 和窗口实现约束，不开始 Figma 高保真，不修改生产代码。等待 Owner 确认后，再从独立实施分支进入 UI 设计与工程实现。
