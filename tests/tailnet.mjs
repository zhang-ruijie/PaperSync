import assert from 'node:assert/strict'
import http from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {proxy} from '../tailnet-proxy.mjs'

async function listen(server) {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return 'http://127.0.0.1:'+server.address().port
}
const path='/'+randomUUID()
const backend=http.createServer((req,res)=>{
  assert.equal(req.url,path+'?paper=local')
  assert.equal(req.headers['tailscale-user-login'],undefined)
  assert.equal(req.headers.origin,local)
  req.pipe(res)
})
const local=await listen(backend)
const host='device.example.test:8443'
const frontend=proxy(local+path,host,'owner')
const addr=await listen(frontend)
function post(route,headers={}) {
  return new Promise((resolve,reject)=>{
    http.request(addr+route,{method:'POST',headers:{
      host,origin:'https://'+host,'content-type':'application/json',
      'tailscale-user-login':'owner',...headers
    }},res=>{
      let body=''
      res.on('data',b=>body+=b)
      res.on('end',()=>resolve([res.statusCode,body]))
    }).on('error',reject).end('{}')
  })
}
try {
  assert.deepEqual(await post(path+'?paper=local'),[200,'{}'])
  assert.equal((await post(path,{'tailscale-user-login':'other'}))[0],403)
  assert.equal((await post(path,{origin:'https://invalid.test'}))[0],403)
  assert.equal((await post(path,{host:'other.test'}))[0],403)
  assert.equal((await post('/'))[0],404)
} finally {
  frontend.close()
  backend.close()
}
