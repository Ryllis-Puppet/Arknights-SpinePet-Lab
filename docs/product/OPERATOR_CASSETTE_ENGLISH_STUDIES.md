# Operator Residence Terminal — English-first studies

状态：视觉探索；主界面与展开交互已由 [cassette interaction specification](OPERATOR_CASSETTE_INTERACTION.md) 深化，图中生成的人物不再作为肖像资源。非正式 UI / 尚未接入 Electron。2026-11-02。

用户要求英文作为主要界面文字，并继续探索参考图的暖灰实体终端风格。三张图共用材质语言，但改变装置与信息的空间关系。画幅为 16:9；生成图的字体形状与极小字不能作为正式排版依据。

## Center cassette

![Center cassette](visuals/english-center-cassette.png)

前视、近似对称，盒体像整台终端的核心。`AMIYA` 与 `ACTIVE` 在左，任务入口在右。最忠于用户参考图，但中心模块占据大半宽度；正式窗口缩至 960×540 时需要审慎压缩盒体，避免文字缩得过小。图中左侧的 `FILE NO.`、`CLASS` 等是生成图添加的装饰性字段，正式版不得照搬。

## Service extraction

![Service extraction](visuals/english-service-extraction.png)

盒体从左侧机槽抽出，右侧形成完整的信息与操作区。实体动作更清楚，也能让 `CHANGE OPERATOR` 与当前会话事实保持在同一视线。当前首选；正式动效只能对应真实 Session 状态，不把单纯浏览候选画成已经换人。

## Horizontal inspection

![Horizontal inspection](visuals/english-horizontal-inspection.png)

横置的光学托盘给角色留下正常比例的中心内页，状态与更换操作排在下方。导航改在顶部，适合宽屏。弱点是大量横向玻璃未提供更多信息，960×540 时上下两层可能相互挤压；不宜直接作为生产总览。

## Terminology and typography

| UI string | Meaning | Source of truth |
| --- | --- | --- |
| `PRESENCE` | 当前桌面驻留总览 | `session.active` / `session.phase` |
| `OPERATORS` | 本地已安装干员 | `catalog` |
| `INSTALL` | 准确名称搜索及资源安装 | `search` / `characterInstall` |
| `DIAGNOSTICS` | 只读状态与错误信息 | Main snapshot |
| `ACTIVE` | 会话成功激活 | `session.phase === ACTIVE` |
| `MODEL / BASE` | 基建模型 | 已安装 model descriptor |
| `CHANGE OPERATOR` | 前往干员选择，不直接执行切换 | 页面导航 |

正式界面应使用 `DESKTOP / ACTIVE` 或明确的本地会话状态，不沿用生成图的 `DESKTOP / CONNECTED`：后者容易被误解为网络连接。`RHODES ISLAND / OPERATOR RESIDENCE TERMINAL` 作为英文主标题；中文法定产品名「罗德岛干员驻留终端」在 About、窗口标题与必要的二级品牌位置完整保留。英文名称只是界面表达，不改变包名或产品名称。

英文正式字体推荐本机已安装的 `Bahnschrift` 用于标题、编号和导航，正文可用 `Segoe UI`。字距只加在 11–13px 的短大写标签，`AMIYA` 等大标题用紧凑字距；不把中文逐字撑开。字体与字距必须在 1280×720、1152×648 和 960×540 的实际 Electron 内容视口校验。生成图的中文品牌字形和微文案需由真实字体重排。

三张 PNG 都是视觉参考，不能作为页面背景。正式版应构建可读、可操作的 DOM，并以现有 `ProductSnapshot` 驱动状态；物件层可用有限的分层素材和 CSS 透视实现，不能为概念图的机械细节增加虚假的业务命令。
