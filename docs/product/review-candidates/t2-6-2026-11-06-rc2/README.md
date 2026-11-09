# T2.6 RC2 · 首页信息区统一修正

状态：待用户最终验收。RC1 保留，不覆盖。

预览：http://127.0.0.1:48735/

运行：`node docs/product/review-candidates/t2-6-2026-11-06-rc2/serve.mjs`

姓名区按实际字体宽度自动换行，底部英文基线统一为317.5；中文和多行英文整体向上扩展。所有角色的状态、DESKTOP OPERATOR、VIEW DETAILS 使用相同基准线349/390/435，不因长姓名隐藏说明或下移状态。完整姓名保留可访问名称。

包含独立界面及六套现有本地 Spine 资源；35 个运行文件的来源和 SHA-256 见 candidate.json。原型仍不连接真实后台，不更改正式 Electron 程序。角色肖像缺失的明确占位与本次排版修正分开处理。

验收证据与范围见 ../../T2_FINAL_ACCEPTANCE_2026-11-06.md。
