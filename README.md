<p align="center"><img src="docs/images/icon.png" width="76" alt="纸页图标"></p>
<h1 align="center">纸页 · Zhiye</h1>
<p align="center"><strong>让 AI 写笔记，用纸页读懂它。</strong></p>
<p align="center">打开本地 Markdown 和 HTML，在同一处阅读、标注和复习。</p>
<p align="center">
  <a href="https://junforge-dev.github.io/Zhiye/">项目主页</a> ·
  <a href="#下载与安装">下载 1.21.0</a> ·
  <a href="guides/README.md">使用指南</a> ·
  <a href="guides/给%20AI%20的提示词.txt">给 AI 的提示词</a>
</p>

[![在纸页中阅读波形笔记，拖动滑块对比两种延迟](docs/images/mac-waveform.png)](docs/images/mac-waveform.png)

## 配合 AI 写笔记

让 AI 把学习材料整理成 `.md`，用纸页打开笔记所在的文件夹。让 AI 继续改稿，或在 Typora 里自己编辑。保存后，纸页会标出当前文章的变化，点一下就能逐处查看。

[波形示例](guides/波形与延迟.md) · [交互演示模板](guides/交互演示模板.md) · [生成复习题的提示词](guides/给%20AI%20的提示词-复习.txt)

| 在 Windows 上读公式和代码 | 在 Mac 上标注和写批注 |
| --- | --- |
| [<img src="docs/images/windows-formulas.png" alt="绝对值、向量范数、上下标与代码块" width="416">](docs/images/windows-formulas.png) | [<img src="docs/images/mac-annotations.png" alt="跨段高亮、下划线、波浪线和右侧批注列表" width="416">](docs/images/mac-annotations.png) |

- **阅读**支持正文搜索、续读、LaTeX、Mermaid 和内嵌 HTML 演示。隐藏 `assets` 等目录后，正文仍能显示配图。
- **标注**单独保存在本机。AI 改稿后，纸页会根据原句和上下文尝试找回位置，Markdown 保持原样。
- **分享**可在 Mac 上将选定的单篇笔记发布为网页，需要配置[分享服务](share/README.md)。日常阅读和复习无需联网。

## 用问题复习

写一个标题和几个问题，按需关联整篇笔记。先试着回忆，再打开原文核对。笔记改了，问题和进度依然保留。

| 日程总览 · 今天可以复习什么 | 复习节奏 · 这一题到了第几轮 |
| --- | --- |
| [<img src="docs/images/mac-review-schedule.png" alt="按月查看日程和今天的三个重点" width="416">](docs/images/mac-review-schedule.png) | [<img src="docs/images/mac-review-map.png" alt="三条分支展示六轮复习、当前轮次和预计日期" width="416">](docs/images/mac-review-map.png) |

之前没做完的重点会归到今天。连续 6 轮选「能讲清」后，每 90 天回顾一次。「没想起」明天再看，「有点模糊」两天后再看。提醒默认关闭。

## 下载与安装

| 纸页 1.21.0 | 系统与安装方式 |
| --- | --- |
| [下载 Mac 版](https://github.com/junforge-dev/Zhiye/releases/download/v1.21.0/Zhiye-1.21.0-macOS-arm64.dmg) | Apple 芯片，macOS 14 及以上。打开 DMG 后拖入「应用程序」 |
| [下载 Windows 版](https://github.com/junforge-dev/Zhiye/releases/download/v1.21.0/Zhiye-1.21.0-Windows-Setup.exe) | Windows 10 22H2 或 11，支持 x64 和 ARM64。按向导安装 |
| [Windows 免安装版](https://github.com/junforge-dev/Zhiye/releases/download/v1.21.0/Zhiye-1.21.0-Windows-Portable.zip) | 完整解压 ZIP 后打开 `Zhiye.exe` |

Mac 版未经 Apple 公证，Windows 版未做发布者签名。请从 [GitHub Release](https://github.com/junforge-dev/Zhiye/releases/latest) 下载并核对 [SHA-256](https://github.com/junforge-dev/Zhiye/releases/download/v1.21.0/SHA256SUMS.txt)。

[使用指南与快捷键](guides/README.md) · [从源码构建](guides/README.md#从源码构建) · [反馈问题](https://github.com/junforge-dev/Zhiye/issues)
