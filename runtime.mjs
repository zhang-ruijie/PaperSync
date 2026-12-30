// Every subprocess receives arguments directly. Overrides are executable paths,
// never shell command strings. A local virtual environment wins over PATH.
import {existsSync} from 'node:fs'
import {join, isAbsolute, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const root = fileURLToPath(new URL('.', import.meta.url))
const windows = process.platform === 'win32'
const native = name => windows ? name + '.exe' : name
const venv = join(root, '.venv', windows ? 'Scripts/python.exe' : 'bin/python')
const exe = value => value && !isAbsolute(value) && /[/\\]/.test(value) ? resolve(value) : value
export const python = exe(process.env.PAPERSYNC_PYTHON) ||
  (existsSync(venv) ? venv : windows ? 'python.exe' : 'python3')
export const git = exe(process.env.PAPERSYNC_GIT) || native('git')
export const tar = exe(process.env.PAPERSYNC_TAR) || native('tar')
export const codex = exe(process.env.PAPERSYNC_CODEX || process.env.CODEX_APP_RUNTIME_CLI_PATH) || native('codex')

export function runtimeEnv() {
  return {
    ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8',
    PYTHONDONTWRITEBYTECODE: '1'
  }
}
