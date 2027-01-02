import http from 'node:http'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {launch} from './service.mjs'

// Tailscale Serve terminates HTTPS and supplies the authenticated login.
// Keep the private URL capability as a second check, even on loopback.
export function proxy(target, host, owner) {
  const local = new URL(target)
  if (local.hostname !== '127.0.0.1' || local.protocol !== 'http:' ||
      !/^\/[a-f0-9-]{36}$/.test(local.pathname) || !owner || !host) throw Error('Invalid proxy configuration')
  return http.createServer((req,res) => {
    const reject = code => {
      if (!res.headersSent) res.writeHead(code, {'Cache-Control':'no-store'})
      res.end()
    }
    if (req.headers.host !== host || req.headers['tailscale-user-login'] !== owner) return reject(403)
    if (!['GET','POST'].includes(req.method)) return reject(405)
    if ((req.method === 'POST' || req.headers.origin !== undefined) &&
        req.headers.origin !== 'https://' + host) return reject(403)
    if (req.method === 'POST' && req.headers['content-type'] !== 'application/json') return reject(415)
    if (!req.url.startsWith(local.pathname) ||
        !/^(?:\?paper=(?:local|[a-f0-9-]{36}))?$/.test(req.url.slice(local.pathname.length))) return reject(404)
    const headers = {host:local.host}
    if (req.method === 'POST') Object.assign(headers, {'content-type':'application/json',origin:local.origin})
    const upstream = http.request({
      hostname:local.hostname, port:local.port, path:req.url, method:req.method, headers
    }, response => {
      res.writeHead(response.statusCode,response.headers)
      response.on('error',()=>res.destroy())
      response.pipe(res)
    })
    upstream.on('error',()=>reject(502))
    req.on('aborted',()=>upstream.destroy())
    req.pipe(upstream)
  })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const status = JSON.parse(execFileSync('tailscale',['status','--json'],{windowsHide:true}))
  const owner = status.User?.[status.Self?.UserID]?.LoginName
  const dns = status.Self?.DNSName?.replace(/\.$/,'')
  if (!owner || !dns || status.BackendState !== 'Running') throw Error('Sign in to Tailscale on a personal device first')
  const host = dns + ':8443'
  const target = await launch()
  proxy(target,host,owner).listen(52178,'127.0.0.1',()=>{
    console.log('Private URL (keep secret): https://' + host + new URL(target).pathname + '#library')
  })
}
