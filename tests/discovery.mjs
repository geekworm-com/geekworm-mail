import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readdirSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

mkdirSync('build/runs', { recursive: true })
const root = mkdtempSync(resolve('build/runs/discovery-'))
const dir = join(root, 'test')
const app = resolve('build', process.platform === 'darwin' ? 'macos' : '', 'geekworm-mail.cjs')
const env = { ...process.env, HOME: root, LOCALAPPDATA: root }
function cli(path, args, body) {
  return JSON.parse(
    execFileSync(process.execPath, [app, '--data-dir', path, ...args], {
      env,
      input: JSON.stringify(body),
    }),
  ).data
}
// Independent serialization of the definitions received over stdio.
function normalize(v) {
  if (Array.isArray(v)) return v.map(normalize)
  if (!v || typeof v !== 'object') return v
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .map((k) => [k, normalize(v[k])]),
  )
}
function digest(tools) {
  const list = tools
    .map(({ name, description, inputSchema, outputSchema, annotations }) => ({
      name,
      description,
      inputSchema,
      outputSchema,
      annotations,
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return (
    'sha256:' +
    createHash('sha256')
      .update(JSON.stringify(normalize(list)))
      .digest('hex')
  )
}
const cap = cli(dir, ['capabilities'])
assert.equal(cap.apiVersion, 1)
assert.equal(cap.version, JSON.parse(readFileSync('package.json')).version)
assert.deepEqual(cap.features, {
  customDataDir: true,
  accountManagement: true,
  keywords: true,
  flags: true,
  statistics: true,
  drafts: true,
  forward: true,
  localReadTools: true,
  toolAnnotations: true,
  toolSchemaHash: true,
})
assert.deepEqual(
  cap.commands.slice().sort(),
  'account cache capabilities delete doctor draft flags folder get media move search send stats sync thread'.split(
    ' ',
  ),
)
assert.deepEqual(cli(join(root, 'other'), ['capabilities']), cap)
const dbPath = join(dir, 'mail.sqlite'),
  file = join(dir, 'config.json')
assert(!existsSync(dbPath))
const client = new Client({ name: 'discovery', version: '1' })
await client.connect(
  new StdioClientTransport({ command: process.execPath, args: [app, '--data-dir', dir, 'mcp'], env }),
)
const call = async (op, args = {}) =>
  JSON.parse((await client.callTool({ name: 'mail_' + op, arguments: args })).content[0].text)
try {
  const { tools } = await client.listTools()
  const added = ['search_local', 'stats_local', 'sync_status', 'flags_get']
  assert.equal(tools.length, 17)
  const originalTools = tools.filter((t) => !added.includes(t.name.slice(5)))
  assert.equal(
    digest(originalTools),
    'sha256:6f439b8482a66979e4fbc19872921368f076ec54d731e948595d515849b5571a',
  )
  assert.deepEqual(
    tools.map((t) => t.name),
    cap.tools,
  )
  assert.deepEqual(
    [...cap.tools].sort(),
    cap.commands
      .filter((c) => !['account', 'cache', 'capabilities', 'doctor'].includes(c))
      .concat('accounts', added)
      .map((n) => 'mail_' + n)
      .sort(),
  )
  for (const { name, annotations } of tools) {
    const local =
      added.includes(name.slice(5)) || ['mail_accounts', 'mail_get', 'mail_thread'].includes(name)
    const media = name === 'mail_media'
    assert.deepEqual(
      annotations,
      local
        ? { readOnlyHint: true, openWorldHint: false }
        : { readOnlyHint: false, destructiveHint: !media, idempotentHint: media, openWorldHint: true },
      name,
    )
  }
  assert.equal(digest(tools), cap.toolSchemaHash)
  assert.deepEqual(
    [cap.toolSchemaVersion, cap.toolSchemaHash],
    [2, 'sha256:bee915d7b1f9f480adea2fb24d9f7eb291e2d2d21d62c9fa5273d881e5a5b009'],
  )
  assert.equal(digest(normalize(tools).reverse()), cap.toolSchemaHash)
  for (const field of ['description', 'annotations', 'name', 'inputSchema', 'outputSchema']) {
    const changed = structuredClone(tools)
    changed[0][field] = 'changed'
    assert.notEqual(digest(changed), cap.toolSchemaHash)
  }
  assert.deepEqual((await call('accounts')).data.accounts, [])
  assert(!existsSync(dbPath) && !existsSync(file))
  console.log('PASS A40 capabilities, 17 annotations, schema version and wire digest')
  const endpoint = { host: '127.0.0.1', port: 1, security: 'ssl' }
  const email = 'local@example.invalid'
  cli(dir, ['account', 'add', '--stdin'], { email, imap: endpoint, smtp: endpoint })
  const files = () => readdirSync(dir, { recursive: true }).sort()
  const initial = files()
  for (const op of added) {
    const query = op === 'flags_get' ? { action: 'listLabels' } : {}
    assert.equal((await call(op, query)).status, 'ok')
  }
  assert.deepEqual(files(), initial)
  for (const [op, args] of [
    ['search_local', { latest: true }],
    ['stats_local', { latest: true }],
    ['sync_status', { mode: 'incremental' }],
    ['flags_get', { action: 'markRead', refs: ['any'] }],
    ['flags_get', { mode: 'submit', confirmed: true }],
  ]) {
    const result = await client.callTool({ name: 'mail_' + op, arguments: args })
    assert.equal(result.isError, true, op)
  }
  const db = new DatabaseSync(dbPath)
  try {
    const { id, db_id } = db.prepare('SELECT * FROM accounts').get()
    const record = randomUUID(),
      ref = [db_id, id, record].join('/')
    db.prepare(
      `INSERT INTO messages(record_id,account_id,folder,uid_validity,uid,mail_key,message_id,in_reply_to,refs,from_addr,sender,to_addr,cc,reply_to,subject,received_at,body,html,headers,seen,flagged,synced_at) VALUES(?,?,'INBOX',1,1,'<m@x.invalid>','<m@x.invalid>','','','','','','','','sample','2026-01-01','test','','',0,0,'2026-01-01')`,
    ).run(record, id)
    db.prepare('UPDATE messages SET labels=?,flagged=1,priority=NULL,body_preview=body').run('["work"]')
    db.exec('INSERT INTO search_index(rowid,subject,body) SELECT id,subject,body FROM messages')
    const config = JSON.parse(readFileSync(file))
    const change = (patch) =>
      writeFileSync(file, JSON.stringify({ accounts: [{ ...config.accounts[0], ...patch }] }))
    change({ password: randomUUID(), name: '未导入' })
    const original = readFileSync(file)
    const version = () => db.prepare('PRAGMA data_version').get().data_version
    const before = version()
    db.exec('BEGIN IMMEDIATE')
    try {
      const summary = (await call('accounts')).data.accounts[0]
      assert.equal(summary.passwordConfigured, false)
      assert.equal(summary.name, '未导入')
      assert.equal((await call('get', { ref })).data.body, 'test')
      assert.equal((await call('thread', { ref })).data.items[0].ref, ref)
      const hit = await call('search_local', { query: 'sample', label: 'work' })
      assert.equal(hit.data.items[0].ref, ref)
      assert.equal(hit.data.cacheOnly, true)
      assert.deepEqual((await call('stats_local', { groupBy: 'label' })).data.groups, { work: 1 })
      assert.equal((await call('sync_status', { account: email })).data.account, email)
      assert.deepEqual((await call('flags_get', { refs: [ref] })).data.items, [
        { ref, seen: false, flagged: true, labels: ['work'] },
      ])
      assert.deepEqual(
        (await call('flags_get', { action: 'listLabels', folder: 'INBOX' })).data.labels,
        ['work'],
      )
      assert(original.equals(readFileSync(file)))
      for (const patch of [{ enabled: false }, { imap: { ...endpoint, port: 2 } }]) {
        change(patch)
        for (const op of added) {
          const args = op === 'flags_get' ? { action: 'listLabels' } : {}
          assert.equal((await call(op, args)).status, 'error')
        }
        assert.equal((await call('flags_get', { refs: [ref] })).code, 'INVALID_REF')
        for (const op of ['get', 'thread']) assert.equal((await call(op, { ref })).code, 'INVALID_REF')
      }
    } finally {
      db.exec('ROLLBACK')
    }
    assert.equal(version(), before)
    change({})
    db.exec('DROP TABLE search_index')
    assert.equal((await call('search_local', { query: 'sample' })).code, 'CACHE_INDEX_REPAIR_REQUIRED')
    assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='search_index'").get(), undefined)
    assert.equal((await call('search_local', { query: 'sa' })).data.total, 1)
    console.log(
      'PASS P5 local-only tools, frozen cache, no repair, input rejection and v1 tool compatibility',
    )
    db.exec('ALTER TABLE messages DROP COLUMN labels')
    for (const op of ['get', 'thread'])
      assert.equal((await call(op, { ref })).code, 'CACHE_UPGRADE_REQUIRED')
    assert(!db.prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name='labels'").get())
    assert.equal(cli(dir, ['capabilities']).toolSchemaHash, cap.toolSchemaHash)
    console.log(
      'PASS A39 read-only under writer lock, pending credentials, source changes and no migration',
    )
  } finally {
    db.close()
  }
} finally {
  await client.close()
}
