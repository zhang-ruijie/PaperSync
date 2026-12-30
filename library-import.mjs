// Import to a private staging area. Only a successfully built project becomes
// visible in the library. Uploaded files are never loaded as application code.
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {acquire} from './lock.mjs'

const run = promisify(execFile)
const MiB = 1024 ** 2
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const program = [
  'index.html','package.json','LICENSE','REVISION.md',
  'align.js','diagnostics.js','library.js','library-host.js','navigation.js','style.js','writing.js',
  'cli.mjs','history.mjs','library.mjs','library-import.mjs','lock.mjs','panel.mjs',
  'review-state.mjs','runtime.mjs','server.mjs','service.mjs','writing.mjs',
  'boundaries.py','bridge.py','compile.py','diagnostics.py','english_locations.py',
  'figure.py','inline_tex.py','intent.py','latex_import.py','latex_source.py','library_files.py',
  'listing_assets.py','locate.py','merge.py','project.py','protocol.py','review.py','rules.py',
  'sections.py','structure.py','style.py','sync.py','texbuild.py'
]

function directory(path) {
  if (!fs.lstatSync(resolve(path),{throwIfNoEntry:false})?.isDirectory()) throw Error('论文库目录无效或已失效')
}
function regular(path) {
  const stat = fs.lstatSync(path,{throwIfNoEntry:false})
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('不支持链接或特殊文件')
  return stat
}
function replace(path, data) {
  const tmp = path+'.'+randomUUID()
  try {
    fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600})
    fs.renameSync(tmp,path)
  } finally {
    fs.rmSync(tmp,{force:true})
  }
}
export function copyEngine(engine, dest) {
  directory(engine)
  directory(dest)
  const updates = []
  for (const name of program) {
    const from = join(engine,name), to = join(dest,name)
    if (!regular(from)) continue
    const data = fs.readFileSync(from)
    if (!regular(to) || !data.equals(fs.readFileSync(to))) updates.push([to,data])
  }
  for (const [path,data] of updates) replace(path,data)
}

async function execute(python, cwd, script, args) {
  if (!regular(join(cwd,script))) throw Error('程序文件缺失，请更新 PaperSync')
  const env = {...process.env, PYTHONUTF8:'1', PYTHONIOENCODING:'utf-8'}
  for (const key of ['PAPER_EN','PAPER_OUT','PAPER_TEST_FILE','PAPER_SECTIONS','PYTHONPATH']) delete env[key]
  try {
    const result = await run(python,['-X','utf8','-B',script,...args],{
      cwd,env,encoding:'utf8',timeout:165000,maxBuffer:8*MiB,windowsHide:true
    })
    return result.stdout
  } catch (err) {
    if (err.killed) throw Error('导入超时，请检查工程后重试')
    if (err.code==='ENOENT') throw Error('找不到 Python，请检查本机运行环境')
    throw Error(err.stderr?.trim().split('\n').at(-1)?.slice(0,500) || '导入失败，请检查文件和 LaTeX 环境')
  }
}

function starter({title, english=''}) {
  for (const value of [title,english]) {
    if (typeof value!=='string' || !value.isWellFormed() || value.length>256 || /[\p{Cc}\u2028\u2029]/u.test(value))
      throw Error('标题最多 256 个字符，请输入单行文字')
  }
  if (!title.trim()) throw Error('请填写论文标题')
  // project.py escapes user-provided text before writing English TeX.
  return [
    {kind:'title',zh:title.trim(),en:english.trim() || title.trim()},
    {kind:'author',zh:'作者',en:'Author'},
    {kind:'abstract',zh:'在这里撰写摘要。',en:'Write your abstract here.'},
    {kind:'section',zh:'引言',en:'Introduction'},
    {kind:'paragraph',zh:'在这里开始正文。',en:'Start writing here.'}
  ]
}

function translation(stage, zh) {
  if (!zh || !['tex','json','txt'].includes(zh.ext) || typeof zh.data!=='string'
      || !zh.data.length || zh.data.length>4*Math.ceil(MiB/3)) throw Error('请选择不超过 1 MiB 的中文译文')
  const bytes = Buffer.from(zh.data,'base64')
  if (bytes.length>MiB || bytes.toString('base64')!==zh.data) throw Error('译文过大或内容损坏')
  const path = join(stage,'translation.'+zh.ext)
  fs.writeFileSync(path,bytes,{flag:'wx',mode:0o600})
  return path
}

function source(folder, main, mains) {
  if (typeof main!=='string' || !mains?.includes(main) || !/\.tex$/i.test(main)) throw Error('请选择已检查的主文件')
  let path = join(folder,'source')
  for (const part of main.split('/')) {
    if (!part || part==='.' || part==='..' || /[\\:]/.test(part)) throw Error('主文件路径无效')
    directory(path)
    path = join(path,part)
  }
  if (!regular(path)) throw Error('找不到主文件')
  return path
}

