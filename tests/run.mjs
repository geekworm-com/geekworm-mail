import {config} from './config.mjs'
import { strict as assert } from 'node:assert'
import { resolve, join } from 'node:path'
import { mkdirSync, mkdtempSync, copyFileSync, existsSync, writeFileSync, readFileSync } from 'node:fs'
import { spawnSync, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomBytes, createHash } from 'node:crypto'
import { buildSync } from 'esbuild'
import { DatabaseSync } from 'node:sqlite'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
mkdirSync('build/runs', { recursive: true })
const root = mkdtempSync(resolve('build/runs/P1 验证 '))
const exe = join(root,'geekworm-mail.cjs')
copyFileSync('build/geekworm-mail.cjs',exe)
const dir = join(root, 'Geekworm', 'Mail')
const dbPath = join(dir, 'mail.sqlite')
const env = {
  LOCALAPPDATA: root,
  SystemRoot: process.env.SystemRoot,
  PATH: join(process.env.SystemRoot, 'System32'),
  TEMP: root,
  TMP: root,
}
process.env.LOCALAPPDATA = root
buildSync({
  entryPoints: ['src/store.ts', 'src/local.ts', 'src/model.ts'],
  outdir: 'build/test',
  bundle: true,
  platform: 'node',
  format: 'cjs',
})
const { Store } = await import('../build/test/store.js').then((m) => m.default)
const { saveSecret, readSecret, secretPath } = await import('../build/test/local.js').then(
  (m) => m.default,
)
const { message, mailKey } = await import('../build/test/model.js').then((m) => m.default)
function cli(...args) {
  const run = spawnSync(process.execPath, [exe,...args], { env, cwd: root, encoding: 'utf8', timeout: 20000 })
  assert.ifError(run.error)
  const out = JSON.parse(run.stdout)
  assert.equal(run.status, out.status === 'ok' ? 0 : 1)
  return out
}
function configure(...rows) {
  config(root,rows)
  return cli('--accounts')
}
const a = 'a@example.invalid',
  b = 'b@example.invalid'
const servers = {
  imap: { host: 'imap.example.invalid', port: 993 },
  smtp: { host: 'smtp.example.invalid', port: 465 },
}
const ca = { ...servers, address: a, name: '甲' },
  cb = { ...servers, address: b, name: '乙' }
