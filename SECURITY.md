# Data handling and security

PaperSync is for one trusted user on a local computer. Run it in a private directory with appropriate OS permissions. Only open trusted input documents and workspaces. Keep your system, TeX distribution, Python and PDF libraries up to date.

- The web server listens on IPv4 loopback. The private path in its URL grants local access. Do not forward the port, post the URL, or publish screenshots showing it.
- One library link gives access to all manuscripts in that library. Each paper has its own revision history, but this separation does not provide access control between users. Keep the entire `.papersync-library/` private, including recent selections, session associations and temporary uploads. Uploads left by an interrupted import can remain on disk until a later upload cleans them up after 24 hours.
- Ordinary local edits do not initiate model requests. When you send a question, the selected excerpt and question go to the bound Codex session. Revision tasks can use the full paper as context even when the allowed changes cover only selected paragraphs. Enabled style preferences and selected excerpts are included in new revision requests. Review these inputs before sending.
- The agent protocol checks consistency of the request, proposed text, review and generated artifacts. Hashes do not authenticate a reviewer or guarantee factual accuracy. Review important changes yourself.
- Importing a TeX project runs XeLaTeX or pdfLaTeX on a copy. Local classes, packages and macros are executable input. Dependency checks and disabled shell escape do not sandbox TeX. Inspect the sources before importing. Use an isolated environment for projects you cannot trust. Keep untrusted projects away from private data.
- The private manuscript archive in `.papersync-history.git/` is separate from the source repository. Drafts, local answers, samples, submissions, previews and archive snapshots can contain sensitive text. Restoring a paper creates a new version. Earlier versions and local notes remain on disk. Local storage is not encrypted by PaperSync.
- Avoid commands that delete ignored files, including `git clean -x`. Back up your private project separately before moving it. For distribution, use a reviewed source commit and `git archive`. Never send a zipped working directory.

Use GitHub private vulnerability reporting if enabled. Otherwise contact the maintainer privately for sensitive details. Please use fictional input for public bug reports.

## Optional Tailscale proxy

Use only on a trusted personal host. The optional proxy listens on IPv4 loopback port 52178 and expects Tailscale Serve to authenticate the user and set its identity header. Never expose that listener directly, forward the editor port, or enable Funnel. Local processes can supply arbitrary headers. Keep the random URL private even on the tailnet. All devices signed in as the machine owner with that link can read and edit the whole library and submit to the bound session. Disable the persistent Serve route before releasing the proxy port.
