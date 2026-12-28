import {DatabaseSync} from 'node:sqlite'
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {z} from 'zod'
import {mkdirSync,readFileSync,statSync} from 'node:fs'
import {join,isAbsolute} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash,randomBytes} from 'node:crypto'

declare const VERSION:string
const sample={ref:'p0-demo-001',subject:'X1017 CRC / TB-20719',body:'测试邮件：硬盘读取异常。X1202',from:'sample@example.invalid'}
const names=['search','get','thread','media','send','sync']
function query(op:string,input?:string){
  if(!['search','get'].includes(op)) throw Error('P0_DISABLED')
  if(op==='get' && input!==sample.ref) throw Error('INVALID_REF')
  const base=process.env.LOCALAPPDATA
  if(!base || !isAbsolute(base))throw Error('NO_LOCAL_APP_DATA')
  const dir=join(base,'Geekworm','Mail-P0')
  mkdirSync(dir,{recursive:true})
  const db=new DatabaseSync(join(dir,'sample.db'),{timeout:5000})
  try{
    db.exec("PRAGMA journal_mode=WAL; CREATE VIRTUAL TABLE IF NOT EXISTS demo USING fts5(ref UNINDEXED,subject,body,sender UNINDEXED,tokenize='trigram')")
    db.prepare("INSERT INTO demo(rowid,ref,subject,body,sender) SELECT 1,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM demo WHERE rowid=1)").run(sample.ref,sample.subject,sample.body,sample.from)
    const q=input?.trim()||''
    const list='SELECT ref,subject FROM demo'
    const data=op==='get'?db.prepare('SELECT * FROM demo WHERE ref=?').get(q):
      !q?db.prepare(list).all():Array.from(q).length<3?
      db.prepare(list+' WHERE instr(lower(subject),lower(?)) OR instr(lower(body),lower(?))').all(q,q):
      db.prepare(list+' WHERE demo MATCH ?').all('"'+q.replaceAll('"','""')+'"')
    return {demo:true,version:VERSION,data}
  }finally{db.close()}
}
async function serve(){
  const server=new McpServer({name:'geekworm-mail-p0',version:VERSION})
  for(const op of names){
    const schema:Record<string,z.ZodTypeAny>=op==='get'?{ref:z.string()}:op==='search'?{query:z.string().optional()}:{}
    server.registerTool('mail_'+op,{description:['get','search'].includes(op)?'P0 synthetic sample only':'Disabled P0 placeholder. No operation.',inputSchema:schema},async (args:Record<string,unknown>)=>{
      try{return {content:[{type:'text' as const,text:JSON.stringify(query(op,(args.ref??args.query) as string|undefined))}]}}
      catch(e){return {isError:true,content:[{type:'text' as const,text:(e as Error).message}]}}
    })
  }
  await server.connect(new StdioServerTransport())
}
// Probe only. Never accept a password or persist test data.
function probe(){
  const ps=join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const transform=(method:'Protect'|'Unprotect',input:Buffer)=>Buffer.from(execFileSync(ps,['-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $v=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::"+method+"($v,$null,'CurrentUser')))"],
    {input:input.toString('base64'),windowsHide:true,timeout:15000,encoding:'utf8'}),'base64')
  const raw=randomBytes(32), encrypted=transform('Protect',raw)
  if(raw.equals(encrypted)||!transform('Unprotect',encrypted).equals(raw))throw Error('DPAPI_FAILED')
  return {dpapi:true}
}
async function main(){
  const [op,arg]=process.argv.slice(2)
  if(op==='mcp')return serve()
  if(op==='--version')return {version:VERSION,node:process.version}
  if(!op||op==='--help'||arg==='--help')return {demo:true,usage:'search [keyword] | get <ref> | mcp | --version | --probe-dpapi | --probe-png <absolute path>',disabled:names.slice(2)}
  if(op==='--probe-dpapi')return probe()
  if(op==='--probe-png'){
    if(!arg||!isAbsolute(arg)||!statSync(arg).isFile()||statSync(arg).size>16000000)throw Error('INVALID_IMAGE')
    const bytes=readFileSync(arg)
    if(bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('INVALID_PNG')
    return {bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
  }
  return query(op,arg)
}
main().then(v=>{if(v)console.log(JSON.stringify(v))}).catch(e=>{
  console.error(JSON.stringify({error:e.message}));process.exitCode=1
})