async function build({dir,engine,python}, input, main) {
  const id = randomUUID(), stage = join(dir,'.building-'+id), target = join(stage,'project')
  fs.mkdirSync(stage,{mode:0o700})
  try {
    fs.mkdirSync(target,{mode:0o700})
    copyEngine(engine,target)
    if (main) {
      const args = ['--init',main,'--engine',input.engine]
      if (input.zh!=null) args.push('--zh',translation(stage,input.zh))
      await execute(python,target,'latex_import.py',args)
    } else {
      const file = join(stage,'starter.json')
      fs.writeFileSync(file,JSON.stringify(starter(input)),{flag:'wx',mode:0o600})
      await execute(python,target,'project.py',['--init',file])
    }
    const title = fs.readFileSync(join(target,'sample.txt'),'utf8').split(/\r?\n/,1)[0].trim()
    const entry = {kind:main?'latex':'new',created:Date.now(),title}
    fs.writeFileSync(join(target,'.papersync-entry.json'),JSON.stringify(entry),{flag:'wx',mode:0o600})
    fs.renameSync(target,join(dir,id))
    return {id}
  } finally {
    removeTemporary(stage)
  }
}

function removeTemporary(path) {
  // A locked temporary file must not turn a committed import into a failure.
  try { fs.rmSync(path,{recursive:true,force:true}) } catch {}
}

// Leave a failed import available for another main file or TeX engine. Reap
// abandoned uploads on the next upload, skipping any held by another window.
function prune(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith('.upload-') || !uuid.test(name.slice(8))) continue
    const folder = join(dir,name)
    const state = join(folder,'state.json')
    let unlock
    try {
      if (fs.lstatSync(folder).isDirectory() && fs.statSync(state).mtimeMs < Date.now()-86400000) {
        unlock = acquire(folder+'.lock')
        if (fs.statSync(state).mtimeMs < Date.now()-86400000) removeTemporary(folder)
      }
    } catch {} finally { unlock?.() }
  }
}

function append(file, state, {chunk,offset}) {
  if (state.mains || !Number.isSafeInteger(offset) || offset!==state.offset
      || typeof chunk!=='string' || !chunk.length || chunk.length>512*1024)
    throw Error('分片不完整或顺序错误，请重新选择文件')
  // Offset is measured in browser UTF-16 units. Hold a trailing high
  // surrogate until the next fragment so UTF-8 filenames survive splitting.
  const text = state.tail + chunk
  state.tail = /[\uD800-\uDBFF]$/.test(text) ? text.slice(-1) : ''
  const part = text.slice(0,text.length-state.tail.length)
  if (!part.isWellFormed()) throw Error('上传文件名编码无效')
  const size = regular(file)?.size || 0
  if (size!==state.bytes) throw Error('上传被中断，请重新选择文件')
  state.bytes += Buffer.byteLength(part)
  // The decoder also enforces a 40 MiB limit before unpacking.
  if (state.bytes>58*MiB) throw Error('上传内容过大，请缩小工程')
  fs.appendFileSync(file,part,{mode:0o600})
  state.offset += chunk.length
}

export async function preparePaper(context, input) {
  const {dir,engine,python} = context
  directory(dir)
  if (input.library==='create') return build(context,input)
  const start = input.library==='upload' && input.upload===undefined
  const upload = start ? randomUUID() : input.upload
  if (typeof upload!=='string' || !uuid.test(upload)) throw Error('请选择工程文件')
  if (start) prune(dir)
  const folder = join(dir,'.upload-'+upload)
  const stateFile = join(folder,'state.json'), file = join(folder,'upload.json')
  const unlock = acquire(folder+'.lock')
  let created = false
  try {
    if (start) {
      fs.mkdirSync(folder,{mode:0o700})
      created = true
    }
    directory(folder)
    if (input.library==='discard') {
      removeTemporary(folder)
      return {}
    }
    if (!start && !regular(stateFile)) throw Error('上传已过期，请重新选择文件')
    const state = start ? {offset:0,bytes:0,tail:''} : JSON.parse(fs.readFileSync(stateFile,'utf8'))
    switch (input.library) {
      case 'upload':
        append(file,state,input)
        replace(stateFile,JSON.stringify(state))
        return {upload}
      case 'inspect': {
        if (state.mains) return {mains:state.mains}
        if (state.tail || regular(file)?.size!==state.bytes) throw Error('文件不完整，请重新选择')
        const destination = join(folder,'source')
        if (fs.lstatSync(destination,{throwIfNoEntry:false})) throw Error('上次检查中断，请重新选择文件')
        try {
          const result = await execute(python,engine,'library_files.py',[file,destination])
          state.mains = JSON.parse(result).mains
          replace(stateFile,JSON.stringify(state))
          removeTemporary(file)
          return {mains:state.mains}
        } catch (error) {
          removeTemporary(destination)
          throw error
        }
      }
      case 'import': {
        if (input.trusted!==true) throw Error('请确认 LaTeX 工程来自可信来源')
        if (!['xelatex','pdflatex'].includes(input.engine)) throw Error('请选择 XeLaTeX 或 pdfLaTeX')
        const result = await build(context,input,source(folder,input.main,state.mains))
        removeTemporary(folder)
        return result
      }
      default: throw Error('未知导入操作')
    }
  } catch (error) {
    if (created) removeTemporary(folder)
    throw error
  } finally {
    unlock()
  }
}
