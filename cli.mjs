// Cross-platform launcher. A demo has its own manuscript, snapshots and URL.
import fs from 'node:fs'
import {join, resolve} from 'node:path'
import {spawnSync, execFileSync} from 'node:child_process'
import {root, python, runtimeEnv, git, tar, codex} from './runtime.mjs'

const args = process.argv.slice(2)
const command = args.shift() || 'help'
const demo = command === 'demo' || args[0] === '--demo'
const cwd = demo ? join(root, '.papersync-demo') : root
const env = {...runtimeEnv(), PAPERSYNC_PYTHON: python}
const version = JSON.parse(fs.readFileSync(join(root, 'package.json'))).version
const ready = () => ['sample.txt', 'template/main.tex', 'template/mapping.json', 'template/main.pdf'].every(f => fs.existsSync(join(cwd, f)))
const usage = `PaperSync ${version}
  node cli.mjs doctor              Check local tools
  node cli.mjs demo                Start or resume the isolated example
  node cli.mjs init <input.json>   Import paired text in a fresh checkout
  node cli.mjs inspect <main.tex> [--out pairs.json]   List editable spans without compiling
  node cli.mjs init <main.tex> [--zh translations.json|.txt|.tex] [--engine xelatex|pdflatex]
  node cli.mjs library             Open the library, even with no manuscript yet
  node cli.mjs start               Start the imported project
  node cli.mjs stop [--demo]       Stop this session's local server
  node cli.mjs plugin [--demo]     Prepare the local Codex sidebar plugin
  node cli.mjs finish <job-id>     Validate a reviewed bridge submission`

function run(file, argv, options = {}) {
  return execFileSync(file, argv, {cwd, env, windowsHide:true, encoding:'utf8', ...options})
}
function doctor() {
  let missing = false
  function check(name, file, argv, required = true) {
    const res = spawnSync(file, argv, {env, encoding:'utf8', windowsHide:true, timeout:15000})
    if (res.status === 0) {
      console.log('OK   ' + name + ' · ' + res.stdout.split(/\r?\n/)[0].slice(0,100))
    } else {
      console.log((required ? 'FAIL ' : 'SKIP ') + name + ' · ' + (res.error?.message || res.stderr?.trim().split('\n').at(-1) || file))
      if (required) missing = true
    }
  }
  check('Node.js', process.execPath, ['-e',"console.log(process.version);process.exit(+process.versions.node.split('.')[0] < 22 ? 1 : 0)"])
  check('Python 3.10+', python, ['-c', 'import sys; print(sys.version.split()[0]); assert sys.version_info >= (3,10)'])
  check('PDF libraries', python, ['-c', 'import pypdfium2,PIL;print("pypdfium2 + Pillow")'])
  check('XeLaTeX', env.PAPERSYNC_XELATEX || 'xelatex', ['--version'])
  check('Git', git, ['--version'])
  check('tar', tar, ['--version'])
  check('Codex queue (optional)', codex, ['queue','--help'], false)
  if (missing) {
    process.exitCode = 1
    console.error('See README.md for installation and executable overrides.')
  }
}

