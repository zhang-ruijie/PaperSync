# PaperSync

[简体中文](README.md) · **English** · [Example manuscript](examples/reading.json) · [Review protocol](REVISION.md) · [MIT](LICENSE)

**Read a paper in Chinese, revise it in either language, and review the English and Chinese changes together.**

PaperSync is a local editor with a Chinese interface. It compiles both PDFs locally with LaTeX. On the Chinese page, click to edit a line, double-click to enter the flowing editor, or drag over text to leave a note. Use the English editor to change a paired source paragraph and request a Chinese translation that preserves your English wording.

For example, type “(Rewrite the entire abstract. Keep all reported figures and emphasize the motivation.)” at the end of the Chinese abstract. Click **提交给 Codex** (Submit to Codex), select the abstract and choose **生成后先审核** (Review first). Compare the proposed English text and its Chinese back-translation in context before accepting changes.

| Task | Where to start |
| --- | --- |
| Open inside Codex | [Install the local plugin](#open-from-the-codex-sidebar), then select **PaperSync** in the sidebar or add it as a tab beside your conversation. |
| Read side by side | Open the comparison link, use the outline, locate matching sentences and pin figures or tables. |
| Revise selected passages | Choose the changed paragraphs to submit. Keep the rest as drafts. Compare candidates in context, defer a change, or accept a batch. |
| Check a problem | Jump to a compilation diagnostic and trial-compile a supported fix before accepting it. |
| Review with Codex | Ask a question, send an edit to the current session or add a section. The revision protocol separates intent, writing and independent review. |
| Recover work | Use local Git snapshots, shared review choices and conflict detection across windows. |

## Start with the example

Install Node.js 22+, Git 2.28+, tar, Python 3.10+ and a TeX distribution with XeLaTeX, ctex, xeCJK, geometry and graphicx. Install a Simplified Chinese font such as [Noto Sans CJK SC](https://github.com/notofonts/noto-cjk). PaperSync also recognizes SimSun, Microsoft YaHei, Songti SC, PingFang SC and older Fandol installations. For a standalone `NotoSansCJKsc-Regular.otf`, set `PAPERSYNC_FONTS_DIR` to its directory. Put the executables on PATH. The Node application uses built-in modules. Run these commands in the extracted repository.

**Windows PowerShell**

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
node cli.mjs doctor
node cli.mjs demo
```

**macOS and Linux**

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
node cli.mjs doctor
node cli.mjs demo
```

Open the printed local URL. The fictional example lives in `.papersync-demo/` and keeps its own drafts and history. Use `node cli.mjs stop --demo` to stop its server. Run `demo` again to resume. The desktop and web workflows target macOS, Windows and Linux. See the [test matrix](https://github.com/zhang-ruijie/PaperSync/actions/workflows/test.yml) for the results on each platform. Tests simulate Codex responses.

## Paper library

Open **PaperSync** in Codex or run the command below after installing the prerequisites. Follow the local URL it prints. You can start with an empty library.

```sh
node cli.mjs library
```

- **Choose a manuscript** in 论文库 (Library). The last selection in the bound conversation comes first. Identically titled papers show distinct IDs.
- **Switch papers** by clicking the title in the editor's upper left corner. PaperSync saves drafts first and stays on the current paper if there is a conflict. Each window keeps its own selection. Opening a paper never submits changes.
- **Create a paper** with 新建论文. Enter a title to generate a bilingual template with placeholders for the author, abstract, introduction and body.
- **Import a trusted paper** with 导入论文. Select a LaTeX folder, a ZIP or a standalone `.tex` file. Choose the main file and compiler. Optionally attach matching Chinese text before confirming compilation. Without a translation, the right pane shows English placeholders.

The picker accepts up to 1,500 files and 40 MiB per upload. Unencrypted ZIP archives may use Store or Deflate and expand to at most 120 MiB. Optional paired JSON, TXT or TeX translations are limited to 1 MiB.

Existing root manuscripts appear in place. Each new paper has its own directory under `.papersync-library/<id>/` with independent drafts, notes, reviews and Git history. Include hidden directories in private backups. The example uses a separate library inside `.papersync-demo/`.

## Import a manuscript

For most projects, use the library picker. The CLI below is useful for inspecting paragraph pairs and importing plain-text JSON. The `init` command reserves a single manuscript at the checkout root. Add further manuscripts through the library.

### Existing LaTeX project

Use a fresh checkout and a **trusted UTF-8 LaTeX article**. The left PDF uses the original class, paper size and columns. PaperSync copies referenced files into a private workspace, including literal `\input{...}` and `\include{...}` files. Approved changes patch mapped source ranges in a new edition. Your original files stay in place. To try the [A4 example](examples/paths.tex) with its [translation](examples/paths.zh.txt), use a separate checkout. This command initializes a manuscript in that checkout.

```sh
node cli.mjs init examples/paths.tex --zh examples/paths.zh.txt
node cli.mjs start
```

For your own paper, `inspect` lists editable rows without compiling TeX.

```sh
node cli.mjs inspect ../paper/main.tex --out ../pairs.json
```

Fill only the `zh` fields in the new JSON file, yourself or with Codex. Keep the order, `en` and `kind` unchanged. Then import the paired text and start the editor.

```sh
node cli.mjs init ../paper/main.tex --zh ../pairs.json
node cli.mjs start
```

- English compilation defaults to XeLaTeX. For a pdfLaTeX project append `--engine pdflatex` to the `init` command. Revisions reuse the selected engine. Chinese previews always use XeLaTeX.
- `--zh` also accepts a matching Chinese `.tex` with the same editable block types in the same order, or UTF-8 text with one translation per inspected row. Omit it to start with clearly labeled English placeholders. Import never sends text to a model.
- Use a conventional `\title`, `document` environment and at least one `\section`. Install the class and packages the project needs. Use literal relative paths inside the project. By default, include a matching prebuilt `.bbl` and verify the references.
- For trusted projects, set `PAPERSYNC_SUBMISSION=1` during import with `--engine pdflatex`. PaperSync builds `main.tex` and renders previews from `paper.pdf`. Traditional bibliographies use one pdfLaTeX pass, BibTeX and three more pdfLaTeX passes. Supply the database and style. Biber and custom scripts are unsupported. Set `PAPERSYNC_NUMBERED_LINES=1` to ignore review line numbers during alignment.
- On Windows, set `PAPERSYNC_JUNCTION` to the absolute path of an existing directory junction. Publication advances it only when it points to this project’s previous English edition.
- The right PDF uses the shared Chinese two-column template for editable text. Floats, display equations and appendices stay in the English source. Explicitly referenced `.txt` listings are included. Section insertion is disabled for native imports. Dynamic paths, complex macros and some journal templates may require preparation.
- In Chinese text, try `$x_i^2$`, `\(\frac{\alpha}{2}\)`, `\textbf{bold}` or `\emph{emphasis}`. Common inline math and simple formatting are recognized. Unsupported commands are shown literally.
- Click a Chinese sentence to locate its counterpart in the English PDF or draft. Shared numbers and identifiers can highlight just the matching term. Sentence pairing estimates splits and joins using order, lengths and shared terms. Check uncertain matches against the source. Unmapped notes do not trigger a paragraph-wide highlight.

### Paired text

Make a UTF-8 JSON file **outside the checkout** using [reading.json](examples/reading.json) as a guide. This workflow typesets both languages in a shared two-column article template.

```json
[
  {"kind":"title","en":"Footpaths","zh":"小径"},
  {"kind":"author","en":"Sample Author","zh":"示例作者"},
  {"kind":"abstract","en":"We compare two paths.","zh":"我们比较两条小径。"},
  {"kind":"section","en":"Introduction","zh":"引言"},
  {"kind":"paragraph","en":"One path follows the river.","zh":"一条小径沿河延伸。"}
]
```

Begin with `title`, `author`, `abstract` and optional `keywords`. Follow with 1–99 sections. Use `paragraph` and `subsection` blocks as needed. Each language takes one line per block. An optional `figure` or `table` block needs bilingual captions and a `file` such as `plot.pdf`, a trusted, single-page PDF in the JSON directory. Figures and tables occupy one column by default. Add `"width": "full"` to span both columns in both previews.

```sh
node cli.mjs init ../manuscript.json
node cli.mjs start
```

Initialization refuses to replace existing work. Run `node cli.mjs stop` from the same session to stop the server. Within each paper's directory, the original English PDF lives in `template/main.pdf`, approved English editions in `submissions/<englishJob>/english/main.pdf` and the last successfully compiled Chinese preview in `compiled/cn.pdf`.

## Open from the Codex sidebar

Use a desktop client with [app entrypoints](https://developers.openai.com/plugins/build/extensions#sidebar-apps) and a Codex CLI that supports `codex plugin`. After installing the prerequisites, run **one** of the following sets of commands from the project root.

**For the main library, including an empty library**

```sh
node cli.mjs plugin
codex plugin marketplace add ./.papersync-plugin
codex plugin add papersync@papersync-local
```

**For the fictional example**

```sh
node cli.mjs plugin --demo
codex plugin marketplace add ./.papersync-demo/.papersync-plugin
codex plugin add papersync@papersync-demo
```

The first command prepares local configuration. The next two register the marketplace and install the plugin. Enable one at a time because both use the same server name. Keep the generated directory private. It contains local paths. Regenerate the configuration and update the installation after moving the project.

- **Full screen** — Select **PaperSync** in the sidebar.
- **Beside a conversation** — Add **PaperSync** as a tab in that conversation's side panel. Both entries open the library. Select a paper to see the English and Chinese pages side by side.

The host conversation takes priority. If the global panel supplies no conversation, an optional local JSON object in `.papersync-runtime/panel-connections.json` can map project IDs to thread IDs previously used for submissions from that paper. Opening the paper checks the connection without sending text. Click **连接 Codex** to retry. Verify the session suffix before submitting and keep the mapping private.

## Connect Codex

### Review and writing controls

- Use the numbered markers in adaptive editing or the highlights in the compiled preview. Switching views preserves review decisions.
- Notes and Q&A have separate controls. Read status is independent of resolution. Resolve or reopen an entire conversation without deleting its history.
- Choose **修改 → 加入待修改** to collect selections. Open **待修改** or the main submission button to send several requests in one language together. Direct Chinese edits can be submitted separately.
- To edit math or delete a sentence containing inline notation, choose the corresponding permission under **修改范围**. References, labels and arbitrary TeX commands remain protected.
- Select text in a Chinese figure caption to request top, bottom, nearby, float-page or automatic placement. This changes the float specifier only. The document class and available space determine placement. Bottom placement is unavailable for double-column figures.

Local typing, previews and version history work without Codex. For AI requests, open this folder in the intended session and ask Codex to run `node cli.mjs library` or `node cli.mjs demo`. Use the URL returned in that session. The service reads `CODEX_THREAD_ID` and uses [codex queue](https://developers.openai.com/codex/cli/reference/#codex-queue). A working queue and a session that can use independent agents are required for the full review flow. Regular terminal launches provide local editing when no session is bound. Codex can check titles and IDs with `list_papers`. When the library contains multiple papers, `read_paper` requires an explicit `projectId`.

Set `PAPERSYNC_PYTHON`, `PAPERSYNC_XELATEX`, `PAPERSYNC_PDFLATEX`, `PAPERSYNC_GIT`, `PAPERSYNC_TAR` or `PAPERSYNC_CODEX` to an executable path if needed. On Windows point to native executables, including `codex.exe` when required. Do not include flags or shell wrappers.

PaperSync sends tasks only to the session bound when the service started. Changing the focused conversation does not redirect an open panel's requests.

## Privacy and development

Keep the local URL private. Your project contains the full manuscript, review requests, drafts and local Git history. Confirmed AI tasks may read the bilingual manuscript for context. Style references are opt-in. Read [data handling](SECURITY.md) before using unpublished material.

Run `npm test` for the core suite and `npm run test:full` for a temporary project with real typesetting and simulated reviews. See [contributing](CONTRIBUTING.md). The interaction design draws inspiration from [BiWrite](https://github.com/zzccppp/biwrite). PaperSync has its own implementation and runs independently.

## Optional private access with Tailscale

Sign in to Tailscale on both devices with the same personal account. Check that port 8443 is free using `tailscale serve status`. Run `npm run tailnet` in the intended Codex session and keep it running. In another terminal run `tailscale serve --bg --https=8443 http://127.0.0.1:52178` and authorize Serve and HTTPS if prompted. Open the full private URL printed by the first command on your second device. Keep it secret. It grants access to the entire library. Queued revisions require a queue-capable Codex session at launch.

Use the newly printed link after restarting. To stop, run `tailscale serve --https=8443 off` before stopping the proxy with Ctrl+C. See [security notes](SECURITY.md).

## Paragraph layout

In built-in bilingual templates, consecutive body paragraphs within a section can be merged or split as one review unit. Accepted `⟦P⟧` separators become real paragraph breaks. Review structural edits involving headings, figures or native LaTeX imports separately.
