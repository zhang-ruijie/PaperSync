# PaperSync

**简体中文** · [English](README.en.md) · [双语示例](examples/reading.json) · [审核协议](REVISION.md) · [MIT 许可](LICENSE)

**对照英文原稿读中文译文，在原文中修改并审核 Codex 的双语修订。**

PaperSync 是一款在本机运行的双语 LaTeX 论文编辑器。左侧显示英文原稿，右侧显示中文译稿。你可以在编译预览里查看分页和双栏排版，也可以切换到自适应编辑，让文字随窗口宽度换行。

想重写摘要时，可以直接在中文摘要末尾加一句话。

> （请重写整段摘要，保留实验数字，突出研究动机。）

点击「提交给 Codex」，勾选摘要并选择「生成后先审核」，就能在原文旁比较英文候选和中文回译，再决定采用哪些改动。

| 想做什么 | 怎么操作 |
| --- | --- |
| 在 Codex 里打开 | [安装本机插件](#在-codex-侧边栏打开)后，点侧边栏的 **PaperSync**，也可以在当前对话的侧面板添加同名标签页。 |
| 切换论文 | 在[论文库](#论文库)点选标题。编辑时点左上角的论文标题返回。 |
| 找到对应的英文 | 单击中文句子，左栏会高亮匹配的英文。两边共有的数字或编号可以定位到词。 |
| 修改中文 | 在编译预览中单击文字直接输入，双击切到自适应编辑。保存中文草稿不会自动改动英文。 |
| 修改英文 | 在左栏点「编辑英文」，保留 LaTeX 标记。提交选中的段落后，审核中文回译。 |
| 提问或批注 | 拖选正文后选择「提问」或「批注」。批注保存在本机，也可以稍后转成修改请求。 |
| 审核与恢复 | 在上下文中比较候选，逐处采用、批量处理或暂缓决定。可通过本地 Git 历史恢复早期版本。 |

## 快速开始

支持 Windows、macOS 和 Linux。可以先用示例体验本地编辑、编译预览和版本历史。需要提问或同步双语稿时，再[连接 Codex](#连接当前-codex-对话)。

### 安装依赖

- **运行环境**　Node.js 22 或更高版本、Python 3.10 或更高版本、Git 2.28 或更高版本，以及 tar。
- **LaTeX**　需要 XeLaTeX、ctex、xeCJK、geometry 和 graphicx。可安装完整的 TeX Live，macOS 也可使用 MacTeX。
- **中文字体**　支持宋体、微软雅黑、华文宋体、苹方、Fandol 和 [Noto Sans CJK SC](https://github.com/notofonts/noto-cjk)。如果单独下载了 `NotoSansCJKsc-Regular.otf`，可将 `PAPERSYNC_FONTS_DIR` 指向字体所在目录。

### 运行示例

下载并解压项目后，重新打开终端，进入包含 `cli.mjs` 的目录，按系统运行以下命令。

**Windows PowerShell**

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
node cli.mjs doctor
node cli.mjs demo
```

**macOS 和 Linux**

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
node cli.mjs doctor
node cli.mjs demo
```

打开命令打印的本机链接。示例保存在 `.papersync-demo/`，与正式项目隔离。用 `node cli.mjs stop --demo` 停止服务，下次运行 `node cli.mjs demo` 可以继续。可在 [GitHub Actions](https://github.com/zhang-ruijie/PaperSync/actions/workflows/test.yml) 查看三系统测试结果。

## 论文库

打开 Codex 里的 **PaperSync** 就能看到论文库。只用本机网页时，装好依赖后运行以下命令，打开终端显示的地址。

```sh
node cli.mjs library
```

- **选择论文**　点击标题进入双语对照。已绑定的对话会优先显示上次选中的稿件。同名论文会显示各自的编号。打开和切换都不会提交修改。
- **切换论文**　点编辑器左上角的标题。PaperSync 会先保存草稿，遇到冲突会留在原稿。别的窗口继续编辑各自打开的论文。
- **新建论文**　填写标题后创建可编译的双语模板，含作者、摘要、引言和正文占位文字。
- **导入论文**　选择 LaTeX 工程文件夹、ZIP 或不依赖外部文件的单个 `.tex`。选择主文件和编译器，按需附上配套中文译稿。确认工程来源可信后点「导入并打开」。省略译稿时右侧显示英文占位稿。

每次导入最多选择 1,500 个文件，合计不超过 40 MiB。ZIP 支持未加密的普通存储或 Deflate 压缩，解包后不超过 120 MiB。另选的中文译稿限 1 MiB，支持与英文稿逐项配对的 JSON、TXT 或 TeX。

旧版项目会自动列在论文库中，原目录保持不变。新增论文放在 `.papersync-library/<编号>/`，每篇有独立的草稿、批注、审稿任务和 Git 历史。备份时请包含隐藏目录。示例的论文库位于 `.papersync-demo/` 内，和正式库分开。

## 导入自己的论文

通常直接在论文库点「导入论文」即可。以下命令供需要检查段落配对或使用纯文本 JSON 的人使用。`init` 只初始化根目录中的一篇稿件，并拒绝覆盖已有稿件。其他论文可继续从论文库添加。

### 已有 LaTeX 工程

请只导入可信的 UTF-8 LaTeX 工程。左栏使用原稿的文档类、纸张和栏数。程序会把主文件和已识别的依赖复制到本地工作区，支持用 `\input{...}` 或 `\include{...}` 引入子文件。采用修改时只在新版副本中替换相应源文，原工程不会被覆盖。

<details>
<summary>用仓库中的 A4 双栏示例试一次 LaTeX 导入</summary>

以下命令会将[英文示例](examples/paths.tex)和[配套译文](examples/paths.zh.txt)导入当前目录，占用正式项目的位置。请在单独的源码目录中试用。

```sh
node cli.mjs init examples/paths.tex --zh examples/paths.zh.txt
node cli.mjs start
```

</details>

如果手上只有英文原稿，先列出可编辑段落。这一步不会编译论文。

```sh
node cli.mjs inspect ../paper/main.tex --out ../pairs.json
```

在 `pairs.json` 中自己填写或让 Codex 翻译每项的 `zh` 字段，保留条目顺序、`kind` 和 `en`。已有配套译文时，可以直接用译文文件替换下面的 `../pairs.json`。

```sh
node cli.mjs init ../paper/main.tex --zh ../pairs.json
node cli.mjs start
```

- 英文默认用 XeLaTeX。如果原项目用 pdfLaTeX，请在导入命令末尾加上 `--engine pdflatex`。后续修订会沿用所选引擎，中文仍由 XeLaTeX 编译。
- `--zh` 也接受可编辑段落类型与顺序一致的中文 `.tex`，或按导出顺序每行一段的 UTF-8 译文。省略时右侧显示标明待译的英文占位稿。导入不会自动调用模型。
- 主文件应包含 `\title`、`document` 环境和至少一个 `\section`。请先安装原稿所需的文档类和宏包，依赖使用工程内的固定相对路径。默认使用预编译的 `.bbl`，请检查 PDF 中的引用。
- 对可信的 pdfLaTeX 项目，可在导入时设置环境变量 `PAPERSYNC_SUBMISSION=1` 并选择 `--engine pdflatex`。此模式以 `main.tex` 为入口，直接从 `paper.pdf` 渲染预览。使用传统文献命令时运行一次 pdfLaTeX、一次 BibTeX 和三次 pdfLaTeX，请提供对应的 .bib 和样式。此模式不运行 Biber 或自定义脚本。审稿行号可通过 `PAPERSYNC_NUMBERED_LINES=1` 在定位时过滤。
- Windows 可设置 `PAPERSYNC_JUNCTION` 为已有目录联接的绝对路径。仅当联接指向本项目上一版英文目录时，发布后才会更新它。
- 右栏用通用中文双栏模板排版可编辑的正文。浮动图表、行间公式和附录保留在英文原稿中。支持显式引用的 `.txt` 代码清单。原生工程暂不支持自动增改章节结构，动态路径、复杂宏和部分期刊模板可能需要先整理。
- 中文稿可以用 `$x_i^2$`、`\(\frac{\alpha}{2}\)`、`\textbf{加粗}` 和 `\emph{强调}`。支持常用行内公式和简单格式，其他命令按文字显示。
- 对照时单击中文，左栏英文 PDF 或英文草稿会高亮对应句。两边共有的数字、编号等可精确到词。程序结合顺序、长度和共有词估计拆句或合句，建议核对复杂改写。找不到对应位置的批注不会触发整段高亮。

### 已有中英文纯文本

把[示例文件](examples/reading.json)复制到项目外，保存为 UTF-8 编码的 `manuscript.json`，按中英文对应关系填写。这个入口使用通用双栏模板。

| 项目 | 规则 |
| --- | --- |
| 文首 | 按顺序填写 `title`、`author`、`abstract`。`keywords` 可省略。 |
| 正文 | 从 `section` 开始，支持 1 至 99 个主节。`subsection` 是小节，`paragraph` 是段落。 |
| 双语文字 | 每项都含 `en` 和 `zh`，用单行纯文本填写。标题不需要人工编号。 |
| 图或表 | 用 `figure` 或 `table`，在双语题注之外加 `file`，值为 JSON 同目录的单页 PDF 文件名，例如 `plot.pdf`。默认单栏。添加 `"width": "full"` 可让图表在中英文预览中跨两栏。 |

```sh
node cli.mjs init ../manuscript.json
node cli.mjs start
```

### 查看编译结果与停止服务

在原会话执行 `node cli.mjs stop` 即可停止正式项目服务。

以下路径相对于各自的稿件目录。最新保存稿的中文编译预览在 `compiled/cn.pdf`。初始英文稿在 `template/main.pdf`。同步后，在本地 `paper.json` 找到 `englishJob`，对应的英文文件在 `submissions/<englishJob>/english/`。

## 在 Codex 侧边栏打开

在支持[应用入口](https://developers.openai.com/plugins/build/extensions#sidebar-apps)的桌面客户端里，可以直接打开双语对照。安装时需要支持 `codex plugin` 命令的 Codex CLI。请先安装上面的运行依赖，然后在项目根目录选择一组命令。

**使用正式论文库（可以从空库开始）**

```sh
node cli.mjs plugin
codex plugin marketplace add ./.papersync-plugin
codex plugin add papersync@papersync-local
```

**只体验示例**

```sh
node cli.mjs plugin --demo
codex plugin marketplace add ./.papersync-demo/.papersync-plugin
codex plugin add papersync@papersync-demo
```

第一条命令只在本机生成配置，后两条命令在 Codex 中注册并安装插件。示例和正式项目使用同名服务，请只启用其中一个。配置里有本机路径，请勿分享。移动项目后请重新生成配置并更新安装。

- **全屏阅读**　点左侧栏的 **PaperSync**。
- **边聊边改**　在目标对话的侧面板添加 **PaperSync** 标签页。两种入口都会先打开论文库，选稿后左侧显示英文、右侧显示中文。

侧栏优先连接 Codex 提供的对话。如果全局入口没有提供对话，可在本机的 `.papersync-runtime/panel-connections.json` 中用 JSON 对象将论文项目 ID 映射到该论文之前提交过的对话 ID。打开稿件时会自动尝试连接，失败时可点「连接 Codex」重试。连接不会发送正文。发送前请核对会话尾号。此文件仅保存在本机，请勿分享。

## 连接当前 Codex 对话

在要接收任务的 Codex 对话中打开项目目录，让它运行 `node cli.mjs library`。使用示例时让它运行 `node cli.mjs demo`。打开该对话返回的链接。请勿跨会话复用地址。对话中需要核对目标时，可让 Codex 用 `list_papers` 查看标题和编号。多篇论文共存时，`read_paper` 需要明确的 `projectId`。

- **只在本机写作**　无会话也可编辑、预览、保存和查看历史。`doctor` 将可选的 Codex 检查标为 `SKIP` 时仍可本地使用。
- **提出修改要求**　可以把要求写在中文段落的括号里，再点「提交给 Codex」。勾选需要同步的段落，选「生成后先审核」即可在原文核对候选。选「提交并自动同步双语」会尝试采用首选。存在冲突或无法可靠对齐时会转入审核。
- **在自适应视图审核**　收到修订后，点正文旁的编号查看候选，也可用上一段、下一段导航。切换编译预览和自适应编辑时，两边共用同一套选择。编号和高亮不会写入正文。
- **分开整理批注和问答**　「批注」保存本地笔记，可转为修改要求。「问答」按讨论串区分未解决和已解决。可标记已读、全部已读、解决或重新打开。解决后仍保留历史。
- **一起修改多处选区**　选中文字，点「修改 → 加入待修改」。重复选取后，从「待修改」或「提交给 Codex」勾选同一语言的多处要求。中文草稿可以单独提交。公式和图位授权按段设置，同一段不要混合多项授权。选区变动后请移除旧项并重新选择。
- **改公式或删除含公式的句子**　普通正文修改保留公式和引用。如要修改数学表达式，请在「修改范围」选择允许修改公式。删除整句时可选择一并删除行内公式。支持常用数学命令，引用、标签、文件操作和环境仍受保护。
- **调图片位置**　在中文图注中选择文字，点「修改」，选择页顶、页底、靠近正文、浮动页或自动。只改变 LaTeX 浮动位置参数，保留图片及图注。页面空间和模板决定实际落点。跨栏图不支持页底，复杂嵌套环境须手动核对。
- **改英文**　点左栏「编辑英文」，保留 LaTeX 标记并修改正文。点「提交英文」勾选要回译的段落。英文必须与草稿一致，中文回译经确认后才采用。同段有两种语言的未处理编辑时，先解决冲突。
- **边读边审**　在「大纲与图表」里定位章节。打开图表，点「固定」再打开第二张。遇到编译错误时可以定位原文。部分格式问题支持在副本上「验证修正」，确认后才改稿。
- **参考自己的文章**　在「更多操作 → 写作参考」导入节选，勾选后启用。仅选择你允许交给 Codex 的材料。

完整双语审核要求运行环境提供 `CODEX_THREAD_ID`、可使用 [codex queue](https://developers.openai.com/codex/cli/reference/#codex-queue) 的程序和独立智能体。PaperSync 只向服务启动时绑定的会话投递。切换对话不会让已打开的面板自动改投其他会话。

## 常见问题

- **找不到工具**　可设置 `PAPERSYNC_PYTHON`、`PAPERSYNC_XELATEX`、`PAPERSYNC_PDFLATEX`、`PAPERSYNC_GIT`、`PAPERSYNC_TAR`、`PAPERSYNC_CODEX` 指向相应的可执行文件。Windows 请使用原生 `.exe` 文件。路径中不要附加参数。
- **预览失败**　从终端确认 `xelatex --version` 可用，再检查 ctex、中文字体和 xeCJK 是否安装完整。`doctor` 检查可执行文件，示例编译才会实际加载字体和宏包。
- **连接被拒绝**　从原对话重新执行启动命令，使用本次输出的链接。请保留尚未保存的标签页。
- **分享或备份**　阅读[数据说明](SECURITY.md)。请勿分享本地链接、未脱敏日志、会话信息或整个工作目录。

## 隐私与开发

本机链接可以访问稿件，请勿公开分享。提交给 Codex 时，即使只授权修改部分段落，智能体也可能读取全文来理解上下文。使用未发表的论文前，建议先阅读[数据与安全说明](SECURITY.md)。

运行 `npm test` 可检查核心功能。`npm run test:full` 会在临时项目中实际编译 PDF，并用模拟的 Codex 回复验证审核流程。详见[贡献指南](CONTRIBUTING.md)。

PaperSync 的部分交互设计参考了 [BiWrite](https://github.com/zzccppp/biwrite)，代码独立实现，可单独运行。项目采用 [MIT 许可证](LICENSE)。

## 可选的 Tailscale 私网访问

在自己的两台设备上登录同一 Tailscale 账号。需要可用的 Tailscale CLI、Serve 和 HTTPS。先运行 `tailscale serve status` 确认 8443 端口未占用。在目标 Codex 会话的项目目录中运行以下命令并保持进程运行。

```sh
npm run tailnet
```

在另一终端启用私网转发。首次使用时按 Tailscale 的提示授权 Serve。

```sh
tailscale serve --bg --https=8443 http://127.0.0.1:52178
```

在远程设备打开第一条命令打印的完整私密链接。链接可访问整个论文库，请勿分享。服务仅允许这台电脑所属账号的设备访问。双语同步和提交需要启动时已绑定支持队列的 Codex 会话。重新启动后使用新打印的链接。停止使用时先执行 `tailscale serve --https=8443 off`，再用 Ctrl+C 关闭转发进程。不要启用 Funnel。参见[安全说明](SECURITY.md)。

## 正文段落合并与拆分

在内置双语模板的同一节内，连续正文段落可作为一组提交和审核。拆分时，候选中的 `⟦P⟧` 标记在接受后转换为实际分段。跨标题、图表及原生 LaTeX 导入项目的结构变动仍需单独核对。
