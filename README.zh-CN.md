# PaperSync 使用指南

[English](README.md) · [双语示例](examples/reading.json) · [审核协议](REVISION.md)

在同一页看英文原稿与中文译稿。中文预览里，单击文字就能编辑，双击切到自适应正文，拖选后可以提问、批注或要求改写。英文编辑区按段落展示 LaTeX 源文。你可以只同步勾选的几段，其余修改留在草稿。

## 安装和体验

需要 Node.js 22 或更新版、Python 3.10 或更新版、Git 2.28 或更新版、tar，以及包含 XeLaTeX、ctex、xeCJK、geometry 和 graphicx 的 TeX 环境。可安装完整 TeX Live，Mac 也可用 MacTeX。中文字体可以使用宋体、微软雅黑、华文宋体、苹方、已有的 Fandol 或 [Noto Sans CJK SC](https://github.com/notofonts/noto-cjk)。若下载了单独的 `NotoSansCJKsc-Regular.otf`，可将 `PAPERSYNC_FONTS_DIR` 指向字体所在目录。安装后重新打开终端，进入解压后的项目目录。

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

打开命令打印的本机链接。示例保存在 `.papersync-demo/`，与正式项目隔离。用 `node cli.mjs stop --demo` 停止服务，下次运行 `node cli.mjs demo` 可以继续。请用 [自动测试页面](https://github.com/zhang-ruijie/PaperSync/actions) 查看各系统的实际验证结果。

## 换成自己的稿件

### 已有 LaTeX 工程

请在新的 PaperSync 目录里导入可信的 UTF-8 LaTeX 工程。左栏使用原稿的文档类、纸张和栏数。程序会把主文件和已识别的依赖复制到本地工作区，支持用 `\input{...}` 或 `\include{...}` 引入子文件。采用修改时只在新版副本中替换相应源文，原工程不会被覆盖。可先试用 [A4 双栏示例](examples/paths.tex)和[配套译文](examples/paths.zh.txt)。

```sh
node cli.mjs init examples/paths.tex --zh examples/paths.zh.txt
node cli.mjs start
```

导入自己的论文时，先用 `inspect` 列出可编辑的段落。这一步不会执行 TeX。请自己或让 Codex 只填写 JSON 里的 `zh` 字段，保留条目顺序、`kind` 和 `en`，然后运行后两条命令。

```sh
node cli.mjs inspect ../paper/main.tex --out ../pairs.json
node cli.mjs init ../paper/main.tex --zh ../pairs.json
node cli.mjs start
```

- 英文默认用 XeLaTeX。如果原项目用 pdfLaTeX，请在 `init` 后加上 `--engine pdflatex` 参数。后续修订会沿用所选引擎，中文仍由 XeLaTeX 编译。
- `--zh` 也接受可编辑段落类型与顺序一致的中文 `.tex`，或按导出顺序每行一段的 UTF-8 译文。省略时右侧显示标明待译的英文占位稿。导入不会自动调用模型。
- 主文件应包含 `\title`、`document` 环境和至少一个 `\section`。请先安装原稿所需的文档类和宏包，依赖使用工程内的固定相对路径。程序不运行 BibTeX、Biber 或自定义脚本，需要参考文献时请提供配套的 `.bbl`，编译后检查引用。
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
| 图或表 | 用 `figure` 或 `table`，在双语题注之外加 `file`，值为 JSON 同目录的单页 PDF 文件名，例如 `plot.pdf`。 |

```sh
node cli.mjs init ../manuscript.json
node cli.mjs start
```

每个代码目录可以承载一篇论文和一个独立示例。初始化会拒绝覆盖已有稿件。换稿时请新建一份源码目录。在原会话执行 `node cli.mjs stop` 即可停止正式项目服务。

最新保存稿的中文编译预览在 `compiled/cn.pdf`。初始英文稿在 `template/main.pdf`。同步后，在本地 `paper.json` 找到 `englishJob`，对应的英文文件在 `submissions/<englishJob>/english/`。

## 连接当前 Codex 对话

在要接收任务的 Codex 对话中打开项目目录，让它运行 `node cli.mjs start`。使用示例时让它运行 `node cli.mjs demo`。打开该对话返回的链接。请勿跨会话复用地址。

- **只在本机写作**　无会话也可编辑、预览、保存和查看历史。`doctor` 将可选的 Codex 检查标为 `SKIP` 时仍可本地使用。
- **提出修改要求**　可以把要求写在中文段落的括号里，再点「提交给 Codex」。勾选需要同步的段落，选「生成后先审核」即可在原文核对候选。选「提交并自动同步双语」会尝试采用首选。存在冲突或无法可靠对齐时会转入审核。
- **只记批注**　拖选后点「批注」，不会写入正文。「更多操作 → 批注与问答」里可以把它转为修改请求。选「提问」只请求回答。
- **改英文**　点左栏「编辑英文」，保留 LaTeX 标记并修改正文。点「提交英文」勾选要回译的段落。英文必须与草稿一致，中文回译经确认后才采用。同段有两种语言的未处理编辑时，先解决冲突。
- **边读边审**　在「大纲与图表」里定位章节。打开图表，点「固定」再打开第二张。遇到编译错误时可以定位原文。部分格式问题支持在副本上「验证修正」，确认后才改稿。
- **参考自己的文章**　在「更多操作 → 写作参考」导入节选，勾选后启用。仅选择你允许交给 Codex 的材料。

完整双语审核要求运行环境提供 `CODEX_THREAD_ID`、可使用 [codex queue](https://developers.openai.com/codex/cli/reference/#codex-queue) 的程序和独立智能体。`node cli.mjs plugin` 可生成本机 Codex 插件描述文件，示例使用 `node cli.mjs plugin --demo`。该目录包含本机路径，移动项目后请重新生成。MCP 面板提供基础功能，完整工作流请用本机网页。

## 常见问题

- **找不到工具**　可设置 `PAPERSYNC_PYTHON`、`PAPERSYNC_XELATEX`、`PAPERSYNC_PDFLATEX`、`PAPERSYNC_GIT`、`PAPERSYNC_TAR`、`PAPERSYNC_CODEX` 指向相应的可执行文件。Windows 请使用原生 `.exe` 文件。路径中不要附加参数。
- **预览失败**　从终端确认 `xelatex --version` 可用，再检查 ctex、中文字体和 xeCJK 是否安装完整。`doctor` 检查可执行文件，示例编译才会实际加载字体和宏包。
- **连接被拒绝**　从原对话重新执行启动命令，使用本次输出的链接。请保留尚未保存的标签页。
- **分享或备份**　阅读[数据说明](SECURITY.md)。请勿分享本地链接、未脱敏日志、会话信息或整个工作目录。
