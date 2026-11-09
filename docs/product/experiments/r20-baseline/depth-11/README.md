# T1.2 · 固定A方案／统一字级／双行姓名

预览：http://127.0.0.1:48731/ 。生成：`node scripts/design/build-type-system.mjs`；服务：`node scripts/design/serve-depth-experiments.mjs 11`。

固定A方案：标题左置、品牌右置，二者基线统一到75。移除B/C及切换工具。保留盒体几何、档案夹层、人物、滤镜、呼吸、玻璃和菜单效果。

字体定义唯一入口：`scripts/design/residence-type-tokens.json`。每个文字节点声明data-type-role，禁止按元素单独配置字号。Manrope只使用已有300/400字重；中文项目名沿用Noto Sans SC 400。

| 角色 | 用途 | 常规／紧凑显示字号 | 字重 |
| --- | --- | --- | --- |
| title | 页面标题 | 28／24px | 300 |
| identity | 当前人物中文名、英文名 | 24／22px | 300 |
| body | 菜单、说明、VIEW DETAILS | 14／14px | 400 |
| caption | 品牌、ACTIVE、LOCAL、中文项目名、铭牌姓名与编号 | 12／12px | 400 |
| print | 材质内档案文字 | 10个场景单位，随盒体缩放 | 400 |
| archive-number | 材质内档案大编号 | 48个场景单位，随盒体缩放 | 300 |

紧凑断点按实际画面宽度1100设置。四种界面角色以最终显示像素为准，字体不再跟随整幅SVG一起缩小；仅两个材质内文字角色保留物理比例。printed角色为远景档案印刷，不承担导航或操作说明。评审工具栏统一12px，不属于产品内容。

原问题：标题27／姓名29，主次倒置；辅助信息混用11、11.5、12；功能文字混用14、15并采用各自最低值；夹层印刷混用7、7.5、8.5。现统一为上述角色，不再维护零散字号。

验证：生成1280／1152／960三种渲染；浏览器常规尺寸实测title28、identity24、body14、caption12，字重300/400正确；960×540实测24／22／14／12，页面scrollWidth/Height=960/540，工具栏底527.99，无文字重叠，临时视口已恢复。此为独立原型，未替换正式产品窗口。

## T1.1 双语标注

按用户确认保留左侧人物信息、右侧菜单布局。英文姓名后添加缪尔赛思；OPERATORS／SYSTEM后分别增加干员／系统译文，仅对应菜单行悬停时显现，180ms透明度过渡，移出隐藏。所有新增中文使用现有caption角色12px／400，不新增字号；中英文间距统一16显示像素。减少动态效果偏好下取消过渡。

原中文字体只包含项目名字符，现通过Google Fonts官方接口补齐需要的简体中文字符，仍为Noto Sans SC 400。字体子集嵌入HTML，预览不依赖网络。缓存文件：`.cache/design-assets/NotoSansSC-Bilingual-Regular.ttf`；字体服务来源：`https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400`（按所需文字请求子集）。

浏览器实测：初始译文透明度[0,0]，悬停OPERATORS为[1,0]，悬停SYSTEM为[0,1]，移出恢复[0,0]；960×540姓名及两项译文均在画面内，页面无滚动。静态PNG明确导出非悬停状态，避免resvg对tspan透明度处理不同导致译文误显示。视口已恢复。

## T1.2 双行姓名（当前）

中文名移至英文名上方，两行共用identity角色、同一左边缘x109，字号24／22px、字重300。identity增加leading=32／compactLeading=30，按最终显示像素保持行距。英文基线保持317.5，中文基线由行距反算；两行姓名紧密成组，ACTIVE／说明／操作在其下方延续既有对齐。未修改菜单译文和其他功能。

补充官方Noto Sans SC 300中文姓名子集，缓存为`.cache/design-assets/NotoSansSC-Identity-Light.ttf`，HTML嵌入300字重，与英文轻字重对应。PNG渲染使用该字体内部家族名Noto Sans SC Light，保证导出字重与浏览器一致。

已重新生成三种尺寸；浏览器960×540实测两行均22px／300，基线差30px；无重叠、无滚动，视口已恢复。
