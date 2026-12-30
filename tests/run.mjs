import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {root,python,runtimeEnv} from '../runtime.mjs'

const full = process.argv.includes('--full')
const env = {...runtimeEnv(), PAPERSYNC_PYTHON:python}
for (const key of ['CODEX_THREAD_ID','CODEX_APP_RUNTIME_CLI_PATH','PAPERSYNC_CODEX','PAPER_TEST_FILE','PAPER_EN','PAPER_OUT','PAPER_SECTIONS']) delete env[key]

function run(exe, args) {
  const res = spawnSync(exe, args, {cwd:root,env,stdio:'inherit',windowsHide:true})
  if (res.error) throw res.error
  if (res.status !== 0) process.exit(res.status || 1)
}
if (full) run(process.execPath, ['cli.mjs','doctor'])
for (const name of fs.readdirSync(root+'tests').sort()) {
  if (name==='run.mjs' || (!full && ['writing.mjs','latex_cli.mjs','library-import.mjs'].includes(name))) continue
  if (!/\.(?:cjs|mjs|py)$/.test(name)) continue
  console.log('\n== '+name)
  if (name.endsWith('.py')) run(python,['-X','utf8','-B','tests/'+name])
  else run(process.execPath,['tests/'+name])
}
