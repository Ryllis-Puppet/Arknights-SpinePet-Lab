# PRTS 语音来源契约

核验日期：2026-11-09（Asia/Shanghai）。只提交解析规则与合成测试；真实页面、游戏台词和音频留在忽略缓存中。

## 已核验来源

| 来源 | 用途 | 本地 SHA-256 |
| --- | --- | --- |
| [夕／语音记录](https://prts.wiki/w/夕/语音记录) | 根属性、实体编码、非连续编号、条件与多语种 | `f2de94b3c22583936c8a5c4ca44297414fdcf6d666371e1fffd49ce484449f86` |
| [缪尔赛思／语音记录](https://prts.wiki/w/缪尔赛思/语音记录) | 普通声音与新枝声音在同一列表的表示 | `c7a9c1cb5d3ec51c70596aaad0a9ec8c6d8553f939aa449233d09d88ba1f7de6` |
| [阿米娅／语音记录](https://prts.wiki/w/阿米娅/语音记录) | 原版身份、四种实际语种与分类对照 | `111fab987ce29c10e330c1f80156b1111768354f2fc5cd2a90f79608220b4cdb` |
| [阿米娅（医疗）／语音记录](https://prts.wiki/w/阿米娅(医疗)/语音记录) | 独立角色身份、全部类别字段为空的真实样本 | `46614ac2c6cb928374ea15594c70bc7f87e02f08d88a40fbd2bf7e8c131b23c8` |
| [泰拉大陆调查团／语音记录](https://prts.wiki/w/泰拉大陆调查团/语音记录) | 仅“联动”实际语种的样本 | `fe20b7d886a0a319307390a0863c3cfaa0ba43a5fe1a7c6237be95e2cccf6de4` |
| [当日 VoiceTable](https://static.prts.wiki/widgets/production/VoiceTable.D1bC-a9G.js) | 播放路径、直接链接、覆盖规则 | `6b7a593960d571fb96e50a4d7377832188370dd46c0a84bf5ad3c1ceb3b0322f` |
| [当日公共模块](https://static.prts.wiki/widgets/production/common.DL3tyiqA.js) | 音频主机常量 | `c2f307f1644e1e02fc27cf16bc54e4af633cc54a9f2b180c7b9ac17b75e1f3de` |

播放器脚本 URL 仅记录证据，不构成产品运行时对哈希文件名的依赖。

## 解析与媒体 URL

- 只解析 `voice-data-root`、`voice-data-item`、`data-kind-name`；不执行远程脚本。
- 根 voice key 必须与调用方确认的真实 characterId 一致。当前仅支持一个根；异常或重复结构明确拒绝。
- 编号直接读取来源，不能按 1 至 N 生成条目。
- `data-voice-base` 定义实际音频路径；文本“繁体中文”不构成独立语种。
- `日语(新枝)` 等来源标签被拆成语种“日语”和变体“新枝”；变体标签单独不足以绑定。用户已批准：同角色 ID 下完整名称唯一相等，且经该角色的 PRTS 模型表确认存在，才形成 skinBindings；未知、歧义或模型证据失败均回退默认。
- 逐语种直接链接优先；全部要求 HTTPS PRTS 主机且无凭据／非默认端口。
- 普通播放 URL 使用 `https://torappu.prts.wiki/assets/audio/{path}/{filename}`，文件名转小写、空白转下划线、`.wav` 替换为 `.mp3`。这只求值来源播放器规则，不证明具体文件存在或可解码。
- 来源 `ILLUST`（mode 1）仅对其明确允许的类别使用覆盖路径；共享类别列表按当日播放器核验。mode 2 不能被擅自解释成“所有片段都覆盖”，当前脚本实际不在该模式走 ILLUST 分支。
- 可选覆盖属性中观察到的 `{{{覆盖路径}}}` 表示未提供覆盖列表，按空列表处理；必要路径、文件名的模板占位符和未知覆盖模式拒绝。

## 类别为空的严格备用规则

医疗阿米娅的来源类别全部为空。用户已允许仅在 `data-place-type` 为空时，以已核验页面中的完整标题与完整原作条件查表分类；非空的未知类别不绕过，查表未命中仍排除。表中只含任命助理、交谈 1～3、晋升后交谈 1～2、信赖提升后交谈 1～3、闲置、干员报到、进驻设施、戳一下、信赖触摸和问候，并精确匹配各自条件。记录 `categorySource`，不按编号、文件名或模糊关键词推断。

## 筛选结果与验证范围

夕真实页面共 38 条来源记录，按已确认白名单保留 15 条，其中 9 条普通／信赖／晋升后交谈可进入随机交谈池。节日条目即使条件为空，也被排除。

凯尔希“残余”、魔王“追悼”、缪尔赛思“新枝”的 charskin_params.voice_id 均为空，但角色的 PRTS 模型表完整列出对应皮肤，语音页也有相应完整变体名。已按用户批准的严格规则绑定，模型与语音路径分别使用来源原值，不通过替换下划线等方法猜资源名。三套配套语音各 15 条普通话录音已下载、完整解码并试听，默认／专属缓存隔离及切回复用通过。

原版阿米娅（`char_002_amiya`）四种语种，保留 15 条，不需备用分类。医疗阿米娅（`char_1037_amiya3`）四种语种，保留 15 条，全部由严格备用表分类；只使用医疗身份的媒体路径。泰拉大陆调查团（`char_4077_palico`）只有“联动”一种实际语种，31 条中保留 13 条，已验证解析，未下载其录音。

夕与医疗阿米娅已分别实际下载并校验 15 条普通话录音，使用产品 AudioHost 完成真实解码与试听；下载、播放与管理 UI 已接入产品。其他语种未逐一下载，不推断其文件完整性。缺少稳定 voice_id 的情况已由用户批准的模型表＋完整名称规则覆盖，“新枝”已实际接入；模型证据缺失、不同角色及歧义匹配仍安全回退。这份契约不代表所有来源兼容，详细证据与待验收范围见 [VOICE_ACCEPTANCE.md](VOICE_ACCEPTANCE.md)。

## 本轮皮肤模型证据

2026-11-09 通过受限 PRTS fetcher 获取以下模型表；只入忽略缓存，运行时独立缓存并验证 prefix 内的精确角色身份。

| 模型表 | SHA-256 |
| --- | --- |
| [凯尔希](https://torappu.prts.wiki/assets/char_spine/char_003_kalts/meta.json) | a762941ccce2ae6bf878d2bfcf5bb538ff0752a716afa4ca0174cc69f2ff6cb9 |
| [魔王](https://torappu.prts.wiki/assets/char_spine/char_4134_cetsyr/meta.json) | e78cb224482515b0c5fba1480a85fcafae11f1fa5945913a587c52f9db996e94 |
| [缪尔赛思](https://torappu.prts.wiki/assets/char_spine/char_249_mlyss/meta.json) | 2192027314d0ea92bad01d95da4543db8e2732fddd82c7e12bb37e7ccb1e352e |
