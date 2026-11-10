# 角色语音验收记录

日期：2026-11-09，Windows / Electron 44.5.1。测试使用 .cache 内独立 userData，不修改用户产品偏好或已安装角色包。真实来源和录音只保存在忽略缓存，不纳入仓库。

## 使用

运行 npm.cmd run product。在干员详情进入 **VOICE**，已有角色可点击下载、选择语种并试听；新安装角色追加可选语音任务。**SYSTEM** 可调整总开关、音量、主动交谈和默认语种，托盘／右键同步总开关。传统 CLI 实验入口不承诺接入这套产品语音。

点击及拖动结束会回应，播放中同级操作不排队；上一句结束后可再次回应。启动／换角色问候一次，同角色换装不重复问候；主动交谈间隔 3～5 分钟。战斗、养成提示、游戏标题、节日与纪念条目排除。语种有一条校验可播放即可部分生效，剩余继续下载。

## 已执行验证

| 验证 | 结果与边界 |
| --- | --- |
| npm.cmd test | 接入阶段 84 files / 634 tests PASS；本轮闲聊修正后 637 tests PASS；包含来源筛选、精确备用表、下载失败／取消／损坏、单通道仲裁、偏好原子提交与同角色语种重试竞态、重启恢复及目录联接清理边界 |
| npm.cmd run check、npm.cmd run build | 最终通过；构建仍有经典脚本不能打包及大 chunk 的提示 |
| npm.cmd run verify | 最终完整通过：634 项单元测试、类型检查、构建、4 个运行时验收文件／6 项测试，以及 player、默认／特殊／非阿米娅桌宠及切换回滚 |
| node scripts/verify-voice-audio.mjs | 实际 Chromium 解码与单通道播放、非法媒体拒绝、播放中无效校验不打断、停止、延迟读取取消、两次自有 AudioHost 崩溃后的暂停及恢复通过；使用低音量合成 WAV |
| node scripts/verify-voice-product.mjs --download | 夕真实来源／15 条录音校验／管理 UI 与 IPC／试听停止／最小化后恢复交互资格通过；桌宠工厂为轻量替身 |
| node scripts/verify-voice-product.mjs --download --interrupted | 预置上一进程的中断日志和遗留暂存文件，真实管理 UI 提示／继续按钮／清理／保留已提交录音通过；缺失文件补包由独立资源存储测试验证 |
| node scripts/verify-voice-product.mjs --medical --download | 医疗阿米娅独立身份，15 条严格备用分类录音通过相同链路；没有借用原版音频 |
| node scripts/verify-voice-production.mjs | 真实产品入口及真实 Spine 工厂，夕默认／青玉砚 100 次切换通过，最多 1 个播放器，退出后窗口释放 |
| node scripts/verify-voice-production.mjs --chat | 真实墙钟 181134ms 后实际起声；真实 renderer 在此期间自动行走 21 次，在 IDLE 开始交谈。仅隔离 fixture 固定随机下边界，正式间隔仍为 3～5 分钟；使用真实 AudioHost 与 1% 音量 |
| node scripts/verify-voice-production.mjs --smoke | 真实原生点击和拖动结束均触发语音；窗口实际移动 25px，另完成 4 次模型切换 |

AudioHost 最后一次独立验收停止确认约 **92ms**，这是一次合成音频停止样本，不能代替预热点击延迟 P95。100 次模型切换 P50 **2381ms**、P95 **3254ms**；主进程 RSS 十个样本约 182～189MiB，无单调增长。这不是长期无泄漏证明，也没有改动前基线，不能声称满足切换耗时增幅不超过 10%。第一次压力脚本因 240 秒总超时在 80 次退出，随后以 600 秒上限重跑完成 100 次；不把首轮记作通过。

## 配套皮肤修正验收（2026-11-09）