const m = {
  folder: 'INBOX',
  uidValidity: 10,
  uid: 12,
  messageId: '<m-1@example.invalid>',
  from: 'test@example.invalid',
  sentAt: '2026-08-01T16:30:00+08:00',
  receivedAt: '2026-08-01T08:32:00Z',
  subject: 'X1017 TB-20719',
  body: '测试邮件\r\nCRC X1202',
  attachments: [
    { part: '2', name: '样本.pdf', size: 9 },
    { part: '3', name: 'a.png', size: 11 },
  ],
}
assert.equal(cli('--help', '--json').status, 'ok')
assert(!existsSync(dir))
config(root,[])
assert.equal(cli('search').code, 'NO_ACCOUNTS')
assert.equal(configure(ca).data[0].imap.port, 993)
assert.equal(cli('search').data.account, a)
configure(ca, cb)
assert.equal(cli('search').code, 'SELECT_ACCOUNT')
assert.equal(configure({ ...ca, default: true }, { ...cb, default: true }).code, 'INVALID_CONFIG')
assert.equal(configure(ca, { ...cb, unknown: 'REJECT' }).code, 'INVALID_CONFIG')
assert.equal(configure(ca, { ...ca, address: a.toUpperCase() }).code, 'INVALID_CONFIG')
assert.equal(configure(ca,cb).data.length, 2)
configure({ ...ca, default: true }, cb)
assert.equal(cli('search').data.account, a)
assert.equal(cli('search', '--account', b).data.account, b)
const checks=cli('--check','--json')
assert.equal(checks.status,'partial')
assert.deepEqual(checks.data.accounts.map(r=>r.address),[a,b])
assert.equal(cli('--check','--account',b,'--json').data.address,b)
assert.equal(cli('search', '--account', 'x@example.invalid').code, 'ACCOUNT_NOT_CONFIGURED')
console.log('PASS A02 account selection, invalid configs, strict settings')
const s = new Store()
// Persisted names are a compatibility contract. Future additions are allowed.
const stableColumns = {
  accounts: 'id db_id address name active is_default settings sync_state list_state',
  messages: 'id record_id account_id folder uid_validity uid mail_key message_id in_reply_to refs ' +
    'from_addr sender to_addr cc reply_to subject sent_at received_at body html headers seen flagged ' +
    'deleted_at synced_at priority body_preview',
  attachments: 'id message_row part name size mime cid sha256 cache_path',
}
for (const [table, names] of Object.entries(stableColumns)) {
  const columns = new Set(s.db.prepare('SELECT name FROM pragma_table_info(?)').all(table).map(r => r.name))
  for (const name of names.split(' ')) assert.ok(columns.has(name), 'Missing column ' + table + '.' + name)
}
console.log('PASS stable table and column names')
const ra = s.ingest(a, m)
const rb = s.ingest(b, { ...m, uid: 801, seen: true })
assert.notEqual(ra, rb)
assert.equal(s.get(ra).mailKey, m.messageId)
assert.equal(s.get(rb).mailKey, m.messageId)
assert(!s.get(ra).seen && s.get(rb).seen)
assert.equal(s.ingest(a, { ...m, seen: true }), ra)
assert(s.get(ra).seen)
assert.equal(s.search(a).items.length, 1)
assert.equal(s.get(ra).attachments.length, 2)
assert.equal(s.get(ra).attachments[0].sha256, null)
assert.throws(() => s.ingest(a, { ...m, uid: 51, attachments: [m.attachments[0], m.attachments[0]] }))
assert.equal(s.search(a).items.length, 1)
assert.throws(() => s.ingest(a, { ...m, messageId: '<changed@example.invalid>' }), /UID_CONFLICT/)
const other = s.ingest(a, { ...m, uid: 20, body: 'other' })
assert.notEqual(ra, other)
assert.equal(s.get(ra).body, m.body)
assert.equal(s.get(other).body, 'other')
assert.notEqual(s.ingest(a, { ...m, uidValidity: 11 }), ra)
assert.notEqual(s.ingest(a, { ...m, folder: 'Sent' }), ra)
console.log('PASS A08 copy isolation, rollback, replay, UID validity, reused Message-ID')
const base = { ...m, messageId: '', uid: 44 }
const fp = s.get(s.ingest(a, base)).mailKey
const golden = JSON.stringify([
  'test@example.invalid',
  '2026-08-01T08:30:00.000Z',
  'X1017 TB-20719',
  '测试邮件\nCRC X1202',
  [
    ['a.png', 11],
    ['样本.pdf', 9],
  ],
])
assert.equal(fp, 'sha256:' + createHash('sha256').update(golden).digest('hex'))
const variant = {
  ...base,
  messageId: 'malformed',
  uid: 24,
  receivedAt: '2026-08-02T08:00:00Z',
  sentAt: '2026-08-01T08:30:00Z',
  body: '测试邮件\nCRC X1202',
  attachments: [...m.attachments].reverse(),
}
assert.equal(s.get(s.ingest(b, variant)).mailKey, fp)
for (const patch of [
  { body: 'x' },
  { subject: 'x' },
  { from: 'foo@example.invalid' },
  { sentAt: null },
  { attachments: [] },
  { attachments: [m.attachments[0], { ...m.attachments[1], size: 12 }] },
]) {
  assert.notEqual(mailKey(message.parse({ ...base, ...patch })), fp)
}
console.log('PASS A09 deterministic fingerprint, normalization, all five inputs')
for (const messageId of ['<a..b@test>', '<x@t.>', '<a@b> <c@d>']) {
  assert.equal(mailKey(message.parse({ ...base, messageId })), fp)
}
const owner = s.account(a),
  id = owner.id
