# Operator Residence Terminal — cassette interaction specification

状态：交互与静态空间校准；完整页面方案见 [RESIDENCE_TERMINAL_FULL_DESIGN.md](RESIDENCE_TERMINAL_FULL_DESIGN.md)。尚未接入正式管理窗口。旧 HTML 原型展示抽出机构，已废弃，不得作为当前交互依据。

当前评审画面：[严丝合缝的正面](visuals/residence-front-snug-v2.png)、[标准正视展开态](visuals/residence-detail-front-v5.png)。两图只校准视觉和空间逻辑；生成文字与人物不得作为最终资产。正式实现必须由 `ProductSnapshot` 驱动，人物从经核实的 PRTS 官方 E0 图片单独装入。

## 1. 画面层级

| 层级 | 默认正面总览 | 盒体展开后 |
| --- | --- | --- |
| 顶部 | 小号英文产品名；中文产品名作为次级识别 | 保持不动，提供空间锚点 |
| 中央 | 盒体以均匀细缝嵌入墙面固定槽，显示当前干员 E0 半身构图 | 盒体始终在原槽位；镜头横向重新取景后处于画面左侧，仍为标准正视 |
| 左侧 | `ACTIVE`、干员英文名，两行说明以内 | 退让，不与详情争主次 |
| 右侧 | 克制的细线索引 | 横向取景后显露的墙面信息区，承载 `SERVICE EXTRACTION`、姓名、当前时装、模型、桌面状态与 `CHANGE OPERATOR`；这些内容与盒体人物档案同为正视，不出现悬浮信息板 |
| 底部 | 本地会话与肖像来源 | 保持固定；不再重复导航 |

默认画面不展示 `FILE NO.`、组织归属、类别、假时钟、假健康指标或完整模型 ID。它只回答：谁正在驻留、能否打开详情、到哪里管理干员。无驻留时盒体为空且主操作转为 `ADD OPERATOR`，不能沿用 `ACTIVE` 亮灯。

## 2. 角色立绘来源与构图