- 用户批准的规则：同角色 ID、完整名称唯一精确相等，并由对应角色 PRTS 模型表确认该皮肤存在。模型前缀身份不符则拒绝，未知／歧义默认回退。
- 本轮完整 npm.cmd run verify 退出码 0：86 files / 646 tests、严格类型检查、构建、4 个运行时验收文件／6 项测试及既有 player／desktop／切换回滚通过；新增精确绑定、缺语种回退、变体台词、缓存隔离、父任务成功皮肤过滤和模型证据重试回归。
- 残余、追悼、新枝：每套 15 条真实普通话配套录音，自动补包、完整解码、精确来源 URL、台词、试听／停止、默认切回隔离和再次换装缓存复用通过。命令为 node scripts/verify-voice-product.mjs --kalts|--cetsyr|--mlyss --download；管理页与 IPC 为实际产品，桌宠工厂是轻量替身。
- 另执行 node scripts/verify-voice-production.mjs --kalts --smoke：真实凯尔希默认／残余 Spine 模型、原生点击／拖动结束语音、同 clipId 的不同资源及 voiceSetKey、4 次切换、最多 1 个 AudioHost 和退出释放通过。
- 首次残余脚本因旧 assets 目录没有可启动的该皮肤而退出 1；没有记为产品失败或通过。脚本改为复制用户已提交模型到独立 fixture 后通过，原用户模型与偏好未写入。
- 原始来源／媒体只保存在忽略缓存中，不纳入仓库；这些样本不代表所有角色、所有语种或物理设备验收通过。

## 语音期间睡眠保护（2026-11-09）

- 87 files / 652 tests、类型检查与构建通过。FSM 的 IDLE／SIT 过期睡眠先 RED 再 GREEN；起声确认期间取消、自然结束、停止和失败的释放均有回归。
- node scripts/verify-voice-production.mjs --kalts --sleep：隔离数据、真实凯尔希模型和录音，将桌宠本身的空闲时间设到睡眠阈值之后，确认发声中不入睡、不停播；停止与短录音自然结束后均释放保护，可按原空闲时长睡眠。没有监视系统全局输入或缩短正式睡眠阈值。
- 补验发现无条件重排会清除 MOVE_FINISHED 定时器；在有足够行走空间的真实窗口先复现停止后仍 MOVE，再修为仅 IDLE／SIT 重排，最终通过。早期一次夹具调用因当前已在 MOVE 而退出，随后修正夹具；没有记为通过。
- 同轮 4 次真实默认／残余切换、独立音频资源、最多一个播放器及退出释放通过。完整日志为 .cache/voice-sleep-native-final.log，证据目录为 .cache/voice-production-Z3ZwpM/。

## 本地证据

- 本轮完整验证：.cache/voice-outfit-final-verify.log（部分 Chromium 缓存／Service Worker 数据库输出告警，测试退出码 0、渲染 runtime errors 为 0，未据此声称消除了这些既有告警）。
- 皮肤语音：.cache/voice-outfit-kalts-final.log、voice-outfit-cetsyr.log、voice-outfit-mlyss.log；真实模型：.cache/voice-outfit-native.log、.cache/voice-production-QXTjIm/。
- 接入阶段完整验证：.cache/voice-delivery-final-verify.log；闲聊修正后全量单元测试：.cache/voice-chat-tests.log（637 项），类型检查及构建通过。
- 闲聊真实计时：.cache/voice-chat-native.log、.cache/voice-production-HS1A6a/chat-report.json。
- 100 次切换：.cache/voice-production-stress-final.log、.cache/voice-production-aqi2SN/report.json。
- 原生操作：.cache/voice-production-gesture-verified.log、.cache/voice-production-W4kYq3/。
- 管理页截图：.cache/voice-product-acceptance/voice-ready.png、voice-system.png；医疗样本在 .cache/voice-medical-acceptance/。

独立代码复审发现的停止／抢占延迟、偏好落盘取消、管理页隐藏后资格、同角色离线重试覆盖较新选择、暂存清理穿越目录联接等问题已修复并补回归。未把 mock 通过当作真实音频通过。

## 待完成的专项

- Windows 物理锁屏／解锁、休眠／唤醒、音频输出设备热切换及全屏场景的人工听感验收。代码和自动测试覆盖对应抑制／失败路径，尚无上述物理操作结论。
- 预热点击延迟 P95、完整设计预算故障矩阵和模型切换性能前后对照。
- 长时间运行观测。
- 尚未逐一验证所有配套皮肤；未核实模型表或名称存在歧义时继续使用默认包，不把三个样本通过当作全量角色兼容。

以上项目未记为 PASS；其余解析样本也不等于所有角色／语种兼容。来源范围见 [VOICE_SOURCE_CONTRACT.md](VOICE_SOURCE_CONTRACT.md)。

睡眠修正最终完整 npm.cmd run verify 退出码 0：87 个测试文件／652 项单元测试、严格类型检查、构建、4 个运行时验收文件／6 项测试和既有桌宠／模型切换回滚通过。日志：.cache/voice-sleep-final-verify.log。Chromium 缓存输出的既有告警保留，不视为已修复或测试断言失败。
