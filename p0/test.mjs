import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {execFileSync,spawn} from 'node:child_process'
import {join,resolve} from 'node:path'
import {mkdirSync,copyFileSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {strict as assert} from 'node:assert'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
mkdirSync('runs',{recursive:true})
const home=mkdtempSync(resolve('runs/验证 ')), exe=join(home,'geekworm-mail.exe')
const cwd=join(home,'另一目录')
mkdirSync(cwd)
const env={LOCALAPPDATA:home,SystemRoot:process.env.SystemRoot,PATH:join(process.env.SystemRoot,'System32'),TEMP:home,TMP:home}
const cli=(...args)=>JSON.parse(execFileSync(exe,args,{cwd,env,encoding:'utf8',timeout:20000}))
const expected=['get','media','search','send','sync','thread'].map(n=>'mail_'+n)
const hash=f=>createHash('sha256').update(readFileSync(f)).digest('hex')
execFileSync(process.execPath,['build.cjs','0.0.0-p0.1'],{stdio:'inherit'})
copyFileSync('dist/geekworm-mail.exe',exe)
assert.equal(cli('--version').version,'0.0.0-p0.1')
cli('--help')
assert(!readdirSync(home).includes('Geekworm'))
const ref=cli('search','X1017').data[0].ref
const db=new DatabaseSync(join(home,'Geekworm','Mail-P0','sample.db'))
db.exec("CREATE TABLE upgrade_probe(value TEXT); INSERT INTO upgrade_probe VALUES('retained'); UPDATE demo SET body=body||' retained' WHERE rowid=1;")
db.close()
execFileSync(process.execPath,['build.cjs'],{stdio:'inherit'})
copyFileSync('dist/geekworm-mail.exe',exe)
assert.equal(cli('--version').version,'0.0.0-p0.2')
const check=new DatabaseSync(join(home,'Geekworm','Mail-P0','sample.db'),{readOnly:true})
assert.equal(check.prepare('select value from upgrade_probe').get().value,'retained')
check.close()
assert(cli('--probe-dpapi').dpapi)
for(const q of ['CRC','X1202','TB-20719','读取','测试邮件'])assert.equal(cli('search',q).data[0].ref,ref)
assert.equal(cli('search','unmatched').data.length,0)
console.log('PASS single EXE, upgrade marker, FTS5, DPAPI')
const client=new Client({name:'p0-test',version:'1'})
const transport=new StdioClientTransport({command:exe,args:['mcp'],env,cwd:home})
await client.connect(transport)
try {
  assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),expected)
  const call=async(name,args)=>client.callTool({name,arguments:args})
  const got=JSON.parse((await call('mail_get',{ref})).content[0].text)
  assert.equal(got.data.body,'测试邮件：硬盘读取异常。X1202 retained')
  const found=JSON.parse((await call('mail_search',{query:'CRC'})).content[0].text)
  assert.deepEqual(cli('get',found.data[0].ref),got)
  assert((await call('mail_send',{})).isError)
  assert((await call('mail_get',{ref:'stale'})).isError)
  console.log('PASS SDK tools/list, CLI <-> MCP, invalid ref, sending disabled')
}finally{await client.close()}
console.log('SHA256',hash(exe))
if(process.argv.includes('--codex')){
  writeFileSync(join(home,'config.toml'),"[mcp_servers.mailp0]\ncommand = '"+exe+"'\nargs = [\"mcp\"]\n")
  const child=spawn('codex.exe',['app-server'],{cwd:home,env:{...process.env,CODEX_HOME:home,LOCALAPPDATA:home},windowsHide:true})
  const send=(id,method,params)=>child.stdin.write(JSON.stringify({id,method,params})+'\n')
  const timer=setTimeout(()=>child.kill(),20000)
  let ok=false
  child.stderr.resume()
  try{
    send(1,'initialize',{clientInfo:{name:'p0',version:'1'},capabilities:{experimentalApi:true}})
    for await(const line of createInterface({input:child.stdout})){
      const msg=JSON.parse(line)
      if(msg.error)throw Error(msg.error.message)
      if(msg.id===1){send(undefined,'initialized',{});send(2,'mcpServerStatus/list',{})}
      if(msg.id===2){
        const srv=msg.result.data.find(s=>s.name==='mailp0')
        if(!srv||!Object.keys(srv.tools).length){await new Promise(r=>setTimeout(r,400));send(2,'mcpServerStatus/list',{});continue}
        assert.deepEqual(Object.keys(srv.tools).sort(),expected)
        console.log('PASS Codex app-server six tools')
        ok=true;break
      }
    }
  }finally{clearTimeout(timer);child.stdin.end();child.kill()}
  assert(ok,'Codex did not discover tools')
}
