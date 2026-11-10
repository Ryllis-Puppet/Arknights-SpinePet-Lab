# 项目整理与代码审查（2026-11-10）

后续修复状态见 [逐项修复记录](2026-11-10-fixes.md)。下面保留审查时的问题与证据，便于核对修复前后的行为。

本轮针对当前工作区进行审查，包含开始前已有的未提交修改和新增语音、后台校验代码，不是只比较某一次提交。新增项目导航和本报告，并在 README 增加入口；没有移动历史设计文件、删除素材或修改功能实现。

## 结论与处理顺序

目前常规检查通过，但异常路径存在下列问题。建议先处理安装和会话状态恢复，再处理位置保存、取消与语音边界，最后修正请求限速。以下均为需要修复的 P2 问题；并不表示每次使用都会发生。

| 编号 | 问题 | 用户能感受到的影响 |
| --- | --- | --- |
| 1 | 安装依赖该角色全部立绘成功 | 无关时装图片坏了，当前角色模型也装不上 |
| 2 | 纹理校验没有检查图片能否解码 | 显示安装成功，实际启动失败，重试还可能跳过坏包 |
| 3 | 切换前保存位置失败，状态没有恢复 | 一直显示正在切换，换角色、换装按钮持续禁用 |
| 4 | 窗口关闭没有同步产品会话 | 桌宠已消失，界面还显示正在驻留，重启同角色无效 |
| 5 | 产品退出使用临时位置保存句柄 | 特效期间退出，重启后桌宠位置可能偏移 |
| 6 | 可选编号查询不响应安装取消 | 点取消后仍等待，退出程序也可能拖延数十秒 |
| 7 | 系统恢复被当作已经解锁 | 电脑恢复但仍锁屏时，语音资格被错误恢复 |
| 8 | 音频播放请求超时没有撤销渲染器任务 | 界面认为播放失败，旧语音却可能随后突然响起 |
| 9 | 并发请求会绕过限速间隔 | 请求集中发出，增加被站点限流和下载失败的概率 |

## 具体证据

### 1. 无关时装立绘失败会阻断模型安装

- 位置：[operator-appearance.ts](../../src/main/product/operator-appearance.ts:166)、[product-generation-installer.ts](../../src/main/product/product-generation-installer.ts:63)、[product-entry.ts](../../src/main/product/product-entry.ts:94)。
- `prepare()` 虽接收当前皮肤，实际逐一等待该角色的所有立绘；安装器在进入模型安装前等待它，图片异常会直接传到安装失败分支。
- 复现：默认和精英二立绘有效，无关时装立绘返回 404，安装默认模型。实际尚未调用资源代际存储便报错，`generationStoreCalls: 0`。
- 影响：不只是多下载一些图片；任一无关时装图片失败，可能使该角色所有待装模型均失败。
- 建议：将装饰图片与模型安装的成功条件分开，按当前所需外观准备图片，给可选图片提供失败降级。
- 现有测试覆盖图片全部成功和编号失败，没有覆盖非当前外观图片失败。

### 2. 无效图片也能被标记为有效模型资源

- 位置：[validator.ts](../../src/main/validator.ts:45)、[runtime-validator.ts](../../src/main/runtime-validator.ts:155)、[character-install-coordinator.ts](../../src/main/product/character-install-coordinator.ts:136)。
- 文件检查比较大小与哈希；这些数值由下载到的内容本身生成。运行时检查使用占位纹理，并没有解码实际 PNG。
- 复现：保留真实银灰 skeleton 和 atlas，把纹理替换为 HTML 错误页，并按下载器实际做法记录其大小和哈希。真实 GenerationStore 提交成功，InstalledCatalog 返回 `VALID`、`launchable: true`。
- 触发：服务器或代理用 HTTP 200 返回错误页，或初次下载得到无法解码的 PNG。下载后遭到修改的文件仍会被已有哈希校验发现，这与本问题不同。
- 影响：坏包被误认为可启动，实际渲染失败；批量重试中的 `validInstalled()` 还会跳过它。
- 建议：提交前验证真实图片的格式和解码结果，保留已有哈希校验。
- 现有损坏测试主要修改已登记哈希的文件，没有覆盖“下载到的内容从一开始就不是有效图片”。

### 3. 切换前保存位置失败，界面停在准备切换

