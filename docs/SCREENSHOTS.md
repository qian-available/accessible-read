# 实际使用截图说明

拍摄日期：2026-12-05。运行环境：Windows、Microsoft Edge、实际加载的 Accessible Read 扩展。

这些图片记录了扩展实际运行时的界面和交互状态。网页截图使用在线访问的 [MDN《认知无障碍》](https://developer.mozilla.org/zh-CN/docs/Web/Accessibility/Guides/Cognitive_accessibility)；PDF 截图使用该文章经浏览器打印得到的八页 PDF，并在扩展自己的 PDF 阅读器中实际打开。

朗读场景实际启动了本机的 Microsoft Huihui 中文系统语音，包含连续朗读、暂停和 PDF 原文高亮。工具栏弹窗通过浏览器的扩展按钮实际打开。自定义 API 图片展示实际配置窗口，使用本地示例地址，密钥为空。

拍摄使用独立的临时浏览器配置。仓库只保存以下 16 张界面截图；浏览器配置、打印输入文档、拍摄脚本和调试记录均留在仓库外。截图保留原始 PNG 像素，未拼接或重绘界面。

| 图片 | 展示内容 |
| --- | --- |
| [01-web-sentence-buttons.png](images/01-web-sentence-buttons.png) | 真实网页中的句旁朗读按钮 |
| [02-web-continuous-reading.png](images/02-web-continuous-reading.png) | 连续朗读、原文高亮与迷你播放器 |
| [03-floating-playback-panel.png](images/03-floating-playback-panel.png) | 网页内悬浮控制面板 |
| [04-pause-and-resume.png](images/04-pause-and-resume.png) | 实际暂停后的继续操作 |
| [05-web-text-selection.png](images/05-web-text-selection.png) | 网页选区与划词工具条 |
| [06-native-toolbar-popup.png](images/06-native-toolbar-popup.png) | 浏览器原生扩展弹窗 |
| [07-voice-and-speed-settings.png](images/07-voice-and-speed-settings.png) | 语音、语速、音调与音量 |
| [08-system-voice-picker.png](images/08-system-voice-picker.png) | 实际检测到的系统语音 |
| [09-sentence-and-selection-settings.png](images/09-sentence-and-selection-settings.png) | 句旁按钮和高亮偏好 |
| [10-keyboard-shortcuts.png](images/10-keyboard-shortcuts.png) | 网页内快捷键与划词偏好 |
| [11-custom-tts-configuration.png](images/11-custom-tts-configuration.png) | 自定义 TTS API 配置窗口 |
| [12-dark-theme-settings.png](images/12-dark-theme-settings.png) | 实际切换后的暗色设置页 |
| [13-pdf-document-and-outline.png](images/13-pdf-document-and-outline.png) | PDF 原文与章节目录 |
| [14-pdf-text-selection.png](images/14-pdf-text-selection.png) | PDF 原文中的选区与划词工具条 |
| [15-pdf-reading-highlight.png](images/15-pdf-reading-highlight.png) | PDF 实际朗读时的原文高亮 |
| [16-pdf-focused-reading.png](images/16-pdf-focused-reading.png) | 收起侧栏后的 PDF 阅读空间 |

## 来源与授权

截图中的 MDN《认知无障碍》文章由 Mozilla Contributors 编写，正文依据 [CC BY-SA 2.5 或后续版本](https://creativecommons.org/licenses/by-sa/2.5/) 提供，详见 [MDN 的版权与授权说明](https://developer.mozilla.org/en-US/docs/MDN/Writing_guidelines/Attrib_copyright_license)。网页内容保留原貌；PDF 为原文的打印排版。

本项目提供的这些截图同样按 CC BY-SA 2.5 提供。截图中的第三方标识、网站界面及其他第三方素材仍归各自权利人所有。程序源码的 MIT 授权见根目录 [LICENSE](../LICENSE)。
