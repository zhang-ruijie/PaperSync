# Contributing

Work in a clean checkout with the example in `examples/reading.json`. Follow the [installation guide](README.en.md), then install `requirements-test.txt` with your virtual environment's Python.

```sh
npm test
npm run test:full
```

The first command runs the unit and local service suites. Tests that require XeLaTeX can skip when the engine is absent. The full suite requires XeLaTeX and also runs paired editing, real PDF generation and simulated queue replies in a temporary directory. Keep tests independent of any real Codex conversation.

- The local supervisor and web API live in `service.mjs` and `server.mjs`. `runtime.mjs` resolves executable paths.
- `project.py` builds the initial mapping. `compile.py`, `texbuild.py` and `sync.py` handle Chinese layout, PDF rendering and English edits.
- `index.html` loads four local extensions. `writing.js` and `writing.mjs` manage the draft and reading tools.
- See [REVISION.md](REVISION.md) for the request, intent, proposal, audit and delivery flow. Test a forbidden edit as well as the intended change when changing authorization boundaries.

The repository uses an allowlist in `.gitignore`. Update it explicitly for new file types. Review `git diff --cached` and keep manuscript content, private URLs, session identifiers, build output and machine-specific plugin settings out of pull requests.
