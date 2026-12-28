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
const exe = resolve('build/geekworm-mail.exe')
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
  const run = spawnSync(exe, args, { env, cwd: root, encoding: 'utf8', timeout: 20000 })
  assert.ifError(run.error)
  const out = JSON.parse(run.stdout)
  assert.equal(run.status, out.status === 'ok' ? 0 : 1)
  return out
}
const config = join(root, 'test.json')
function configure(...rows) {
  writeFileSync(config, JSON.stringify(rows))
  return cli('--configure', config)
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
assert.equal(cli('search').code, 'NO_ACCOUNTS')
assert.equal(configure(ca).data[0].imap.port, 993)
assert.equal(cli('search').data.account, a)
configure(ca, cb)
assert.equal(cli('search').code, 'SELECT_ACCOUNT')
assert.equal(configure({ ...ca, default: true }, { ...cb, default: true }).code, 'INVALID_INPUT')
assert.equal(configure(ca, { ...cb, password: 'REJECT' }).code, 'INVALID_INPUT')
assert.equal(configure(ca, { ...ca, address: a.toUpperCase() }).code, 'INVALID_INPUT')
assert.equal(cli('--accounts').data.length, 2)
configure({ ...ca, default: true }, cb)
assert.equal(cli('search').data.account, a)
assert.equal(cli('search', '--account', b).data.account, b)
assert.equal(cli('search', '--account', 'x@example.invalid').code, 'ACCOUNT_NOT_CONFIGURED')
console.log('PASS A02 account selection, invalid configs, strict settings')
const s = new Store()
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
assert.throws(() => readSecret(changed.account(a)), /CREDENTIAL_TARGET_CHANGED/)
changed.close()
configure({ ...ca, default: true }, cb)
assert.equal(cli('--credential', a, 'clear').status, 'ok')
assert(!existsSync(secretPath(id)))
console.log('PASS database integrity and DPAPI persistence/clear')
const client = new Client({ name: 'p1-test', version: '1' })
const transport = new StdioClientTransport({ command: exe, args: ['mcp'], env, cwd: process.cwd() })
await client.connect(transport)
try {
  const call = async (name, args) =>
    JSON.parse((await client.callTool({ name: 'mail_' + name, arguments: args })).content[0].text)
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name).sort(),
    ['delete', 'folder', 'get', 'media', 'move', 'search', 'send', 'sync', 'thread'].map((n) => 'mail_' + n),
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
  console.log('PASS SDK <-> EXE CLI, stable references, disabled accounts and no send')
} finally {
  await client.close()
}
env.LOCALAPPDATA = join(root, 'separate')
assert.equal(cli('search').code, 'NO_ACCOUNTS')
configure(ca)
assert.equal(cli('get', ra).code, 'INVALID_REF')
console.log('PASS isolated data root')

const portable = join(root, '解压 目录')
mkdirSync(portable)
const app = join(portable, 'geekworm-mail.exe')
copyFileSync(exe, app)
const ini = join(portable, 'config.ini')
env.LOCALAPPDATA = process.env.LOCALAPPDATA = join(root, 'ini-data')
const token = randomBytes(16).toString('hex') + '=;#'
const sample = '[mail]\r\nemail = test@example.invalid\r\npassword = ' + token
const runPortable = (...args) => {
  const r = spawnSync(app, args, { cwd: root, env, encoding: 'utf8', timeout: 20000 })
  assert.ifError(r.error)
  assert(!(r.stdout + r.stderr).includes(token))
  return JSON.parse(r.stdout)
}
assert.equal(runPortable('--check', '--json').code, 'INI_MISSING')
const template = readFileSync('packaging/config.ini', 'utf8')
writeFileSync(ini, template)
assert.equal(runPortable('--check', '--json').code, 'NO_ACCOUNTS')
writeFileSync(ini, sample + '\npassword = x')
assert.equal(runPortable('--accounts').code, 'INVALID_INI')
writeFileSync(ini, sample)
assert.equal(runPortable('--accounts').code, 'INI_SERVERS_REQUIRED')
const filled = template
  .replace('email =', 'email = test@example.invalid')
  .replace('password =', 'password = ' + token)
writeFileSync(ini, '\uFEFF' + filled)
assert.equal(runPortable('--help', '--json').status, 'ok')
assert(readFileSync(ini, 'utf8').includes(token))
const starts = await Promise.all(
  [1, 2].map(() => promisify(execFile)(app, ['--accounts'], { cwd: root, env, timeout: 20000 })),
)
for (const r of starts) {
  assert(!(r.stdout + r.stderr).includes(token))
  assert.equal(JSON.parse(r.stdout).data[0].address, 'test@example.invalid')
}
const verifyStored = (expected) => {
  assert(!readFileSync(ini, 'utf8').includes(token))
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
  const section = template
    .split('[' + protocol + ']')[1]
    .trim()
    .split(/\r?\n\r?\n/)[0]
  const fields = Object.fromEntries(section.split(/\r?\n/).map((line) => line.split(' = ')))
  assert.equal(importedAccount[protocol].host, fields.host)
  assert.equal(importedAccount[protocol].port, Number(fields.port))
  assert.equal(importedAccount[protocol].security ?? 'ssl', fields.security)
}
writeFileSync(ini, '[mail]\nemail = test@example.invalid\npassword =')
assert.equal(runPortable('--accounts').code, 'INI_SERVERS_REQUIRED')
writeFileSync(ini, filled.replace(token, '').replace(/security = ssl/, ''))
assert.equal(runPortable('--accounts').code, 'INI_SERVERS_REQUIRED')
verifyStored(token)
writeFileSync(ini, filled.replace(token, token + '-new'))
const portableClient = new Client({ name: 'setup-test', version: '1' })
try {
  await portableClient.connect(new StdioClientTransport({ command: app, args: ['mcp'], env, cwd: root }))
  assert.equal((await portableClient.listTools()).tools.length, 9)
  verifyStored(token + '-new')
} finally {
  await portableClient.close()
}
assert.equal(runPortable('sync', 'status').status, 'ok')
assert(!readFileSync(join(env.LOCALAPPDATA, 'Geekworm', 'Mail', 'mail.sqlite')).includes(token))
console.log('PASS portable INI, concurrent import, rotation through MCP, DPAPI and no Node on PATH')