function init(input, flags = []) {
  if (ready()) throw Error('This checkout already has a project. Use a fresh checkout for another paper.')
  const native = /\.tex$/i.test(input)
  if (flags.length && !native) throw Error('--zh and --engine require a .tex main file')
  const options = new Map()
  for(let i=0;i<flags.length;i+=2){
    const flag=flags[i],value=flags[i+1]
    if(!['--zh','--engine'].includes(flag)||options.has(flag)||!value||value.startsWith('--'))
      throw Error('Expected [--zh file] [--engine xelatex|pdflatex]')
    options.set(flag,flag==='--zh'?resolve(value):value)
  }
  run(python, ['-X','utf8','-B',native?'latex_import.py':'project.py','--init',resolve(input),
    ...Array.from(options).flat()], {stdio:'inherit'})
  if (native && !options.has('--zh')) console.log('No translation supplied. The right pane contains English placeholders.')
}
function prepareDemo() {
  if (fs.existsSync(cwd) && fs.lstatSync(cwd).isSymbolicLink()) throw Error('Unsafe demo directory')
  fs.mkdirSync(cwd, {recursive:true,mode:0o700})
  // Copy only program files. Never seed a demo with a real document or task.
  for (const name of fs.readdirSync(root)) {
    if (!/^[a-z_][\w-]*\.(?:py|mjs|js)$/.test(name) && !['index.html','REVISION.md','package.json','LICENSE'].includes(name)) continue
    const file = join(cwd, name)
    if (fs.lstatSync(file, {throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Unsafe demo file')
    fs.copyFileSync(join(root, name), file)
  }
  if (!ready()) init(join(root, 'examples','reading.json'))
}

function plugin() {
  const target = join(cwd,'.papersync-plugin')
  const name = demo ? 'papersync-demo' : 'papersync-local'
  const write = (file, value) => fs.writeFileSync(join(target,file),JSON.stringify(value,null,2)+'\n',{mode:0o600})
  fs.mkdirSync(join(target,'.codex-plugin'),{recursive:true,mode:0o700})
  fs.mkdirSync(join(target,'.agents','plugins'),{recursive:true,mode:0o700})
  write('.codex-plugin/plugin.json',{name:'papersync',version,description:'Bilingual writing and review',mcpServers:'./.mcp.json'})
  write('.mcp.json',{mcpServers:{papersync:{command:process.execPath,args:[join(cwd,'server.mjs')],env:{PAPERSYNC_PYTHON:python}}}})
  // Limit the install source to this generated directory. Manuscripts,
  // preview images and local history stay outside the Codex plugin cache.
  write('.agents/plugins/marketplace.json',{name,plugins:[{
    name:'papersync',source:{source:'local',path:'./'},
    policy:{installation:'AVAILABLE',authentication:'ON_INSTALL'},category:'Productivity'
  }]})
  console.log('Local plugin directory (machine-specific, keep private): '+target)
  console.log('To install from the project root, run:')
  console.log('codex plugin marketplace add '+(demo?'./.papersync-demo/':'./')+'.papersync-plugin')
  console.log('codex plugin add papersync@'+name)
}

try {
  if (command === 'doctor') doctor()
  else if (command === 'inspect' && !demo && (args.length===1||args.length===3&&args[1]==='--out')) {
    const json = run(python,['-X','utf8','-B','latex_import.py','--inspect',resolve(args[0])],{maxBuffer:16000000})
    if (args[2]) fs.writeFileSync(resolve(args[2]),json,{flag:'wx',mode:0o600})
    else process.stdout.write(json)
  } else if (command === 'init' && !demo && args.length) {
    init(args[0],args.slice(1))
    console.log('Project ready. Run node cli.mjs start')
  } else if (['demo','stop','start','plugin','finish','library'].includes(command)) {
    if (command === 'demo' || (command === 'plugin' && demo)) prepareDemo()
    if (!ready() && !['stop','library','plugin','start'].includes(command)) throw Error('No project here. Run node cli.mjs demo or node cli.mjs init <input.json>.')
    if (command === 'plugin') plugin()
    else if (command === 'finish') {
      const id = args[demo ? 1 : 0]
      if (!id) throw Error('Expected a job ID')
      run(python, ['-X','utf8','-B','bridge.py','finish',id], {stdio:'inherit'})
    } else {
      const stop = command === 'stop'
      const result = run(process.execPath, ['server.mjs','--web',...(stop?['--stop']:[])],{timeout:45000}).trim()
      console.log(stop ? result : result + (command==='library'||!ready()?'#library':'#compare'))
    }
  } else {
    console.log(usage)
    if (command !== 'help' && command !== '--help') process.exitCode = 2
  }
} catch (error) {
  console.error(error.stderr?.trim() || error.message)
  process.exitCode = 1
}
