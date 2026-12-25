<p align="center"><img src="docs/images/icon.png" width="94" alt="纸页应用图标"></p>
<h1 align="center">纸页 · Zhiye</h1>
<p align="center">打开文件夹，直接阅读 Markdown 和 HTML。用 Typora 或其他编辑器写作，用纸页查找、阅读和复习。</p>
<p align="center">
  <a href="https://junforge-dev.github.io/Zhiye/"><strong>项目主页</strong></a> ·
  <a href="https://github.com/junforge-dev/Zhiye/releases/download/v1.17.1/Zhiye-1.17.1-Windows-Setup.exe"><strong>Windows 1.17.1</strong></a> ·
  <a href="https://github.com/junforge-dev/Zhiye/releases/download/v1.17.1/Zhiye-1.17.1-macOS-arm64.dmg"><strong>Mac 1.17.1</strong></a> ·
  <a href="https://github.com/junforge-dev/Zhiye/releases/tag/v1.17.1">版本说明</a> ·
  <a href="https://github.com/junforge-dev/Zhiye/issues">反馈问题</a>
</p>

**第一次使用？** 选一个[安装包](#下载与安装)，打开已有的笔记文件夹即可。阅读和搜索都在本机完成，无需导入笔记、注册账号或部署服务器。

**1.17.1 版** · Windows 和 Mac 都支持本地 Markdown 与 HTML 阅读、正文搜索、数学公式和 Mermaid 图表。Mac 版还支持[标注](#给正文做标注)、[复习](#用问题复习)、[交互演示](#在笔记里插入交互演示)和[单篇网页分享](#分享单篇笔记)。

![纸页阅读界面，左侧为本地文件树，右侧显示 Markdown 笔记《阅读的节奏》](docs/images/reading.png)

## 下载与安装

| 安装包 | 系统要求 | 安装方法 |
| --- | --- | --- |
| **[Windows 安装版 1.17.1 · EXE](https://github.com/junforge-dev/Zhiye/releases/download/v1.17.1/Zhiye-1.17.1-Windows-Setup.exe)** | Windows 10 22H2 / 11 | 双击安装到当前用户，从开始菜单打开「纸页」 |
| **[Windows 免安装版 1.17.1 · ZIP](https://github.com/junforge-dev/Zhiye/releases/download/v1.17.1/Zhiye-1.17.1-Windows-Portable.zip)** | Windows 10 22H2 / 11 | 完整解压后打开 `Zhiye.exe`，保留一起解压的文件和目录 |
| **[Mac 版 1.17.1 · DMG](https://github.com/junforge-dev/Zhiye/releases/download/v1.17.1/Zhiye-1.17.1-macOS-arm64.dmg)** | Apple 芯片，macOS 14 及以上 | 打开磁盘映像，将「纸页」拖进「应用程序」 |

### 打开自己的笔记

1. **选目录。** 首次启动会显示示例。按 **Ctrl+O** 或 **⌘O**，选择同时包含笔记和图片的上层目录。可以隐藏 `assets` 等文件夹，正文仍能显示其中的图片。
2. **找文章。** 按 **Ctrl+K** 或 **⌘K** 搜文件名和路径。只记得原文中的一句话时，用 **Ctrl+Shift+F** 或 **⇧⌘F** 搜 Markdown 正文。
3. **继续写。** 从工具栏用 Typora 打开 Markdown，或让其他编辑器修改原文件。保存后，按 **Ctrl+R** 或 **⌘R** 重读当前笔记并刷新文件树。

<details>
<summary>Windows 运行环境、全屏和卸载</summary>

两个 Windows 包都兼容 x64 和 ARM64，无需另选处理器型号。Windows 11 24H2 及以上的 ARM 电脑可原生运行。[查看安装、全屏、还原和卸载测试记录](https://github.com/junforge-dev/Zhiye/actions/runs/51738902830)。

- 运行需要 .NET Framework 4.8 或更高版本和 Microsoft Edge WebView2。若缺少 WebView2，请从[微软官方下载页](https://developer.microsoft.com/microsoft-edge/webview2/#download-section)安装 Evergreen 运行时。
- 按 **F11** 进入或退出全屏，也可按 **Esc** 恢复原窗口。打开菜单、页内查找或图片预览时，**Esc** 优先关闭浮层。
- 安装版和免安装版共用 `%LOCALAPPDATA%\Zhiye` 下的偏好、示例副本和 WebView2 数据。卸载会保留这些数据。

</details>

<details>
<summary>核对下载来源与 SHA-256</summary>

Windows 包未做发布者签名，Mac 包为临时签名、未经 Apple 公证。系统可能提示无法识别开发者。请从本仓库的 [Releases](https://github.com/junforge-dev/Zhiye/releases/latest) 下载，在下载目录运行对应命令，逐字核对 [SHA256SUMS.txt](https://github.com/junforge-dev/Zhiye/releases/download/v1.17.1/SHA256SUMS.txt) 中同名文件的哈希值。来源不明或校验失败时请勿打开。

Windows PowerShell

```powershell
Get-FileHash .\Zhiye-1.17.1-Windows-* -Algorithm SHA256 | Format-List Path, Hash
```

Mac 终端

```sh
shasum -a 256 Zhiye-1.17.1-macOS-arm64.dmg
```

</details>

## 找回一段话，接着上次读

- **按文件名找。** 按 **Ctrl+K** 或 **⌘ K** 输入名称或路径。中文选词确认后再按回车打开结果，也可以直接单击。关键词和结果会保留，方便逐篇查看。在搜索框按 **Esc** 或点 **×** 退出搜索。
- **只记得一句话。** 按 **Ctrl+Shift+F** 或 **⇧ ⌘ F**，也可以在左栏输入后切到「正文」。每篇笔记会显示首个匹配片段。点一条结果进入页内查找，再用上、下箭头逐处浏览。
- **经常回看。** 点标题栏的星标，或在文件名的右键菜单里收藏。左栏「文件」「收藏」「最近」可随时切换，同名笔记会显示所在目录。每个库最多收藏 1,000 篇。
- **中途离开。** 最近 100 篇会保留在当前库的「最近」中。再次打开 Markdown 时尽量回到原来的段落。文章大幅改写时可能回到相近的滚动位置。HTML 只保留路径，重新打开时不保留脚本授权。

[![输入「旧车票」，点击匹配片段后在笔记中定位和高亮](docs/images/search.png)](docs/images/search.png)

**文件操作**　右键单击另一篇笔记，可收藏、用 Typora 打开 Markdown，或在系统文件管理器里定位。Mac 也支持按住 Control 单击。点「复制文件路径」，把这篇笔记的完整路径粘贴到编辑器或终端。按 Esc 或点菜单外只会关闭菜单，保留正在阅读的文章。[Mac 右键菜单](docs/images/context.png) · [Windows 右键菜单](docs/images/windows-context.png)

**搜索范围**　文件名搜索包括路径和 HTML 文件名。正文搜索仅按需读取当前库中可见的 Markdown 源文件，不区分大小写，最多显示 200 篇，关键词最长 128 个字符。链接地址和标记语法等内容在排版后可能不可见，这时会提示原文匹配。搜索不建立磁盘全文索引。

**本机记录**　阅读记录独立于笔记文件，按库分别保存在 Mac 的 `~/Library/Application Support/local.zhiye.paperreader/Reading` 或 Windows 的 `%LOCALAPPDATA%\Zhiye\Reading`。记录包含相对路径、滚动位置与段落指纹，不保存正文或搜索词。隐藏目录后，对应笔记暂时从列表中隐藏。点击「最近」底部的清空按钮，可以清除此库的最近记录和续读位置，并保留收藏。

## 分享单篇笔记

Mac 版可以把当前笔记发布为网页，读者用浏览器就能打开。**只有点击「创建链接」或「更新原链接」才会上传内容。** 日常阅读、保存和刷新不会同步到网页。

1. **首次设置。** 打开右上角「分享为网页」→「分享设置」，填写可信的[分享服务](share/README.md)地址和发布令牌。令牌保存在 Mac 钥匙串，能管理该服务的分享，请勿发给读者。
2. **发布。** 确认网页标题、图片和动画数量，选择 1 天、7 天、30 天或长期。可设置访问密码。留空时，任何拿到新链接的人都能阅读。
3. **发给读者。** 点击「创建链接」，复制链接或展示二维码。读者可以在网页中调整排版、浏览目录、放大图表，点击「运行」体验交互演示。

> [!IMPORTANT]
> Mac 1.17.1 **默认包含交互内容**。发布按钮会标明动画数量或「交互网页」。演示的 HTML、脚本和隐藏数据会一同发送，服务管理员可以读取。请先移除密钥、个人信息和不希望公开的内容。若只想分享文字和插图，可另存一份去掉演示的 Markdown。

| 笔记内容 | 网页上的效果 |
| --- | --- |
| 数学公式、Mermaid | 直接排版公式和图表。常用的 `flow`、`sequence` 写法会转换为 Mermaid |
| Markdown 中的本地图片 | 附带笔记库内直接引用的 PNG、JPEG、GIF、WebP 和静态 SVG。动图只取静态帧 |
| `zhiye-demo` 和本地 HTML 演示附件 | 在原位置显示演示卡，保留自定义标题。读者点击后在隔离窗口运行 |
| 独立 HTML 文件 | 先显示禁用脚本的预览。交互需要自包含，不能依赖外部脚本、联网请求或其他本地文件 |
| 其他笔记、纸页批注、复习记录 | 留在本机。不会沿普通笔记链接上传整库 |

**更新原链接。** 保存修改后重新打开分享面板，点击「更新原链接」。网址保持不变，有效期重新计算。密码留空会保留原密码，勾选「更新时移除原密码」才会取消。

**撤销分享。** 在「已分享」里撤销后，链接和二维码失效，本地文件不变。读者已另存的副本无法收回。笔记移动或改名后会被视为新笔记，旧链接仍可在列表里撤销。

<details>
<summary>图片、动画和文件大小限制</summary>

每篇最多 120 张图片和 24 段演示。单图上限 8 MiB，图片合计上限 24 MiB，正文含交互内容最多 4 MiB。整个请求包含编码后的图片，最多 32 MiB。位图会重新编码，长边最多 4096 像素。SVG 保留矢量图形和文字，过滤脚本、外部引用和不支持的样式。

</details>

## 给正文做标注

在 Markdown 里选中文字后，点浮动工具栏里的图标。将指针停在图标上可查看名称和快捷键。也可以按 **⌘1** 高亮、**⌘2** 下划线、**⌘3** 波浪线、**⌘4** 写批注。写好后按 **⌘ ↵** 保存。

选区和高亮按正文的实际行绘制，遇到行内代码和公式也保留行间空隙。一次可以跨段落、列表、表格单元格和代码行，整段选区只生成一条记录。点标记或页边气泡即可修改。

- **查看与丢弃。** 在右上角打开「本页目录 → 批注」。摘录按阅读顺序排列，可以只看「有批注」，记录较多时可搜索原文和批注。原文改写或有多处相似文字时，无法确定位置的标注不会画在正文中。可在列表底部的「未匹配」中丢弃或重新定位。
- **撤销与重做。** 阅读时按 **⌘Z** 撤销、**⇧⌘Z** 重做，也能点批注栏上方的箭头。历史按笔记区分，在本次打开笔记库期间有效。光标在输入框内时，快捷键只处理正在输入的文字。
- **本地存储。** 所有标注都只保存在本机。纸页按笔记库和相对路径查找记录，用选中的文字、前后文和位置恢复标注。新增、编辑、删除、重新定位和撤销都不会改写 Markdown，只读笔记也能标注。旧版留下的定位标签会原样保留，不再用于匹配。
- **文件移动。** 复制或改名不会把标注自动带到新路径。若原路径已不存在，可以在目标笔记的「批注 → 本库待找回」里找到原来的摘录，点「在本篇选取」重新选择文字，或直接丢弃。
- **长文目录。** 超过 12 个标题时，支持筛选与分级折叠。筛选也能找到已折叠的标题，清空搜索会恢复折叠状态。
- **继续编辑。** 请先在 Typora 保存笔记。若保存标注时原文已变化，纸页会保留批注草稿，让你重选原文。图片及内嵌演示窗口中的内容不参与文字标注。
- **整库搬家。** 在同一台 Mac 打开新目录，选「文件 → 学习数据 → 从旧笔记库迁移」，核对后再合并。批注和收藏按库隔离，复制一份笔记不会自动带走私密批注。
- **备份。** 「文件 → 学习数据 → 备份学习数据」生成 `.zhiyedata`，包含当前库标注、私人摘录、收藏和续读，以及全部本机复习和进度。请单独复制笔记与附件。在新 Mac 打开对应笔记库后选「从备份恢复」。同 ID 保留本机修改。新设备需自行开启提醒。误操作可从该菜单撤销上次合并，已重新编辑的导入标注或更新的复习进度会受到保护。

## 用问题复习

每条复习可以只有一个标题，也可以加几个问题、选一篇参考笔记。关联只用于打开整篇笔记，修改正文时无需同步修改问题。

点已有标注，选「添加到复习 → 用批注作问题」。内容只复制一次，标题、问题和可选笔记都能单独修改。复习时选中问题里的关键词，点「查所选」可进入关联的 Markdown 查找，关联不可用时会查询笔记库。

在左栏点「复习」图标，再点「添加复习」。可以只写标题，或在空白标题栏一次粘贴下面四行。纸页把第一行作为标题，后面三行组成同一条复习的问题。

```text
CT 窗宽与窗位
窗宽和窗位分别控制什么？
保持窗位不变，缩小窗宽会怎样影响对比度？
如何根据窗宽和窗位算出显示范围的上下限？
```

| 填写标题、问题和关联笔记 | 按问题回忆后自评 |
| --- | --- |
| [![添加复习](docs/images/mac-review-add.png)](docs/images/mac-review-add.png) | [![今日复习](docs/images/mac-review-today.png)](docs/images/mac-review-today.png) |

- **添加问题。** 标题中按回车进入第一题，问题中按回车继续添加。支持粘贴编号列表。点「添加」或按 **⌘ ↵** 保存。
- **选一篇笔记。** 点「选择笔记」，按左栏原有的目录层级展开文件夹，或输入文件名和目录名筛选 Markdown 或 HTML。搜索结果保留上级目录，方便区分同名文件。清空搜索会恢复刚才展开的文件夹，这里的操作不会改变左栏。标题为空时会用文件名建议标题。也可以右键文件名或选中的 Markdown 文字，点「添加到复习」。创建时可更换笔记或解除关联。
- **先回忆，再核对。** 每组问题共用一次进度。先不翻笔记，逐题试着回答。点关联的文件名打开整篇笔记，或用「查笔记」临时搜索。点「返回复习」回到这组问题，查看原文不会计作完成。点标题上方的「…」可以编辑、暂停或移除。
- **选择下一次。** 默认明天首次复习。选中「接下来」的记录可移到今天。「没想起」次日再问，「有点模糊」两天后再问，连续「能讲清」依次间隔 3、7、14、30、60、90 天。前两种反馈会重新开始这组间隔。「明天再看」仅推迟，不算完成。刚才的操作可撤销。
- **到期提醒。** 侧栏图标显示待复习数量。系统通知默认关闭，可在复习页右上角点铃铛，选择时间后保存。每天最多一条，只含数量。纸页按本地日期从最早到期日开始滚动安排最多 60 天，重新打开、唤醒或更改复习项时刷新。长期不打开纸页，预排结束后需再次打开才能继续安排。系统权限及专注模式会影响通知展示。

### 一次添加多条复习

点「添加复习」→「批量添加」。默认使用「标题和问题」，每组第一行写标题，后面每行写一个问题，组与组之间空一行。下面的内容会生成 **2 条复习、3 个问题**。

```text
CT 图像质量
如何衡量噪声？
怎样描述空间分辨率？

MR 图像质量
信噪比受哪些因素影响？
```

- 点预览里的标题核对问题。每条复习都能单独选择、更换或解除关联笔记，也可以留空。
- 只有标题列表时，切到「每行一个标题」。每个非空行都会生成一条独立复习。
- 同标题和同问题自动跳过，单位大小写有区别。同名不同题可另建或跳过。能唯一对应且没有关联冲突时，点「追加问题」仅补充新问题，原进度和关联保持不变。从阅读页添加后 8 秒内可以撤销整批，切换到复习页仍有效。

| 批量添加和逐条关联 | 搜索结果保留目录层级 |
| --- | --- |
| [![批量添加](docs/images/mac-review-batch.png)](docs/images/mac-review-batch.png) | [![选择笔记](docs/images/mac-review-tree.png)](docs/images/mac-review-tree.png) |

复习清单在本机各笔记库间共用，单独保存在 `~/Library/Application Support/local.zhiye.paperreader/Review/topics.json`。可选关联只记笔记库标识与相对路径。它不跟踪段落和正文，改动、移动或删除原文件均不会改写问题和进度。原路径不可用时可重新选择，其他笔记库中的同名文件不会自动接替。清空最近阅读不影响复习。

需要从笔记整理问题时，可参考[给 AI 的复习提示词](guides/给%20AI%20的提示词-复习.txt)。纸页不会自动发送笔记。

## 按自己的习惯阅读

- **保留文件夹结构。** 支持 `.md`、`.markdown`、`.mdown`、`.mkd`、`.html` 和 `.htm`。点笔记库旁的筛选图标可隐藏 `assets` 等目录，正文仍能引用里面的本地图片。
- **让版面适合当前窗口。** 拖动左栏或固定右栏靠近正文的边缘，分别调整宽度，双击恢复自动宽度。点 **Aa** 调字体、字号、行距、字距、版心和外观。支持代码高亮、数学公式、表格、脚注、高亮标记和任务列表。
- **读长文时固定章节目录。** 在右上角打开本页目录，点空心图钉固定目录，再点实心图钉取消固定。收起右栏后正文自动居中，重新展开时尽量保留当前阅读位置。需要查看宽表格或大图时，可以选择 **Aa → 版心 → 铺满**。目录与排版面板共用浮层，切换时不挤动正文。
- **在外部编辑后接着读。** 纸页会留意当前笔记、相关资源与文件树的变化。点击库名旁的刷新按钮，或按 **Ctrl+R**、**F5**（Windows）或 **⌘ R**（Mac），即可重扫可见目录、清空缓存并重读当前笔记。其他笔记在打开时读取，Markdown 会尽量保留当前段落。
- **Mac 刷新进度。** 当前笔记优先读取，文件树同时扫描。窗口底部显示仍在处理的部分，两边都更新后才提示完成。库内移动时优先用系统文件引用查找原笔记。如果编辑器在不同目录重建了文件，只有新旧目录树各有一篇同名笔记时才跟到新路径。此操作只切换阅读位置，不迁移标注或复习关联。

| 固定本页目录 | 调整阅读排版 |
| --- | --- |
| [![固定章节目录和阅读区](docs/images/outline.png)](docs/images/outline.png) | [![阅读排版面板](docs/images/layout.png)](docs/images/layout.png) |

### 让本地图片正常显示

选择同时包含笔记和配图的文件夹。假设你的文件夹结构如下，打开「笔记库」即可保留原有的相对路径。

```text
笔记库/
├── 课程/第一课.md
└── .assets/插图/示意图.png
```

```markdown
![示意图](../.assets/插图/示意图.png)
```

文件树和搜索会跳过 `.assets`、`.asset`，其中的本地图片仍可在 Markdown 和 HTML 中显示。`assets` 和 `第一课.assets` 等目录也可以继续隐藏。Markdown 支持文件名里的空格、括号和井号。HTML 文件中的井号可写成 `%23`。

如果出现「图片未加载」，将鼠标停在提示上查看纸页尝试读取的路径，检查文件名、格式和所选目录。补回或更新配图时，Markdown 只重载变化的图片。网络盘没及时通知时，可以手动刷新整个笔记库。

### Typora 的图表和常用语法

纸页支持 [Typora 的图表写法](https://support.typora.io/Draw-Diagrams-With-Markdown/)。在顶层单独写一个闭合代码块。Mermaid 在接近阅读位置时由本地 [Mermaid 引擎](https://mermaid.js.org/config/usage.html) 绘制。普通笔记不加载图表引擎。旧式 `flow` 和 `sequence` 支持常用节点、分支、消息和注释，复杂语法、链接行为及自定义主题可能与 Typora 有差异。

```mermaid
flowchart LR
  A[读取] --> B[处理] --> C[显示]
```

图表默认「自适应」正文宽度，调整窗口或侧栏时自动等比缩放。点「自适应」可切回原始大小，左右滚动或点边缘箭头阅读宽图。如果横向流程图缩小后文字太小，首次打开会优先使用更清晰的竖排。可点「横排」或「竖排」切换，拖动侧栏时保持方向。点图或「放大」看细节，按 Esc 返回。解析失败、过大或超时时只显示提示。

支持 [Markdown 表情短码](https://support.typora.io/Markdown-Reference/)（如 `:smile:`）。可在开头的 YAML 区写 [`typora-root-url`](https://support.typora.io/Images/#relative-path-to-certain-folder) 指定本地图片根目录，例如 `typora-root-url: ../资源` 会让 `![图](/图.png)` 指向 `../资源/图.png`。相对于笔记的 `./` 和 `../` 路径保持原样。实际资源需要在当前笔记库内。

## 在笔记里插入交互演示

已有独立 HTML 文件时，可以直接引用附件。如果希望把文字和演示放在同一个文件里，使用 `zhiye-demo` 代码块。两种写法都能继续用 Typora 编辑。

### 引用本地 HTML 附件

可以直接在两段 Markdown 之间写一个本地 `iframe`。使用相对路径，单独成段，前后留空行。参考[图表与本地演示](guides/图表与本地演示.md)及[附件版 AI 提示词](guides/给%20AI%20的提示词-HTML%20附件.txt)。

```html
<iframe src="../.assets/课程/demo.html" title="交互实验" width="100%" height="520"></iframe>
```

- 用纸页打开同时包含笔记和附件的上层目录。支持 `.html` 和 `.htm`，可放在 `.assets`、`.asset` 或被筛选隐藏的普通目录内。文件树和搜索不会因此显示隐藏文件。
- 确认附件可信后，点「运行」在正文中打开。可放大、停止或重新运行。保存外部 HTML 后，纸页检测到内容变化会停止脚本，等待重新确认。
- 可以在 `iframe` 下方保留一条指向相同文件的备用链接。纸页识别出本地演示后，会省去紧随其后的单独链接或仅含该链接的引用段。带正文的链接、不同目标、带不同锚点或参数的链接仍会显示。原笔记和其他阅读器不受影响。
- 一个附件应自带所需的脚本、样式与图形。推荐内联 SVG、Canvas 和 data 图片。远程网页、`srcdoc`、侧载脚本、样式表、网络请求、嵌套网页与访问其他笔记均受限。页面可通过 `prefers-color-scheme` 适配外观。原标签的权限和事件处理器不会带入阅读器。

### 把演示写进 Markdown

在纸页里打开 [波形与延迟.md](guides/波形与延迟.md) 所在的文件夹。确认代码可信后，点「运行」并把额外延迟从 1 ms 调到 0，再调到 2 ms。图和滑块直接出现在两段文字之间。普通的 `html` 代码块仍然显示源码。

想自己写时，在纸页中选「编辑 → 复制交互演示模板」，在 Typora 源代码模式中粘贴并保存。也可以使用[给 AI 的提示词](guides/给%20AI%20的提示词.txt)或[完整模板](guides/交互演示模板.md)。只需要这一份 `.md`，无需转换。最简单的例子是一个计数器。

````markdown
点击按钮试一试。

```zhiye-demo 计数器
<button type="button">已点击 0 次</button>
<script>
  const button = document.querySelector('button')
  let count = 0
  button.onclick = () => { button.textContent = '已点击 ' + (++count) + ' 次' }
</script>
```

这里继续写普通的 Markdown。
````

- 演示块单独成段，放在顶层。标题可省略。没有闭合、嵌套在引用或代码示例中的块只显示源码。演示内部写自包含的 HTML、内联样式、原生 JavaScript、SVG 或 Canvas。支持 `var(--text)`、`var(--accent)`、`var(--line)` 等主题颜色。
- 每段单独运行，可停止、重新运行或放大。按 **Esc** 从放大视图返回。选择「运行本篇全部」后，靠近阅读位置的演示才加载。正文与演示标题可用页内查找，笔记库搜索仍按 Markdown 原文件匹配。
- 隔离窗口限制外部资源、联网及对笔记的访问。只运行可信代码，脚本仍可能消耗大量计算资源。修改普通文字时尽量保留交互状态。更改演示代码、标题、数量或顺序，以及切换笔记后，需要重新点击运行。

## 阅读离线网页

网页和 Markdown 在同一棵文件树中打开。HTML 保留原有样式，可引用笔记库内的本地图片和样式表。默认限制脚本和联网资源。只有在信任网页来源时才临时启用交互，切换或重载后会恢复默认限制。依赖在线接口、浏览器存储或外部服务的页面可能无法完整显示。

[![纸页内预览带本地样式表的 HTML 收藏](docs/images/html.png)](docs/images/html.png)

## Windows 阅读界面

[![Windows 版纸页，左侧带搜索框的文件树和右侧 Markdown 正文](docs/images/windows.png)](docs/images/windows.png)

Windows 版可直接点右上角的图钉固定标题栏。笔记和图片建议使用相对路径，指向所选目录内的盘符路径和 `file:///` 图片链接也能识别。纸页会跳过隐藏文件、目录联接和符号链接。云盘请先将笔记和图片下载到本机。

[查看 Windows 版正文搜索截图](docs/images/windows-search.png)

## 常用快捷键

| 操作 | Windows | Mac |
| --- | --- | --- |
| 打开笔记文件夹 | Ctrl+O | ⌘ O |
| 进入或退出全屏 | F11，退出也可以按 Esc | ⌃ ⌘ F |
| 全量刷新 | Ctrl+R 或 F5 | ⌘ R |
| 搜索文件名或路径 | Ctrl+K | ⌘ K |
| 搜索 Markdown 正文 | Ctrl+Shift+F | ⇧ ⌘ F |
| 收藏或取消收藏 | Ctrl+D | ⌘ D |
| 在本页查找 | Ctrl+F | ⌘ F |
| 显示或收起左栏 | Ctrl+B | ⌘ B |
| 固定或自动隐藏标题栏 | Ctrl+Shift+T | ⇧ ⌘ T |
| 后退 / 前进 | Alt+← / Alt+→ | ⌘ [ / ⌘ ] |
| 在资源管理器或访达中显示 | Ctrl+J | ⌘ J |
| 阅读排版 | Ctrl+, | ⌘ , |
| 关闭临时面板 | Esc | Esc |
| 高亮 / 下划线 / 波浪线 / 批注 | — | ⌘1 / ⌘2 / ⌘3 / ⌘4 |
| 撤销 / 重做标注 | — | ⌘Z / ⇧⌘Z |
| 添加复习 | — | ⇧ ⌘ N |
| 打开复习或返回阅读 | — | ⇧ ⌘ R |
| 保存复习表单 | — | ⌘ ↵ |

## 仓库结构

| 目录 | 内容 |
| --- | --- |
| [src](src/) | Mac 和 Windows 共用的阅读界面 |
| [native](native/) | Mac 客户端与钥匙串访问 |
| [Windows](Windows/) | Windows 客户端与安装脚本 |
| [share](share/) | ZhiyeShare 分享服务、网页阅读界面与部署脚本 |
| [docs](docs/) | 项目主页和截图 |

## 从源码构建

两端共用 React、TypeScript 和 Vite 阅读界面。安装 Node.js 24.18 或更高的 24.x 版本和 npm，然后在终端执行以下命令。

```sh
git clone https://github.com/junforge-dev/Zhiye.git
cd Zhiye
npm ci
```

### Windows

准备 PowerShell 7、.NET SDK 10 及以上和 Inno Setup 6。原生窗口使用 C#、WinForms 和 WebView2。构建时由 NuGet 还原 .NET Framework 4.8 引用程序集与依赖。

```powershell
pwsh -File Windows/build.ps1
```

安装版和免安装版位于 `dist/packages`。仅构建应用时可追加 `-BuildOnly`，运行 `dist/windows/Zhiye/Zhiye.exe`。第三方许可在应用旁的 `licenses` 文件夹中。可在 [Windows 构建](https://github.com/junforge-dev/Zhiye/actions/workflows/windows.yml) 手动运行打包、阅读器回归和安装卸载验证。另见[中文选词、右键菜单与上一级附件目录的双架构测试记录](https://github.com/junforge-dev/Zhiye/actions/runs/49702723191)。

### Mac

完成上面的依赖安装后，在配备 Apple 芯片的 Mac 上使用 Xcode 或命令行工具构建。原生窗口和文件访问使用 Swift、AppKit 与 WebKit。

```sh
./script/build_and_run.sh --build
```

应用生成在 `dist/纸页.app`。运行 `./script/create_dmg.sh` 生成 DMG 和校验文件。新安装包通过验证后，脚本会将 `dist` 内同架构的纸页旧版 DMG 移入废纸篓，只保留最新版。随应用分发的第三方许可说明位于 `Contents/Resources/ThirdPartyNotices.txt`。

### 本机预览分享网页

从仓库根目录运行以下命令。预览使用内存数据库和示例笔记，无需正式发布令牌。打开终端输出的链接即可查看网页，按 **Ctrl+C** 停止。

```sh
npm --prefix share ci --ignore-scripts
npm --prefix share run preview
```

项目介绍页位于 [docs](docs/)，分享阅读页位于 [share](share/)。部署、接口和测试方法见[分享服务说明](share/README.md)。

<details>
<summary>代码结构和回归测试</summary>

## 实现位置

- `Windows/Library.cs` 和 `Windows/FolderMonitor.cs` 负责 Windows 文件访问、目录过滤和保存事件合并。`Windows/Resources.cs` 隔离 HTML 与主界面，`Windows/ReaderWindow.cs` 连接阅读器和 Windows 原生操作。
- `src/platform.ts` 适配两端的原生消息接口、快捷键与文件管理器名称。
- `src/review.ts` 计算本地复习日程。`src/ReviewDialogs.tsx`、`src/BatchReview.tsx`、`src/RecallQuestions.tsx`、`src/NotePicker.tsx`、`src/ReviewPane.tsx` 负责编辑和回忆。Mac 通过 `native/ReviewStore.swift` 原子保存，`native/ReviewBridge.swift` 和 `native/ReviewAlerts.swift` 负责本机提醒。
- `src/reading.ts` 管理阅读记录，`src/search.ts` 调度正文搜索。`native/Reading.swift` 与 `Windows/Reading.cs` 提供本机存储与分批搜索。
- `native/Library.swift` 枚举目录、解析路径、读取文件、合并 FSEvents 事件。目录过滤只用于枚举，图片等资源可以位于被过滤的文件夹中。
- `native/main.swift` 提供主窗口、打开目录、阅读偏好和 Typora、访达入口。只有来自应用主页面的消息才会调用原生操作。
- `native/ResourceHandler.swift` 在私有协议下提供当前根目录内的本地资源。HTML 通过沙盒 iframe 预览，默认不运行脚本。
- `src/demoBlock.ts` 解析独立标记。`src/DemoCards.tsx` 管理运行与放大，`src/demoSlots.ts` 保留正文重排中的活动窗口。`native/DemoDocuments.swift` 以一次性内存地址提供独立沙盒文档。
- `native/ReaderWindow.swift` 统一窗口与阅读标题栏，保留原生窗口按钮，并限定拖动区域。
- `src/Layout.tsx` 处理可调分隔线、窗口边距和标题栏显隐。布局偏好单独保存，重置字体等排版设置不会影响布局。
- `src/Sidebar.tsx` 按当前视区渲染文件树，支持键盘导航、名称和路径过滤。`src/FileMenu.tsx` 处理右键菜单，`src/useSearchInput.ts` 在输入法确认后提交搜索词。
- `src/render.worker.ts` 用 markdown-it、KaTeX 和 highlight.js 在后台排版，按完整块分批返回。`src/localLinks.ts` 识别本地图片路径。主线程经 DOMPurify 清理后显示。
- `src/Reader.tsx` 处理长文、链接、图片放大和宽度变化、外部更新后的段落定位。`src/Find.tsx` 按需建立当前笔记的检索索引。
- `src/article.css` 负责正文和 Markdown 元素。`src/ui.css` 负责窗口、文件树、主题和菜单。
- `examples/` 是尚未选择笔记文件夹时使用的演示内容。实际示例副本在应用支持目录中。重新打包不会覆盖用户已有的副本。

## Mac 回归测试

用 `ZHIYE_TEST_SCREEN=T27qs-20 ./script/build_and_run.sh --test --check-refresh` 可单独验证外部保存、文件夹替换、改名、读取失败和恢复。测试只操作独立示例库。

```sh
npm run build
npm test
./script/build_and_run.sh --test
```

第一步运行类型检查和生产构建。第二步检查本地图片路径、收藏、续读与页内查找，并在 `dist` 下生成并清理一万个测试文件，验证目录扫描和正文搜索。第三步启动独立标识的验证应用，在项目旁的 `../qa` 中生成测试笔记、截图、`validation.log` 和结束标记 `validation-end.txt`。结束标记为 `ok` 时通过。测试时请让窗口保持可见。可在日志中核对面板逐帧位置、禁用文件通知后的手动刷新、连续写入、HTML 资源更新、长文渲染和滚动采样。测试应用会自动退出。单独运行 `./script/build_and_run.sh --test --check-demos` 可验证 Markdown 内联演示、波形拖动、主题、放大与还原、外部保存、隔离、模板以及延迟加载。运行 `ZHIYE_TEST_SCREEN=T27qs-20 ./script/build_and_run.sh --test --check-formats` 可检查图表、语法错误回退、主题、图片根目录、HTML 附件的隔离与变更处理。另可运行 `./script/build_and_run.sh --test --check-fullscreen` 检查全屏切换。此项会短暂激活测试窗口。

在上一轮结束后，运行 `ZHIYE_TEST_SCREEN=T27qs-20 ./script/build_and_run.sh --test --check-reviews` 可单独验证 Mac 的问题录入、中文输入、笔记关联、记录恢复和提醒。验证应用使用一次性样例库和内存通知中心，不申请系统通知权限。没有连接指定显示器时使用主屏。

</details>
