# 罗德岛干员驻留终端 · 可编辑设计稿 R06

2026-11-03。此轮交付为 Figma 设计稿，未接入正式 Electron 管理窗口。

[打开 Figma 首页](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-2) · [本地截图评审页](visuals/residence-review-r06.html)

文字、行列、按钮与状态均为可编辑图层。盒体材质与 PRTS 官方阿米娅精英0立绘为独立图片。Figma 环境没有 Segoe UI，因此本轮采用已确认可用的 Manrope Light / Regular 与 Noto Sans SC Light / Regular；是否作为最终产品字体仍待视觉评审。

## 画面索引

| 尺寸 | 画面 | Figma |
| --- | --- | --- |
| 1280×720 | Presence 总览 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-2) |
| 1280×720 | Service Extraction | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-29) |
| 1280×720 | Operators 候选选择 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-68) |
| 1280×720 | Add Operator 搜索结果 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-104) |
| 1280×720 | System | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-144) |
| 1280×720 | 空驻留 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-184) |
| 1280×720 | 切换准备中 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-215) |
| 1280×720 | 回滚恢复中 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-252) |
| 1280×720 | 安装中 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-292) |
| 1280×720 | 部分安装失败 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-334) |
| 1280×720 | 系统恢复失败 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-376) |
| 960×540 | Service Extraction | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-417) |
| 960×540 | 目录长名称与滚动区域 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-456) |
| 960×540 | 安装中 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-493) |
| 960×540 | 系统错误 | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-532) |
| 1152×648 | Service Extraction | [打开](https://www.figma.com/design/sTIP8iFzM1hWQS6s4UWMsE?node-id=8-573) |

## 本轮核对结果

已根据截图修正首页多行说明裁切、目录第三行与切换按钮重叠、960×540 安装和系统错误页底部拥挤。最后一轮截图检查通过的画面：1280 总览、1280 详情、1280 安装部分失败、960 安装进度、960 系统错误。

Figma Starter 的 MCP 调用额度在此后用尽。目录长名称修订已写入，但最后一次截图请求被额度限制拒绝；空态、切换、回滚及 1152 详情也尚未完成最终一轮截图复核。不能把全部 16 个画面标为视觉验收通过。

## 继续深化时需处理

- 当前盒体材质已恢复少量琥珀色，但外侧机械框仍比获认可的静态图更突出，需继续校准材质与装配边界。
- 图片为 PRTS 阿米娅本体 E0。设计中的当前时装示例 `寰宇独奏` 与医疗形态搜索示例需要分开；下次编辑将当前本体示例改为 `DEFAULT`，正式实现必须按职业形态核实肖像，不得复用错误职业的图。
- 目录长名称候选、部分失败展开详情、空态和回滚状态仍需最终截图核对。列表滚动提示需要在交互实现中替换为真实滚动区域。
- 当前为静态可编辑设计，未连接导航、按钮、真实状态快照或镜头横移。正式窗口仍使用既有界面。

设计底稿与实现原则见[完整界面方案](RESIDENCE_TERMINAL_FULL_DESIGN.md)。本轮使用 Figma 插件及 `figma-use`、`figma-generate-design` 工作流；盒体素材上传已获用户明确授权。