- 位置：[desktop-session-coordinator.ts](../../src/main/product/desktop-session-coordinator.ts:151)、[desktop-switch.ts](../../src/main/desktop-switch.ts:89)、[management-model.ts](../../src/renderer/management-model.ts:63)。
- 触发：角色 A 运行时，位置文件由于磁盘满或权限问题无法保存，此时切换到 B。
- `savePosition()` 的异常直接向上传播，coordinator 只有清理内部标志的 `finally`，没有恢复公开 session 状态的 `catch`。
- 复现：注入位置保存 EACCES，旧渲染器已恢复运行，但 session 仍是 `SWITCH_PREPARING`，目标仍是 B，错误信息为空。
- 影响：管理页面持续认为切换忙碌，相关按钮被禁用；关掉再打开管理窗口也不会清除此状态。重启或另一路菜单操作才可能恢复。
- 建议：覆盖切换全过程的异常恢复，确保公开状态与仍在运行的旧桌宠一致。

### 4. 桌宠窗口关闭后，会话状态没有更新

- 位置：[desktop-session.ts](../../src/main/desktop-session.ts:71)、[desktop-session-coordinator.ts](../../src/main/product/desktop-session-coordinator.ts:139)。
- 触发：聚焦桌宠后通过 Alt+F4 等方式关闭窗口，产品进程因托盘继续运行。
- 窗口关闭会释放底层 DesktopSession，但 coordinator 仍持有旧 runtime，并保留 `ACTIVE`。同身份激活直接返回成功，不检查窗口是否已经销毁。
- 复现：通过真实 factory 和 coordinator、内存窗口触发关闭，得到 `destroyed: true`、session 仍 `ACTIVE`；再次启动同角色返回成功，工厂创建次数仍为 1。
- 影响：桌宠消失，管理页仍显示正在驻留；重新启动同角色不会创建窗口。切换其他角色还可能操作已经销毁的渲染器，并触发问题 3 的状态滞留。
- 建议：将窗口关闭同步到会话管理器，并允许重新创建已关闭的会话。

### 5. 产品退出可能保存特效扩窗的位置

- 位置：[main.ts](../../src/main/main.ts:1666)，关联第 1500、1928、1946、1958 行。
- 产品模式把 `sessionFactory` 直接交给 coordinator，绕过会替换 `pendingExitSession` 的 `activate()` 包装。退出时仍可能取到创建窗口时的临时句柄。
- 临时句柄保存 `getContentBounds()` 的当前左上角；正式 runtime 的 hook 保存 `activeArea.homePlacement` 和 `homeAnchor`。
- 复现：通过真实 Special 事务、生产 factory、退出控制器的内存端口，普通位置为 `(500,400)`，向左/上扩窗后退出保存 `(420,280)`。
- 影响：特效期间退出，重启后的驻留位置偏移；自动行走期间退出也可能把临时行走位置写入持久位置，而附近活动锚点没有一起更新。
- 建议：产品退出统一使用当前正式 runtime 的保存 hook，临时句柄只用于启动失败清理。
- 现有 Special 循环复位验收通过，但未覆盖产品工厂接线下的“扩窗尚未完成便退出”。

### 6. 编号查询忽略安装的取消信号

- 位置：[operator-appearance.ts](../../src/main/product/operator-appearance.ts:91)，关联第 118、120 行；[character-install-coordinator.ts](../../src/main/product/character-install-coordinator.ts:125)。
- `profile()` 等待可选 `archiveCodes()`，后者创建自己的请求截止时间，却没有接收安装的父取消信号。
- 复现：等待编号请求时取消安装，父 signal 已取消，编号请求 signal 仍未取消，安装 Promise 继续等待；完成编号请求后才传播取消。
- 影响：点取消后不能及时结束；退出流程等待安装结束，也可能被拖住。一轮编号查询的三次 12 秒请求加退避可约 37 秒。
- 建议：父取消能够立即中断当前安装的等待，并明确共享元数据请求与单个调用者的取消关系。

### 7. 从睡眠恢复会错误清除锁屏状态

