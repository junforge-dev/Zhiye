<p align="center"><img src="docs/images/icon.png" width="94" alt="纸页应用图标"></p>
<h1 align="center">纸页 · Zhiye</h1>
<p align="center">在 Mac 上安静地读本地 Markdown 笔记和 HTML 网页。沿用原来的文件夹，保留你喜欢的编辑器。</p>
<p align="center">
  <a href="https://junforge-dev.github.io/Zhiye/"><strong>项目主页</strong></a> ·
  <a href="https://github.com/junforge-dev/Zhiye/releases/download/v1.3.0/Zhiye-1.3.0-macOS-arm64.dmg"><strong>下载 Mac 版</strong></a> ·
  <a href="https://github.com/junforge-dev/Zhiye/releases">版本记录</a> ·
  <a href="https://github.com/junforge-dev/Zhiye/issues">反馈问题</a>
</p>

![纸页阅读界面，左侧为本地文件树，右侧显示 Markdown 笔记《阅读的节奏》](docs/images/reading.png)

## 下载与安装

**[纸页 1.3.0 · 下载 DMG](https://github.com/junforge-dev/Zhiye/releases/download/v1.3.0/Zhiye-1.3.0-macOS-arm64.dmg)**　适用于 Apple 芯片的 Mac，系统需 macOS 14 或更高版本。

1. 打开磁盘映像，将「纸页」拖进「应用程序」。
2. 打开纸页，先阅读内置示例，或按 **⌘ O** 选择存放笔记的文件夹。
3. 在左栏展开目录，按 **⌘ K** 按文件名或路径查找笔记。

应用只读取原文件。使用时无需安装 Node.js、启动服务或创建账户。编辑 Markdown 时可以从标题栏用 Typora 打开原文件，也可以让其他工具直接修改笔记。

Mac 包使用临时签名，未经 Apple 公证。系统可能提示无法识别开发者。请从本仓库的 [Releases](https://github.com/junforge-dev/Zhiye/releases/latest) 下载。可将 [SHA256SUMS.txt](https://github.com/junforge-dev/Zhiye/releases/download/v1.3.0/SHA256SUMS.txt) 放到磁盘映像所在目录，在该目录执行以下命令。校验不通过时请勿打开。

```sh
shasum -a 256 -c SHA256SUMS.txt
```

## 按自己的习惯阅读

- **保留文件夹结构。** 支持 `.md`、`.markdown`、`.html` 和 `.htm`。点笔记库旁的筛选图标可隐藏 `assets` 等目录，正文仍能引用里面的本地图片。
- **让版面适合当前窗口。** 拖动左栏右边缘改变宽度，双击恢复自动宽度。点 **Aa** 调字体、字号、行距、字距、版心和外观。支持代码高亮、数学公式、表格、脚注、高亮标记和任务列表。
- **读长文时固定章节目录。** 在右上角打开本页目录，再点「固定」。临时收起和展开时正文保持原来的宽度。目录与排版面板共用浮层，切换时不挤动正文。
- **在外部编辑后接着读。** 纸页会留意当前笔记、相关资源与文件树的变化。点击库名旁的刷新按钮或按 **⌘ R**，即可重扫可见目录、清空缓存并重读当前笔记。其他笔记在打开时读取，Markdown 会尽量保留当前段落。

| 固定本页目录 | 调整阅读排版 |
| --- | --- |
| [![固定章节目录和阅读区](docs/images/outline.png)](docs/images/outline.png) | [![阅读排版面板](docs/images/layout.png)](docs/images/layout.png) |

### 阅读离线网页

网页和 Markdown 在同一棵文件树中打开。HTML 保留原有样式，可引用笔记库内的本地图片和样式表。默认限制脚本和联网资源。只有在信任网页来源时才临时启用交互，切换或重载后会恢复默认限制。依赖在线接口、浏览器存储或外部服务的页面可能无法完整显示。

[![纸页内预览带本地样式表的 HTML 收藏](docs/images/html.png)](docs/images/html.png)

## 常用快捷键

| 快捷键 | 操作 | 快捷键 | 操作 |
| --- | --- | --- | --- |
| ⌘ O | 打开笔记文件夹 | ⌘ R | 刷新整个笔记库 |
| ⌘ K | 查找文件或路径 | ⌘ F | 在本页查找 |
| ⌘ B | 展开或收起左栏 | ⇧ ⌘ T | 固定或自动隐藏标题栏 |
| ⌘ [ / ⌘ ] | 后退或前进 | ⌘ J | 在访达中显示 |
| ⌘ , | 阅读排版 | Esc | 关闭临时面板 |

## 从源码构建

原生窗口和文件访问采用 Swift、AppKit 与 WebKit。阅读界面使用 React、TypeScript 和 Vite。准备 Apple 芯片的 Mac、Xcode 或命令行工具、Node.js 24 和 npm，在终端执行以下命令。

```sh
git clone https://github.com/junforge-dev/Zhiye.git
cd Zhiye
npm ci
./script/build_and_run.sh --build
```

应用生成在 `dist/纸页.app`。运行 `./script/create_dmg.sh` 可以生成 DMG 和校验文件。网页源码位于 `docs`。随应用分发的第三方许可说明位于 `Contents/Resources/ThirdPartyNotices.txt`。

<details>
<summary>代码结构和回归测试</summary>

## 实现位置

- `native/Library.swift` 枚举目录、解析路径、读取文件、合并 FSEvents 事件。目录过滤只用于枚举，图片等资源可以位于被过滤的文件夹中。
- `native/main.swift` 提供主窗口、打开目录、阅读偏好和 Typora、访达入口。只有来自应用主页面的消息才会调用原生操作。
- `native/ResourceHandler.swift` 在私有协议下提供当前根目录内的本地资源。HTML 通过沙盒 iframe 预览，默认不运行脚本。
- `native/ReaderWindow.swift` 统一窗口与阅读标题栏，保留原生窗口按钮，并限定拖动区域。
- `src/Layout.tsx` 处理可调分隔线、窗口边距和标题栏显隐。布局偏好单独保存，重置字体等排版设置不会影响布局。
- `src/Sidebar.tsx` 按当前视区渲染文件树，支持键盘导航、名称和路径过滤。
- `src/render.worker.ts` 用 markdown-it、KaTeX 和 highlight.js 在后台排版，按完整块分批返回。主线程经 DOMPurify 清理后显示。
- `src/Reader.tsx` 处理长文、链接、图片放大和宽度变化、外部更新后的段落定位。`src/Find.tsx` 按需建立当前笔记的检索索引。
- `src/article.css` 负责正文和 Markdown 元素。`src/ui.css` 负责窗口、文件树、主题和菜单。
- `examples/` 是尚未选择笔记文件夹时使用的演示内容。实际示例副本在应用支持目录中。重新打包不会覆盖用户已有的副本。

## 核对修改

```sh
npm run build
./script/check_library.sh
./script/build_and_run.sh --test
```

第一步运行类型检查和生产构建。第二步在 `dist` 下生成并清理一万个测试文件。第三步启动独立标识的验证应用，在项目旁的 `../qa` 中生成测试笔记、截图、`validation.log` 和结束标记 `validation-end.txt`。结束标记为 `ok` 时通过。测试时请让窗口保持可见。可在日志中核对面板逐帧位置、禁用文件通知后的手动刷新、连续写入、HTML 资源更新、长文渲染和滚动采样。测试应用会自动退出。另可运行 `./script/build_and_run.sh --test --check-fullscreen` 检查全屏切换。此项会短暂激活测试窗口。

</details>