s.close()
const race = await Promise.all(
  Array.from({ length: 4 }, () =>
    promisify(execFile)(
      process.execPath,
      [
        '-e',
        "const {Store}=require('./build/test/store.js');const s=new Store();console.log(s.ingest(process.argv[1],JSON.parse(process.argv[2])));s.close()",
        a,
        JSON.stringify({ ...m, uid: 9001 }),
      ],
      { env },
    ),
  ),
)
assert(race.every((r) => r.stdout.trim() === race[0].stdout.trim()))
assert.notEqual(race[0].stdout.trim(), ra)
console.log('PASS concurrent duplicate inserts')
const db = new DatabaseSync(dbPath)
assert.equal(db.prepare('select count(*) n from messages where uid=9001').get().n, 1)
assert.equal(db.prepare('pragma integrity_check').get().integrity_check, 'ok')
assert.equal(db.prepare('pragma foreign_key_check').all().length, 0)
assert.equal(
  db.prepare('select count(*) n from messages').get().n,
  db.prepare('select count(*) n from search_index').get().n,
)
assert.deepEqual(
  db
    .prepare(
      "select name from sqlite_schema where type='table' and name not like 'search_index%' order by name",
    )
    .all()
    .map((x) => x.name),
  ['accounts', 'attachments', 'messages'],
)
db.close()
const secret = randomBytes(32)
saveSecret(owner, secret)
assert(!readFileSync(secretPath(id)).includes(secret))
assert.deepEqual(readSecret(owner), secret)
const encrypted = readFileSync(secretPath(id))
writeFileSync(secretPath(id), Buffer.from('invalid'))
assert.throws(() => readSecret(owner), /CREDENTIAL_DECRYPT_FAILED/)
writeFileSync(secretPath(id), encrypted)
configure({ ...ca, imap: { host: 'changed.example.invalid', port: 993 } }, cb)
const changed = new Store()
assert.notEqual(changed.account(a).id,id)
assert.throws(()=>readSecret(changed.account(a)),/CREDENTIAL_UNAVAILABLE/)
assert.throws(()=>readSecret({...changed.account(a),id}),/CREDENTIAL_TARGET_CHANGED/)
changed.close()
configure({ ...ca, default: true }, cb)
assert.equal(cli('--credential', a, 'clear').status, 'ok')
assert(!existsSync(secretPath(id)))
console.log('PASS database integrity and DPAPI persistence/clear')
const client = new Client({ name: 'p1-test', version: '1' })
const transport = new StdioClientTransport({ command: process.execPath, args: [exe,'mcp'], env, cwd: process.cwd() })
await client.connect(transport)
try {
  const call = async (name, args) =>
    JSON.parse((await client.callTool({ name: 'mail_' + name, arguments: args })).content[0].text)
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name).sort(),
    ['accounts', 'delete', 'draft', 'flags', 'flags_get', 'folder', 'get', 'media', 'move', 'search', 'search_local', 'send', 'stats', 'stats_local', 'sync', 'sync_status', 'thread'].map((n) => 'mail_' + n),
  )
  const hit = cli('search', 'CRC', '--account', b).data.items.find((i) => i.ref === rb)
  const got = await call('get', { ref: hit.ref })
  assert.equal(got.data.account, b)
  assert.deepEqual(got, cli('get', rb))
  assert.equal((await call('get', { ref: rb, account: a })).code, 'ACCOUNT_MISMATCH')
  assert.equal((await call('get', { ref: rb.replace(rb.split('/')[0], 'foreign') })).code, 'INVALID_REF')
  for (const query of ['CRC', 'TB-20719', '测试', '测试邮件', 'X1202', 'absent']) {
    const result = await call('search', { query })
    assert.deepEqual(result, cli('search', query))
    assert.equal(result.data.items.length > 0, query !== 'absent')
  }
  configure(ca, { ...cb, default: true })
  assert.equal((await call('search', {})).data.account, b)
  assert.equal(cli('get', ra).data.account, a)
  configure(cb)
  assert.equal((await call('get', { ref: ra })).code, 'INVALID_REF')
  configure(ca, cb)
  assert.equal(cli('get', ra).data.body, m.body)
  assert.equal((await call('send', {})).code, 'SELECT_ACCOUNT')
  console.log('PASS SDK <-> Node.js CLI, stable references, disabled accounts and no send')
} finally {
  await client.close()
}
env.LOCALAPPDATA = join(root, 'separate')
config(root,[])
assert.equal(cli('search').code, 'NO_ACCOUNTS')
configure(ca)
assert.equal(cli('get', ra).code, 'INVALID_REF')
console.log('PASS isolated data root')