用户指定 PRTS 上角色对应的**官方精英 0 阶段立绘，以半身像构图展示**。PRTS 的[文件一览](https://prts.wiki/w/PRTS%3A%E6%96%87%E4%BB%B6%E4%B8%80%E8%A7%88)区分 `立绘_XXX_1.png`（E0 原始立绘）和 `半身像_XXX_1.png`（现成 E0 半身像）。[阿米娅 E0 原始立绘](https://prts.wiki/w/%E6%96%87%E4%BB%B6%3A%E7%AB%8B%E7%BB%98_%E9%98%BF%E7%B1%B3%E5%A8%85_1.png)为 1024×1024；[阿米娅 E0 半身像](https://prts.wiki/w/%E6%96%87%E4%BB%B6%3A%E5%8D%8A%E8%BA%AB%E5%83%8F_%E9%98%BF%E7%B1%B3%E5%A8%85_1.png)为 180×360。默认优先解析 E0 原始立绘并在盒体内裁成半身构图，避免放大 180px 资源；只有原图不可用时，才使用已验证存在的 E0 半身像。

这张肖像代表**干员身份**，不随当前时装变化。详情中的 `OUTFIT` 才显示实际运行的时装，避免“正在使用寰宇独奏，但画像是默认服装”的语义误读。原型内须标明 `OPERATOR PORTRAIT / ELITE 0`；正式版可以缩为辅助标签，但信息应可查。

为贴近参考图，原型只对原始图像的**显示层**施加低对比灰阶滤镜，不改写或提交 PRTS 源图；正式稿需对照彩色原图检查辨识度。原型中银灰因尚未核实高分辨率原图直链，暂用 [PRTS E0 半身像](https://prts.wiki/w/%E6%96%87%E4%BB%B6%3A%E5%8D%8A%E8%BA%AB%E5%83%8F_%E9%93%B6%E7%81%B0_1.png) 演示切换，正式实现不能以 180px 半身像作为所有角色的首选图源。

现有 `ProductSessionSelection` 和 `InstalledCatalogEntrySummary` 有 `characterName`，但没有可信的肖像文件 URL。正式实现应由 Main 侧建立单独的肖像解析/缓存服务，按 PRTS 文件页/API **确认文件存在后**保存确定的 media URL；不能只拼 `characterName + _1.png` 并假设一定存在。异格干员和别名需显式映射或显示中性缺图状态，不擅自替换为另一职业形态。来源域名继续限定在可信的 PRTS 域，资源只进本地忽略目录，不纳入仓库/安装包。

## 3. 展开：固定物体与正视横移

当前交互的总览和展开态都采用标准正视。盒体与槽位保持严丝合缝的安装关系，不能相对墙面移动、旋转或放大。展开时镜头只沿墙面横向重新取景，使盒体出现在画面左侧，右侧墙面显露为信息展示页。墙面、盒体人物档案与信息内容保持水平垂直对齐，不使用侧向透视或汇聚。顶部品牌、返回入口与底部状态属于固定的屏幕空间。二维分层与横向转场已足够，不必为此引入 3D 引擎。

结构：

```text
camera (front → horizontal reframe, zero yaw)
└─ fixed wall scene (one shared world transform)
   ├─ continuous wall panels and hairline seams
   ├─ snug slot (uniform narrow clearance)
   └─ permanently seated cassette
      ├─ E0 artwork plane, clipped inside the aperture
      ├─ glass plane
      └─ acrylic frame and fasteners
   └─ right-side information content (same wall/portrait projection)
screen-space UI chrome (masthead, back control, footer; no camera transform)
```

角色立绘、玻璃、框架、墙面与右侧信息内容共享正视坐标系；镜头横移时它们只在屏幕中换位，不产生额外透视。不能单独转盒体、单独 `skew()` 画像，或让槽位与盒体之间出现变大的空腔。基础 UI 框架在屏幕空间保持水平与位置稳定。

动效序列：点击盒体后，视口沿墙面水平移动，墙面、槽位、盒体、画像与信息页内容始终保持各自的相对位置，且没有旋转；信息页内容待横移结束后淡入。基础 UI 框架不跟随视口移动。返回时信息先退去，视口横移回总览。运动只切换查看方式，不触发任何业务命令。`prefers-reduced-motion` 时立即切换布局与焦点。键盘 Enter/Space 可展开，Esc 逐级返回；焦点移至返回按钮。

## 4. 已有人物切换

从详情点击 `CHANGE OPERATOR` 进入同窗 `OPERATORS` 目录。目录先按干员分组，再显示其有效的基建时装/模型；不可启动项保留错误原因但不可提交。选中候选只改变候选详情与局部预览，**当前盒体、左侧当前身份、Session 真值不变**。明确按钮 `SWITCH TO [NAME]` 才调用现有 `activate` 命令。

| Session 阶段 | 盒体与文案 |
| --- | --- |
| `ACTIVE` | 当前干员 E0 肖像；候选仅在目录中显示 `SELECTED` |
| `SWITCH_PREPARING` / `SWITCH_ACTIVATING` | 当前肖像保持，盒体固定件短暂转入忙碌状态；主按钮禁用，不伪造百分比 |
| 成功回到 `ACTIVE` | Main snapshot 的 active identity 改变后，先确保新 E0 肖像就绪，再以短暂遮光/交替换画；关闭目录或展示新详情 |
| `ROLLING_BACK` | 旧肖像不更换；显示正在恢复 |
| `ERROR` / `DEGRADED` | 依据实际 `session.active` 展示旧人或空盒，错误文字有明确重试/返回路径 |

切换期间不会通过连续转盘、循环翻卡或多位人物同时发光制造“多人在线”的误解。换画是**成功的结果**，而非用户点选时的预演。

## 5. 英文排版

- 英文统一用较轻字重的 `Segoe UI`，避免 `Bahnschrift` 的工业铭牌感占据整屏；中文产品名和角色原名用 `Noto Sans SC`。姓名不增加字距，只有短技术标签微量拉开。
- 顶部英文主标题在 1280×720 约 25–30px；`AMIYA` 在总览约 22–28px、详情约 36–44px；主操作 12–14px；事实字段 12–15px；技术标签 10–12px。960×540 的详情/目录采用独立网格与紧凑事实行，按钮留出明确底部空间，避免行与行、文字与按钮互压。
- 只给短大写标签加字距。干员名用接近正常的字距；长英文名允许两行或改用较小字级，不挤压盒体。中文不作逐字拉开。
- 英文优先不改变产品名称：Windows 标题和 About 保留「罗德岛干员驻留终端」。
- 整体墙面采用较亮的暖灰，槽口只形成细而均匀的装配缝；琥珀光只标记当前状态，不铺满界面。

## 6. 下一阶段实现门槛

先验证阿米娅与至少一位非阿米娅干员的 E0 肖像解析、缓存和离线回退，再把概念外框拆成可独立排版的槽口、肖像、玻璃与框架图层。场景只水平移动，不再添加透视。随后在真实 1280×720、1152×648、960×540 Electron 内容视口检查正面、展开、候选、切换中、成功、失败与无人物。所有页面仍在同一管理窗口；正式版不得把概念 PNG 当作整页背景。