- 位置：[product-voice.ts](../../src/main/voice/product-voice.ts:81)。
- `lock-screen` 和 `suspend` 共用将 `locked` 设为 true 的回调；`unlock-screen` 和 `resume` 共用将它设为 false 的回调。
- 复现：实际注册的回调依次收到 `lock-screen → suspend → resume`，始终没有收到 `unlock-screen`。使用真实 VoiceService/Coordinator 和模拟系统事件，恢复前试听播放数为 0，恢复后变成 1。
- 影响：系统恢复到锁屏界面时，语音资格已经恢复。是否立即响起还取决于其他播放条件，但锁屏抑制已经失效。
- 建议：分别保存锁屏、挂起状态；恢复系统不应被等同于用户解锁。

### 8. 播放超时没有撤销已派发的播放任务

- 位置：[audio-host.ts](../../src/main/voice/audio-host.ts:114)，关联第 47 行；[audio-renderer.ts](../../src/renderer/audio-renderer.ts)。
- 播放命令 15 秒没有应答后，只删除等待项、拒绝 Promise 和清除主进程 active；没有向音频页面发送 stop，也没有作废页面中的旧解码任务。
- 复现：运行实际 Host 和 renderer 源码，延迟音频解码。触发真实超时回调时播放返回 `Audio host timeout`，开始播放次数为 0；随后完成原解码，实际 renderer 调用 `source.start()`，次数变成 1。派发命令仍只有 play，没有 stop。
- 影响：界面认为播放失败、播放占用及防睡眠已释放后，旧音频仍可能迟到起声。
- 建议：超时后撤销相应播放任务，并让渲染器拒绝已经过期的请求。
- 这属于异常慢解码或音频队列堵塞路径；正常音频播放验收通过。

### 9. 请求限速不能保证并发间隔

- 位置：[fetcher.ts](../../src/main/fetcher.ts:11)。
- 多个请求同时读取同一个 `lastRequestAt`，算出相同等待时间；醒来后一起发出，没有排队或预约各自的时间段。
- 复现：替换网络适配器为内存 Response，先发 1 个请求，再并发发 5 个。记录相对起始时间 `[0,360,360,361,361,361]` 毫秒，后 5 个集中在约 1 毫秒内，而非各间隔 350 毫秒。
- 影响：安装、语音和立绘同时请求时，README 描述的串行限速不成立，增加上游限流、429 和偶发失败的概率。复现没有访问真实站点，也没有证明真实站点已经限流。
- 建议：用共享队列或原子预约请求时间实现间隔，并验证排队中的取消。

## 本轮验证

| 检查 | 结果 |
| --- | --- |
| `npm run check` | 通过 |
| `npm test` | 89 个文件，676 项全部通过 |
| `npm run build` | 通过；存在现有的大于 500 kB bundle 提示 |
| `npm run test:acceptance:runtime` | 5 个文件，7 项全部通过；包含实际模型、包恢复、后台校验、GPU 纹理颜色及音频 |
| `npm run test:player` | 通过，6 个动画、1227 帧、0 运行错误 |
| `npm run test:desktop` | 通过，点击、拖动、缩放、坐卧、透明区域等 |
| `npm run test:special` | 通过，特效扩窗与恢复循环 10 次 |
| 异常流程复现 | 立绘阻断、坏纹理、取消延迟、桌面生命周期和限速均保留本地复现证据；语音用实际源码与模拟系统/解码端口复现 |

首次单元测试受沙箱临时目录重命名、本机连接和目录链接权限影响。改用项目内临时目录并在允许这些操作的环境复跑后全部通过，未把环境限制当作功能缺陷。

测试日志及本地复现位于 `.cache/project-audit/`，该目录已忽略，不作为正式素材提交。主要脚本：`portrait-block-repro.mjs`、`invalid-texture-repro.mjs`、`portrait-cancel-repro.mjs`、`desktop-lifecycle-repro.mjs`、`repro-voice-lock-resume.mjs`、`repro-voice-timeout.mjs`；限速结果为 `rate-limit-repro.json`。这些脚本已复跑通过对应缺陷断言，表示问题能够被重现，并非问题已修复。源码更新后应重新构建再运行依赖 dist 的复现。

本轮未执行完整 `npm run verify`，未重跑非阿米娅桌宠和连续切换专项；未进行真实系统锁屏/睡眠和物理显示器热插拔。语音故障通过事件与解码适配器复现，不将其写成真实锁屏实机验收。也没有进行联网依赖漏洞扫描。检查通过代表已运行的范围通过，不能抵消上述异常路径缺陷。
