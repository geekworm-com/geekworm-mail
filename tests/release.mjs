import { join, resolve } from 'node:path'
import { mkdirSync, mkdtempSync, existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { buildSync } from 'esbuild'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
mkdirSync('build/runs', { recursive: true })
const home = mkdtempSync(resolve('build/runs/P6 升级 '))
const cwd = join(home, '另一个工作目录')
mkdirSync(cwd)
const system = join(process.env.SystemRoot, 'System32')
const env = {
  SystemRoot: process.env.SystemRoot,
  LOCALAPPDATA: home,
  USERPROFILE: home,
  HOME: home,
  APPDATA: home,
  TMP: home,
  TEMP: home,
  PATH: system,
  PATHEXT: process.env.PATHEXT,
}
process.env.LOCALAPPDATA = home
const target = join(home, 'Programs', 'Geekworm', 'Mail')
mkdirSync(target,{recursive:true})
const app = join(target, 'geekworm-mail.cjs')
const data = join(home, 'Geekworm', 'Mail')
const dbPath = join(data, 'mail.sqlite')
const rc = resolve('build/geekworm-mail.cjs')
const prev = process.argv[2] ? resolve(process.argv[2]) : rc
const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
const version = JSON.parse(readFileSync('package.json')).version
const run = (file, args) =>
  spawnSync(file, args, { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 30000 })
const cli = (...args) => {
  const r = run(process.execPath, [app,...args])
  assert.ifError(r.error)
  const out = JSON.parse(r.stdout)
  assert.equal(r.status, out.status === 'ok' ? 0 : 1)
  return out
}
copyFileSync(prev,app)
const oldVersion = cli('--version','--json').data.version
cli('--help', '--json')
assert(!existsSync(dbPath))
const account = 'demo@example.invalid',
  cfg = join(home, 'test.json')
writeFileSync(
  cfg,
  JSON.stringify([
    {
      address: account,
      default: true,
      cc: ['team@example.invalid'],
      imap: { host: '127.0.0.1', port: 1 },
      smtp: { host: '127.0.0.1', port: 1 },
    },
  ]),
)
const {config}=await import('./config.mjs')
config(target,JSON.parse(readFileSync(cfg,'utf8')))
assert.equal(cli('--accounts').status,'ok')
buildSync({
  entryPoints: ['src/local.ts'],
  bundle: true,
  platform: 'node',
  outfile: 'build/release-local.cjs',
})
const { saveSecret, readSecret } = (await import('../build/release-local.cjs')).default
const db = new DatabaseSync(dbPath)
const a = db.prepare('SELECT * FROM accounts').get()
saveSecret(a, Buffer.from('mock-only'))
const id = randomUUID(),
  ref = [a.db_id, a.id, id].join('/')
const token = randomUUID()
const path = join(data, 'attachments', 'example')
writeFileSync(path, 'test content')
const cached = join(data, 'attachments', hash(path))
writeFileSync(cached, readFileSync(path))
const progress = JSON.stringify({ folders: { INBOX: { validity: 3, high: 11, covered: [] } } })
const boundary = JSON.stringify({ null: { INBOX: { validity: 3, uid: 9 } } })
db.prepare('UPDATE accounts SET sync_state=?,list_state=?').run(progress, boundary)
db.prepare(
  "INSERT INTO messages(id,record_id,account_id,folder,uid_validity,uid,mail_key,message_id,in_reply_to,refs,from_addr,sender,to_addr,cc,reply_to,subject,sent_at,received_at,body,html,headers,seen,flagged,deleted_at,synced_at) VALUES(1,?,?,'INBOX',3,11,'<x@demo.invalid>','<x@demo.invalid>','','','x@demo.invalid','','','','','购买','2026-04-01T00:00:00Z','2026-04-01T00:00:00Z','X1202 中文升级','','Importance: High',0,0,NULL,'2026-04-01T00:00:00Z')",
).run(id, a.id)
db.exec('INSERT INTO search_index(rowid,subject,body) SELECT id,subject,body FROM messages')
db.prepare("INSERT INTO attachments VALUES(1,1,'2','附件 测试.pdf',12,'application/pdf',NULL,?,?)").run(
  hash(path),
  cached,
)
db.close()
const journal = join(data, 'tmp', 'preview-' + token + '.submission')
writeFileSync(journal, JSON.stringify({ delivery: 'unknown', complete: false }))
const draft = join(home, 'draft.json')
writeFileSync(draft, JSON.stringify({ action: 'reply', ref, body: 'This is only a preview.' }))
const before = cli('send', '--json', draft).data
assert(before.previewId)
const check = () => {
  assert.deepEqual(cli('--accounts').data[0].cc, ['team@example.invalid'])
  assert.equal(cli('search', 'X1202').data.items[0].ref, ref)
  assert.equal(cli('get', ref).data.body, 'X1202 中文升级')
  assert.equal(cli('media', ref, '--part', '2').data.sha256, hash(path))
  const d = new DatabaseSync(dbPath)
  const now = d.prepare('SELECT * FROM accounts').get()
  assert.equal(now.list_state, boundary)
  assert.equal(now.sync_state, progress)
  assert.equal(readSecret(now).toString(), 'mock-only')
  assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
  d.close()
  assert(cli('send', '--submit', token, '--confirmed').data.replayed)
}
check()
async function mcp() {
  const client = new Client({ name: 'p6', version: '1' })
  const transport = new StdioClientTransport({ command: process.execPath, args: [app,'mcp'], env, cwd })
  await client.connect(transport)
  const pid = transport.pid
  try {
    assert.equal(client.getServerVersion().version, cli('--version', '--json').data.version)
    const call = async (name, args) =>
      JSON.parse((await client.callTool({ name: 'mail_' + name, arguments: args })).content[0].text)
    for (const [name, args, params] of [
      ['sync', { mode: 'status' }, ['status']],
      ['search', { query: 'X1202' }, ['X1202']],
      ['get', { ref }, [ref]],
      ['thread', { ref }, [ref]],
      ['media', { ref, part: '2' }, [ref, '--part', '2']],
    ]) {
      assert.deepEqual(await call(name, args), cli(name, ...params))
    }
    const preview = await call('send', { action: 'reply', ref, body: before.body })
    for (const key of ['from', 'to', 'cc', 'body', 'subject', 'inReplyTo'])
      assert.deepEqual(preview.data[key], before[key])
  } finally {
    await client.close()
  }
  assert.throws(() => process.kill(pid, 0))
}
await mcp()
copyFileSync(rc,app)
assert.equal(cli('--version', '--json').data.version, version)
check()
await mcp()
assert.equal(cli('search','X1202').data.items[0].priority,'high')
assert.equal(cli('get',ref).data.priority,'high')
assert.equal(cli('search','X1202').data.items[0].preview,'X1202 中文升级')
console.log('PASS upgrade',oldVersion,'to',version,'CLI/SDK and stdio exit')
const future = new DatabaseSync(dbPath)
future.exec('PRAGMA user_version=2')
future.close()
assert.equal(cli('--accounts').code, 'INCOMPATIBLE_DATABASE')
copyFileSync(prev,app)
assert.equal(cli('--accounts').code, 'INCOMPATIBLE_DATABASE')
const restored = new DatabaseSync(dbPath)
assert.equal(restored.prepare('PRAGMA user_version').get().user_version, 2)
restored.exec('PRAGMA user_version=1')
restored.close()
check()
console.log(
  'PASS newer schema refused, same-schema rollback, refs, boundaries, attachments, protected credential and unresolved submission',
)
