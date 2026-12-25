<p align="center"><img src="https://junforge-dev.github.io/Zhiye/images/icon.png" width="76" alt="纸页"></p>
<h1 align="center">纸页 · Zhiye</h1>
<p align="center"><strong>让 AI 编辑本地 Markdown，用纸页阅读、检查和复习。</strong></p>
<p align="center">
  <a href="#下载与安装">下载 1.17.1</a> ·
  <a href="https://junforge-dev.github.io/Zhiye/">项目主页</a> ·
  <a href="guides/README.md">使用指南</a> ·
  <a href="https://github.com/junforge-dev/Zhiye/issues">反馈问题</a>
</p>

![纸页 Mac 版在 Markdown 正文中运行波形演示，拖动滑块即可比较两条曲线](https://junforge-dev.github.io/Zhiye/images/mac-waveform.png)

## 配合 AI 写笔记

1. **打开文件夹。** 在纸页里选择现有笔记目录，Markdown、HTML 和图片都留在原处。
2. **让 AI 改原文。** 右键笔记，选择「复制文件路径」，把路径和修改要求交给能读写本地文件的 AI 工具。也可以用 Typora 编辑。
3. **刷新看效果。** 保存后按 **⌘R** 或 **Ctrl+R**，纸页会重读当前笔记并更新文件树。阅读和搜索都在本机完成。

在 Mac 版中，可以用下面的提示词让 AI 写一篇像首图那样的交互笔记。

> 请写一篇 Markdown 笔记，解释整体延迟和不同频率分别延迟对波形的影响。在正文中单独放一个 `zhiye-demo` 代码块，用内联 HTML、SVG 和 JavaScript 画出原始波形和延迟后的波形，让我拖动滑块比较变化。只生成一个 `.md` 文件。

[查看示例笔记](guides/波形与延迟.md) · [完整提示词](guides/给%20AI%20的提示词.txt) · [交互演示模板](guides/交互演示模板.md)

## 阅读与查找 · Windows 和 Mac

| 搜索正文，直接跳到匹配段落 | 固定章节目录，调整版心与配色 |
| --- | --- |
| <img src="https://junforge-dev.github.io/Zhiye/images/windows-search.png" width="415" alt="Windows 版搜索旧车票并在正文高亮结果"> | <img src="https://junforge-dev.github.io/Zhiye/images/mac-reading-warm.png" width="415" alt="Mac 版暖纸主题，正文包含表格、引用和右侧目录"> |

隐藏 `assets` 等资源目录后，正文仍能显示配图。数学公式、代码、表格和 Mermaid 图表直接排版，长文可以从上次读到的位置继续。

## 标注、复习与分享 · Mac

| 划出重点，旁边写批注 | 把重点变成问题，按计划复习 |
| --- | --- |
| <img src="https://junforge-dev.github.io/Zhiye/images/mac-annotations.png" width="415" alt="深色主题下的跨段高亮、下划线和批注列表"> | <img src="https://junforge-dev.github.io/Zhiye/images/mac-review-today.png" width="415" alt="今日复习按问题回忆，选择掌握程度"> |

标注保存在本机，不改写 Markdown。AI 改稿后，纸页会根据原文和上下文尝试找回标注。复习问题可以独立保存，也可以关联整篇笔记。

| 在正文里调参数、看变化 | 分享单篇网页，读者用浏览器打开 |
| --- | --- |
| <img src="https://junforge-dev.github.io/Zhiye/images/mac-diagram-demo.png" width="415" alt="Mermaid 流程图下方的灰阶映射演示"> | <img src="https://junforge-dev.github.io/Zhiye/images/shared-page.png" width="415" alt="分享网页中的公式、流程图、交互演示和目录"> |

配置[分享服务](share/README.md)后，只有点击「创建链接」或「更新原链接」才会上传。**默认包含演示代码和嵌入的 HTML 附件**，请先检查其中的敏感数据。批注和复习记录留在本机。

## 下载与安装

| 纸页 1.17.1 | 安装方式 |
| --- | --- |
| [Mac · DMG](https://github.com/junforge-dev/Zhiye/releases/download/v1.17.1/Zhiye-1.17.1-macOS-arm64.dmg) | Apple 芯片，macOS 14 及以上。打开后拖入「应用程序」 |
| [Windows · EXE](https://github.com/junforge-dev/Zhiye/releases/download/v1.17.1/Zhiye-1.17.1-Windows-Setup.exe) | Windows 10 22H2 或 11，支持 x64 和 ARM64。按向导安装 |
| [Windows 免安装 · ZIP](https://github.com/junforge-dev/Zhiye/releases/download/v1.17.1/Zhiye-1.17.1-Windows-Portable.zip) | 完整解压后打开 `Zhiye.exe` |

Mac 版未经 Apple 公证，Windows 版未做发布者签名。请从 [GitHub Release](https://github.com/junforge-dev/Zhiye/releases/latest) 下载并核对 [SHA-256](https://github.com/junforge-dev/Zhiye/releases/download/v1.17.1/SHA256SUMS.txt)。