const portable = join(root, '解压 目录')
mkdirSync(portable)
const app = join(portable, 'geekworm-mail.cjs')
copyFileSync(exe, app)
const settings = join(portable, 'config.json')
env.LOCALAPPDATA = process.env.LOCALAPPDATA = join(root, 'json-data')
const token = randomBytes(16).toString('hex') + '=;#'
const runPortable = (...args) => {
  const r = spawnSync(process.execPath, [app,...args], { cwd: root, env, encoding: 'utf8', timeout: 20000 })
  assert.ifError(r.error)
  assert(!(r.stdout + r.stderr).includes(token))
  return JSON.parse(r.stdout)
}
assert.equal(runPortable('--check','--json').code,'CONFIG_MISSING')
runPortable('--init','--json')
const template=JSON.parse(readFileSync(settings,'utf8'))
assert.equal(runPortable('--check','--json').code,'NO_ACCOUNTS')
const sample=template.accounts[0]
sample.email='test@example.invalid'
sample.password=token
const filled=JSON.stringify(template)
writeFileSync(settings,'\uFEFF'+filled)
assert.equal(runPortable('--help', '--json').status, 'ok')
assert(readFileSync(settings, 'utf8').includes(token))
assert.equal(runPortable('--init','--force','--json').code,'CONFIG_PASSWORD_PENDING')
const starts = await Promise.all(
  [1, 2].map(() => promisify(execFile)(process.execPath, [app,'--accounts'], { cwd: root, env, timeout: 20000 })),
)
for (const r of starts) {
  assert(!(r.stdout + r.stderr).includes(token))
  assert.equal(JSON.parse(r.stdout).data[0].address, 'test@example.invalid')
}
const verifyStored = (expected) => {
  assert(!readFileSync(settings, 'utf8').includes(token))
  const db = new Store()
  try {
    const user = db.account()
    assert(!readFileSync(secretPath(user.id)).includes(token))
    assert.equal(readSecret(user).toString(), expected)
  } finally {
    db.close()
  }
}
verifyStored(token)
const importedAccount = runPortable('--accounts').data[0]
for (const protocol of ['imap', 'smtp']) {
  assert.equal(importedAccount[protocol].host,sample[protocol].host)
}
writeFileSync(settings,filled.replace('"security":"ssl",','').replace(',"security":"ssl"',''))
assert.equal(runPortable('--accounts').code,'INVALID_CONFIG')
writeFileSync(settings,filled.replace(token,'').replace('ssl','plain'))
assert.equal(runPortable('--accounts').code,'INVALID_CONFIG')
verifyStored(token)
writeFileSync(settings,filled.replace(token,token+'-new'))
const portableClient = new Client({ name: 'setup-test', version: '1' })
try {
  await portableClient.connect(new StdioClientTransport({ command: process.execPath, args: [app,'mcp'], env, cwd: root }))
  assert.equal((await portableClient.listTools()).tools.length, 17)
  verifyStored(token + '-new')
} finally {
  await portableClient.close()
}
assert.equal(runPortable('sync', 'status').status, 'ok')
assert(!readFileSync(join(env.LOCALAPPDATA, 'Geekworm', 'Mail', 'mail.sqlite')).includes(token))
console.log('PASS portable JSON, concurrent import, rotation through MCP, DPAPI and no Node on PATH')
