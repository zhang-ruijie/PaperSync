// PaperSync keeps a private, local Git history. Only manuscript data is imported.
// No project index, user worktree, hooks, network remotes or Git identity needed.
import {acquire} from './lock.mjs'
import {git as gitExe,tar} from './runtime.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'

const repository = root => path.resolve(root,'.papersync-history.git')
const ref = rev => {
  if(!Number.isSafeInteger(rev)||rev<0) throw Error('历史版本号无效')
  return 'refs/tags/v'+rev
}
function git(root,args,input) {
  const env={...process.env}
  for(const k of Object.keys(env)) if(k.toUpperCase().startsWith('GIT_')) delete env[k]
  Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'',GIT_TERMINAL_PROMPT:'0'})
  return execFileSync(gitExe,['-c','core.hooksPath='+path.join(repository(root),'hooks-disabled'),'--git-dir='+repository(root),...args],
    {input,env,windowsHide:true,maxBuffer:256*1024*1024,stdio:'pipe',timeout:90000})
}
function versions(root){
  if(!fs.existsSync(path.join(repository(root),'HEAD'))) return new Map()
  const lines=git(root,['for-each-ref','--format=%(refname) %(objectname)','refs/tags']).toString().split('\n')
  return new Map(lines.map(l=>l.match(/^refs\/tags\/v(\d+) ([0-9a-f]+)$/)).filter(Boolean).map(m=>[Number(m[1]),m[2]]))
}
export function revisions(root){return [...versions(root).keys()].sort((a,b)=>b-a)}
export function snapshot(root,rev){
  const data=JSON.parse(git(root,['cat-file','blob',ref(rev)+':paper.json']).toString())
  if(data.rev!==rev) throw Error('历史记录的版本不匹配')
  return data
}
function folder(root,id){
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]+$/.test(id))throw Error('历史稿件路径无效')
  return path.join(root,'submissions',id)
}
function* sources(dir,base=''){
  for(const f of fs.readdirSync(dir,{withFileTypes:true})){
    if(f.name.startsWith('.')||/\.(aux|log|out|blg|fls|synctex\.gz)$/i.test(f.name))continue
    if(/[\x00-\x1f]/.test(f.name)||f.isSymbolicLink())throw Error('历史稿件包含不支持的路径')
    const p=path.join(dir,f.name),name=base+f.name
    if(f.isDirectory())yield* sources(p,name+'/')
    else if(f.isFile())yield [name,p]
  }
}
function* edition(root,d){
  const job=d.englishJob?folder(root,d.englishJob):null
  const src=job?path.join(job,'english'):path.join(root,'template')
  if(!fs.existsSync(path.join(src,'main.tex')))throw Error('缺少 v'+d.rev+' 英文源稿')
  for(const [name,p] of sources(src)){
    if(!/^p-\d+\.jpg$/.test(name))yield ['job/english/'+name,p]
  }
  const aux=path.join(src,'main.aux')
  if(fs.existsSync(aux))yield ['job/english/main.aux',aux]
  const pages=job||src
  for(const name of fs.readdirSync(pages))
    if(/^p-\d+\.jpg$/.test(name))yield ['job/'+name,path.join(pages,name)]
  for(const id of new Set(Object.values(d.figures||{})))
    yield ['figures/'+id+'/after.png',path.join(folder(root,id),'after.png')]
}

