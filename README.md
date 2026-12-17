<p align="center"><img src="docs/images/icon.png" width="94" alt="纸页应用图标"></p>
<h1 align="center">纸页 · Zhiye</h1>
<p align="center">在 Windows 和 Mac 上阅读本地 Markdown 笔记和 HTML 网页。沿用原来的文件夹，保留你喜欢的编辑器。</p>
<p align="center">
  <a href="https://junforge-dev.github.io/Zhiye/"><strong>项目主页</strong></a> ·
  <a href="https://github.com/junforge-dev/Zhiye/releases/download/v1.6.0/Zhiye-1.6.0-Windows-Setup.exe"><strong>下载 Windows 版</strong></a> ·
  <a href="https://github.com/junforge-dev/Zhiye/releases/download/v1.5.1/Zhiye-1.5.1-macOS-arm64.dmg"><strong>下载 Mac 版</strong></a> ·
  <a href="https://github.com/junforge-dev/Zhiye/releases">版本记录</a> ·
  <a href="https://github.com/junforge-dev/Zhiye/issues">反馈问题</a>
</p>

![纸页阅读界面，左侧为本地文件树，右侧显示 Markdown 笔记《阅读的节奏》](docs/images/reading.png)

## 下载与安装

| 安装包 | 系统要求 | 安装方法 |
| --- | --- | --- |
| **[Windows 安装版 1.6.0 · EXE](https://github.com/junforge-dev/Zhiye/releases/download/v1.6.0/Zhiye-1.6.0-Windows-Setup.exe)** | Windows 10 22H2 / 11 | 双击安装到当前用户，从开始菜单打开「纸页」 |
| **[Windows 免安装版 1.6.0 · ZIP](https://github.com/junforge-dev/Zhiye/releases/download/v1.6.0/Zhiye-1.6.0-Windows-Portable.zip)** | Windows 10 22H2 / 11 | 完整解压后打开 `Zhiye.exe`，保留一起解压的文件和目录 |
| **[Mac 版 1.5.1 · DMG](https://github.com/junforge-dev/Zhiye/releases/download/v1.5.1/Zhiye-1.5.1-macOS-arm64.dmg)** | Apple 芯片，macOS 14 及以上 | 打开磁盘映像，将「纸页」拖进「应用程序」 |

首次启动会打开示例笔记。按 **Ctrl+O** 或 **⌘ O** 选择你的笔记文件夹，按 **Ctrl+K** 或 **⌘ K** 搜索文件名和路径。纸页仅读取原文件，无需导入、注册或搭建服务。编辑时可从工具栏用 Typora 打开 Markdown 文件，也可以交给 AI 或其他编辑器修改。

**Windows 全屏阅读**　按 **F11** 或点右上角的全屏图标，Markdown 和 HTML 笔记都会铺满当前显示器。再按 **F11** 或 **Esc** 退出，恢复原窗口，原先最大化的窗口仍会最大化。有菜单、页内查找或图片预览时，**Esc** 优先收起当前浮层。

Windows 安装包和免安装包都兼容 x64 和 ARM64，无需另选处理器型号。已在 Windows x64 和 Windows 11 ARM64 上[验证安装、全屏、还原、阅读和卸载](https://github.com/junforge-dev/Zhiye/actions/runs/49960843208)。Windows 11 24H2 及以上的 ARM 电脑可原生运行。

Windows 使用 .NET Framework 4.8 或更高版本和 Microsoft Edge WebView2。按 <kbd>F11</kbd> 或点右上角图标进入全屏，再按 <kbd>F11</kbd> 或 <kbd>Esc</kbd> 退出。若提示缺少 WebView2，请从[微软官方下载页](https://developer.microsoft.com/microsoft-edge/webview2/#download-section)安装 Evergreen 运行时。安装版和免安装版共用 `%LOCALAPPDATA%\Zhiye` 下的偏好、示例副本和 WebView2 数据，卸载后保留。Mac 使用系统 WebKit。

<details>
<summary>核对下载来源与 SHA-256</summary>

Windows 包未做发布者签名，Mac 包为临时签名、未经 Apple 公证。系统可能提示无法识别开发者。请从本仓库的 [Releases](https://github.com/junforge-dev/Zhiye/releases/latest) 下载，在下载目录运行对应命令，逐字核对 [SHA256SUMS.txt](https://github.com/junforge-dev/Zhiye/releases/download/v1.6.0/SHA256SUMS.txt) 中同名文件的哈希值。来源不明或校验失败时请勿打开。

Windows PowerShell

```powershell
Get-FileHash .\Zhiye-1.6.0-Windows-* -Algorithm SHA256 | Format-List Path, Hash
```

Mac 终端

```sh
shasum -a 256 Zhiye-1.5.1-macOS-arm64.dmg
```

</details>

## 找回一段话，接着上次读

- **按文件名找。** 按 **Ctrl+K** 或 **⌘ K** 输入名称或路径。中文选词确认后再按回车打开结果，也可以直接单击。关键词和结果会保留，方便逐篇查看。在搜索框按 **Esc** 或点 **×** 退出搜索。
- **只记得一句话。** 按 **Ctrl+Shift+F** 或 **⇧ ⌘ F**，也可以在左栏输入后切到「正文」。每篇笔记会显示首个匹配片段。点一条结果进入页内查找，再用上、下箭头逐处浏览。
- **经常回看。** 点标题栏的星标，或在文件名的右键菜单里收藏。左栏「文件」「收藏」「最近」可随时切换，同名笔记会显示所在目录。每个库最多收藏 1,000 篇。
- **中途离开。** 最近 100 篇会保留在当前库的「最近」中。再次打开 Markdown 时尽量回到原来的段落。文章大幅改写时可能回到相近的滚动位置。HTML 只保留路径，重新打开时不保留脚本授权。

[![输入「旧车票」，点击匹配片段后在笔记中定位和高亮](docs/images/search.png)](docs/images/search.png)

**文件操作**　右键单击另一篇笔记，可收藏、用 Typora 打开 Markdown，或在系统文件管理器里定位。Mac 也支持按住 Control 单击。按 Esc 或点菜单外只会关闭菜单，保留正在阅读的文章。[Mac 右键菜单](docs/images/context.png) · [Windows 右键菜单](docs/images/windows-context.png)

**搜索范围**　文件名搜索包括路径和 HTML 文件名。正文搜索仅按需读取当前库中可见的 Markdown 源文件，不区分大小写，最多显示 200 篇，关键词最长 128 个字符。链接地址和标记语法等内容在排版后可能不可见，这时会提示原文匹配。搜索不建立磁盘全文索引。

**本机记录**　阅读记录独立于笔记文件，按库分别保存在 Mac 的 `~/Library/Application Support/local.zhiye.paperreader/Reading` 或 Windows 的 `%LOCALAPPDATA%\Zhiye\Reading`。记录包含相对路径、滚动位置与段落指纹，不保存正文或搜索词。隐藏目录后，对应笔记暂时从列表中隐藏。点击「最近」底部的清空按钮，可以清除此库的最近记录和续读位置，并保留收藏。

## 按自己的习惯阅读

- **保留文件夹结构。** 支持 `.md`、`.markdown`、`.mdown`、`.mkd`、`.html` 和 `.htm`。点笔记库旁的筛选图标可隐藏 `assets` 等目录，正文仍能引用里面的本地图片。
- **让版面适合当前窗口。** 拖动左栏右边缘改变宽度，双击恢复自动宽度。点 **Aa** 调字体、字号、行距、字距、版心和外观。支持代码高亮、数学公式、表格、脚注、高亮标记和任务列表。
- **读长文时固定章节目录。** 在右上角打开本页目录，点空心图钉固定目录，再点实心图钉取消固定。临时收起和展开时正文保持原来的宽度。目录与排版面板共用浮层，切换时不挤动正文。
- **在外部编辑后接着读。** 纸页会留意当前笔记、相关资源与文件树的变化。点击库名旁的刷新按钮，或按 **Ctrl+R**、**F5**（Windows）或 **⌘ R**（Mac），即可重扫可见目录、清空缓存并重读当前笔记。其他笔记在打开时读取，Markdown 会尽量保留当前段落。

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

### 阅读离线网页

网页和 Markdown 在同一棵文件树中打开。HTML 保留原有样式，可引用笔记库内的本地图片和样式表。默认限制脚本和联网资源。只有在信任网页来源时才临时启用交互，切换或重载后会恢复默认限制。依赖在线接口、浏览器存储或外部服务的页面可能无法完整显示。

[![纸页内预览带本地样式表的 HTML 收藏](docs/images/html.png)](docs/images/html.png)

### Windows 阅读界面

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

## 从源码构建

两端共用 React、TypeScript 和 Vite 阅读界面。安装 Node.js 24 和 npm，然后在终端执行以下命令。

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

准备 Apple 芯片的 Mac、Xcode 或命令行工具。原生窗口和文件访问使用 Swift、AppKit 与 WebKit。

```sh
./script/build_and_run.sh --build
```

应用生成在 `dist/纸页.app`。运行 `./script/create_dmg.sh` 可以生成 DMG 和校验文件。网页源码位于 `docs`。随应用分发的第三方许可说明位于 `Contents/Resources/ThirdPartyNotices.txt`。

<details>
<summary>代码结构和回归测试</summary>

## 实现位置

- `Windows/Library.cs` 和 `Windows/FolderMonitor.cs` 负责 Windows 文件访问、目录过滤和保存事件合并。`Windows/Resources.cs` 隔离 HTML 与主界面，`Windows/ReaderWindow.cs` 连接阅读器和 Windows 原生操作。
- `src/platform.ts` 适配两端的原生消息接口、快捷键与文件管理器名称。
- `src/reading.ts` 管理阅读记录，`src/search.ts` 调度正文搜索。`native/Reading.swift` 与 `Windows/Reading.cs` 提供本机存储与分批搜索。
- `native/Library.swift` 枚举目录、解析路径、读取文件、合并 FSEvents 事件。目录过滤只用于枚举，图片等资源可以位于被过滤的文件夹中。
- `native/main.swift` 提供主窗口、打开目录、阅读偏好和 Typora、访达入口。只有来自应用主页面的消息才会调用原生操作。
- `native/ResourceHandler.swift` 在私有协议下提供当前根目录内的本地资源。HTML 通过沙盒 iframe 预览，默认不运行脚本。
- `native/ReaderWindow.swift` 统一窗口与阅读标题栏，保留原生窗口按钮，并限定拖动区域。
- `src/Layout.tsx` 处理可调分隔线、窗口边距和标题栏显隐。布局偏好单独保存，重置字体等排版设置不会影响布局。
- `src/Sidebar.tsx` 按当前视区渲染文件树，支持键盘导航、名称和路径过滤。`src/FileMenu.tsx` 处理右键菜单，`src/useSearchInput.ts` 在输入法确认后提交搜索词。
- `src/render.worker.ts` 用 markdown-it、KaTeX 和 highlight.js 在后台排版，按完整块分批返回。`src/localLinks.ts` 识别本地图片路径。主线程经 DOMPurify 清理后显示。
- `src/Reader.tsx` 处理长文、链接、图片放大和宽度变化、外部更新后的段落定位。`src/Find.tsx` 按需建立当前笔记的检索索引。
- `src/article.css` 负责正文和 Markdown 元素。`src/ui.css` 负责窗口、文件树、主题和菜单。
- `examples/` 是尚未选择笔记文件夹时使用的演示内容。实际示例副本在应用支持目录中。重新打包不会覆盖用户已有的副本。

## Mac 回归测试

```sh
npm run build
npm test
./script/build_and_run.sh --test
```

第一步运行类型检查和生产构建。第二步检查本地图片路径、收藏、续读与页内查找，并在 `dist` 下生成并清理一万个测试文件，验证目录扫描和正文搜索。第三步启动独立标识的验证应用，在项目旁的 `../qa` 中生成测试笔记、截图、`validation.log` 和结束标记 `validation-end.txt`。结束标记为 `ok` 时通过。测试时请让窗口保持可见。可在日志中核对面板逐帧位置、禁用文件通知后的手动刷新、连续写入、HTML 资源更新、长文渲染和滚动采样。测试应用会自动退出。另可运行 `./script/build_and_run.sh --test --check-fullscreen` 检查全屏切换。此项会短暂激活测试窗口。

</details>