// fast-import preserves byte-for-byte LaTeX and binary assets. Consecutive saves of
// the same immutable English job inherit its objects; a draft costs only its text.
export function archive(root,d){
  ref(d.rev)
  const repo=repository(root)
  fs.mkdirSync(repo,{mode:0o700,recursive:true})
  const lock=path.join(repo,'papersync.lock')
  const release=acquire(lock)
  try{
    if(!fs.existsSync(path.join(repo,'HEAD')))
      git(root,['init','--bare','--template=','--initial-branch=history',repo])
    const known=versions(root)
    if(known.has(d.rev)){
      if(!isDeepStrictEqual(snapshot(root,d.rev),JSON.parse(JSON.stringify(d))))throw Error('v'+d.rev+' 已有不同存档，未覆盖')
      return known.get(d.rev)
    }
    const missing=new Map()
    if(!known.has(0)&&d.rev>0&&fs.existsSync(path.join(root,'sample.txt'))){
      const text=fs.readFileSync(path.join(root,'sample.txt'),'utf8').replace(/\r\n/g,'\n').trim()
      missing.set(0,{rev:0,text,baseline:text,notes:[]})
    }
    for(const f of fs.readdirSync(root)){
      const m=f.match(/^paper\.json\.(\d+)$/)
      if(m&&+m[1]<d.rev&&!known.has(+m[1]))missing.set(+m[1],JSON.parse(fs.readFileSync(path.join(root,f),'utf8')))
    }
    missing.set(d.rev,d)
    const latest=Math.max(-1,...known.keys())
    let prev=latest>=0?snapshot(root,latest):null
    const parts=[]
    const push=x=>parts.push(Buffer.isBuffer(x)?x:Buffer.from(x))
    const data=x=>{push('data '+Buffer.byteLength(x)+'\n');push(x);push('\n')}
    const file=(name,bytes)=>{push('M 100644 inline '+JSON.stringify(name)+'\n');data(bytes)}
    let mark=0
    for(const [rev,row] of [...missing].sort(([a],[b])=>a-b)){
      if(row.rev!==rev||typeof row.text!=='string'||typeof row.baseline!=='string')throw Error('v'+rev+' 的历史数据不完整')
      const same=prev&&prev.englishJob===row.englishJob&&isDeepStrictEqual(prev.figures||{},row.figures||{})
      const date=Math.floor((Number.isSafeInteger(row.time)&&row.time>0?row.time:Date.now())/1000)
      push('commit refs/heads/history\nmark :'+(++mark)+'\ncommitter PaperSync <local@papersync.invalid> '+date+' +0000\n')
      data('PaperSync v'+rev+(row.restoredFrom!=null?' · 恢复 v'+row.restoredFrom:same?' · 中文草稿':' · 双语稿'))
      if(mark===1&&latest>=0)push('from refs/heads/history^0\n')
      if(!same){
        push('deleteall\n')
        for(const [name,p] of edition(root,row)){
          if(!fs.lstatSync(p).isFile())throw Error('历史资源不是普通文件')
          file(name,fs.readFileSync(p))
        }
      }
      file('paper.json',JSON.stringify(row,null,2))
      file('中文稿.txt',row.text)
      file('同步基稿.txt',row.baseline)
      push('\nreset '+ref(rev)+'\nfrom :'+mark+'\n\n')
      prev=row
    }
    push('done\n')
    git(root,['fast-import','--quiet','--done','--date-format=raw'],Buffer.concat(parts))
    return git(root,['rev-parse','--verify',ref(d.rev)]).toString().trim()
  }finally{release()}
}

// Materialize a fresh edition. Caller saves it with a NEW revision after checking
// its optimistic lock; reading old versions never resets a branch or active file.
export function restore(root,rev){
  const d=snapshot(root,rev)
  const id=randomUUID(),dest=folder(root,id)
  const entries=git(root,['ls-tree','-rz',ref(rev),'--','job','figures']).toString().split('\0').filter(Boolean)
  if(!entries.every(e=>/^100644 blob [0-9a-f]+\t(job|figures)\//.test(e)&&!/[\\:]/.test(e)&&!e.split('/').includes('..')))throw Error('历史资源路径无效')
  const files=git(root,['archive','--format=tar',ref(rev),'--','job',...(Object.keys(d.figures||{}).length?['figures']:[])])
  fs.mkdirSync(dest,{recursive:true,mode:0o700})
  execFileSync(tar,['-xf','-'],{cwd:dest,input:files,windowsHide:true,stdio:'pipe',timeout:90000})
  const job=path.join(dest,'job')
  if(!fs.existsSync(path.join(job,'english','main.tex'))||!fs.readdirSync(job).some(f=>/^p-\d+\.jpg$/.test(f)))throw Error('历史稿缺少英文源文件或预览')
  for(const f of fs.readdirSync(job))fs.renameSync(path.join(job,f),path.join(dest,f))
  fs.rmdirSync(job)
  const figures={}
  for(const [name,old] of Object.entries(d.figures||{})){
    const newId=randomUUID(),target=folder(root,newId)
    folder(root,old)
    fs.mkdirSync(target,{mode:0o700})
    fs.copyFileSync(path.join(dest,'figures',old,'after.png'),path.join(target,'after.png'))
    figures[name]=newId
  }
  return {...d,figures,englishJob:id,restoredFrom:rev}
}
